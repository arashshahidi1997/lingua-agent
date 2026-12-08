// Goethe B1 Sprechen (SPRECH): assessments of finished Talk tasks and timed rehearsals of the three Teile.
// Mirrors src/lingua_agent/api/sprechen_routes.py and src/lingua_agent/course/sprechen.py.

import type { TalkMessage } from './course-api'

export type Review = 'pending' | 'approved'

export interface Criterion { key: string; label: string; score: number; comment: string }   // score 0–4
export interface HelpfulPhrase { id: string; text: string; gloss: string; set_id: string; set_title: string; where: string }

export interface Assessment {
  score: number                 // 0–1: the criteria's mean over 4
  criteria: Criterion[]
  summary: string
  phrases: HelpfulPhrase[]      // Redemittel that would have helped
}

export interface Timings { prep_minutes: number; part_seconds: Record<'1' | '2' | '3', number> }

export interface RehearsalSummary {
  id: string
  title: string
  review: Review
  plan: string                  // Teil 1, German
  topic: string                 // Teil 2, German
  topic_gloss: string
  runs: number
  last_score: number | null
}

export interface RehearsalList { course_id: string; ai: boolean; timings: Timings; rehearsals: RehearsalSummary[] }

export interface Rehearsal {
  id: string
  title: string
  review: Review
  teil1: { title_target: string; situation: string; partner: string; card: string[]; opener: string; opener_gloss: string }
  teil2: { topic: string; gloss: string; slides: { title: string; hint: string }[] }
  teil3: {
    partner: string; partner_topic: string; partner_talk: string; partner_gloss: string
    questions: { who: string; text: string }[]
  }
}

export interface PhraseSetRef {
  id: string; title: string; title_target: string
  phrases: { id: string; text: string; gloss: string; say: string }[]
}

export interface RehearsalFull {
  course_id: string
  ai: boolean
  timings: Timings
  rehearsal: Rehearsal
  phrases: Record<'1' | '2' | '3', PhraseSetRef[]>
}

export interface Part { messages: TalkMessage[]; slides: number[]; seconds: number }

export interface TeilResult { teil: 1 | 2 | 3; seconds: number; target_seconds: number; turns: number; assessment: Assessment | null }
export interface RehearsalReview { score: number | null; overall: string; parts: TeilResult[] }

export interface Run {
  id: string
  course_id: string
  rehearsal_id: string
  mode: 'ai' | 'self'
  parts: Record<'1' | '2' | '3', Part>
  finished: boolean
  review: RehearsalReview | null
}

export interface Transcript { text: string; audio: string; stt_ms: number }

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const json = typeof init?.body === 'string'
  const res = await fetch(`/api/sprechen${path}`, {
    ...init, headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* ignore */ }
    throw new Error(`${res.status} ${detail}`)
  }
  return res.json() as Promise<T>
}

const post = <T>(path: string, body: unknown, method = 'POST') => req<T>(path, { method, body: JSON.stringify(body) })
const c = (courseId: string) => `?course=${encodeURIComponent(courseId)}`

export const sprechenApi = {
  list: (courseId: string) => req<RehearsalList>(c(courseId)),
  get: (courseId: string, id: string) => req<RehearsalFull>(`/rehearsals/${id}${c(courseId)}`),
  setReview: (courseId: string, id: string, review: Review) => post<unknown>(`/rehearsals/${id}/review${c(courseId)}`, { review }, 'PUT'),
  open: (courseId: string, rehearsalId: string, mode: 'ai' | 'self') =>
    post<Run>('/sessions', { course_id: courseId, rehearsal_id: rehearsalId, mode }),
  run: (id: string) => req<Run>(`/sessions/${id}`),
  say: (id: string, teil: number, content: string, audio: string | null, slide = 0) =>
    post<{ reply: TalkMessage | null }>(`/sessions/${id}/parts/${teil}/say`, { content, audio, slide }),
  transcribe: (id: string, blob: Blob) => {
    const f = new FormData()
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
    f.append('audio', blob, `turn.${ext}`)
    return req<Transcript>(`/sessions/${id}/transcribe`, { method: 'POST', body: f })
  },
  audioUrl: (id: string, name: string) => `/api/sprechen/sessions/${encodeURIComponent(id)}/audio/${encodeURIComponent(name)}`,
  finish: (id: string, seconds: Record<string, number>, prepSeconds: number) =>
    post<RehearsalReview>(`/sessions/${id}/finish`, { seconds, prep_seconds: prepSeconds }),
}
