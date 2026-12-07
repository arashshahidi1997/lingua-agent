// Vocabulary stages: counts per stage and the "use it" task.
// Mirrors src/lingua_agent/api/stage_routes.py and src/lingua_agent/srs/{stages,use_it}.py.

import { apiFetch } from './net'
import { newEventId } from './ids'
import { orQueue } from './offline'
import type { Card, Stage } from './api'

export const STAGES: Stage[] = ['exposed', 'passive', 'semi-active', 'active']

/** Arash's labels (2026-12-05) and what each stage means in the steps behind it. */
export const STAGE_INFO: Record<Stage, { label: string; detail: string }> = {
  exposed: { label: 'Exposed', detail: 'Met in reading or listening' },
  passive: { label: 'Passive', detail: 'You recognise it: German → English' },
  'semi-active': { label: 'Semi-active', detail: 'You recall it, then use it in a new sentence' },
  active: { label: 'Active', detail: 'You wrote your own sentence with it' },
}

export interface StageCounts {
  target: string
  course: string | null
  stages: Stage[]
  total: Record<Stage, number>
  due: Record<Stage, number>
  by_source: Record<string, Record<Stage, number>>
}

export interface UseItTask {
  card: Card | null
  done: Card | null
  checker: 'model' | 'self'
  checklist: string[]
  example: { text: string; translation: string; source: string } | null
  candidates: number
}

export interface UseItResult {
  accepted: boolean
  verdict: 'good' | 'almost' | 'not yet'
  corrected: string
  feedback: string
  better: string
  checker: 'model' | 'self'
  provider: string | null
  model: string | null
  latency_seconds: number | null
  stage_before: Stage
  stage_after: Stage
  step_after: string
  example: { text: string; translation: string; source: string } | null
  checklist: string[]
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* ignore */ }
    throw new Error(`${res.status} ${detail}`)
  }
  return res.json() as Promise<T>
}

export const stagesApi = {
  counts: (target: string, course?: string) =>
    call<StageCounts>(`/cards/stages?${new URLSearchParams({ target, ...(course ? { course } : {}) })}`),
  useIt: (target: string) => call<UseItTask>(`/stages/use-it?${new URLSearchParams({ target })}`),
  check: (cardId: string, sentence: string) =>
    call<UseItResult>(`/stages/use-it/${cardId}`, { method: 'POST', body: JSON.stringify({ sentence }) }),
  // A self-check needs no model, so it works offline: it waits in the outbox (idempotent by event_id).
  selfCheck: (cardId: string, sentence: string, ok: boolean) =>
    orQueue<UseItResult>({ type: 'http', method: 'POST', path: `/stages/use-it/${cardId}/self`,
      body: { sentence, ok, event_id: newEventId() }, kind: 'review', label: 'Use it: self-check', stamp: 'at' },
    (): UseItResult => ({
      accepted: ok, verdict: ok ? 'good' : 'not yet', corrected: '', better: '', checker: 'self',
      feedback: 'Saved on this tablet. The card moves on when it syncs.', provider: null, model: null,
      latency_seconds: null, stage_before: 'semi-active', stage_after: 'semi-active', step_after: '', example: null,
      checklist: [],
    })),
}

// ---- the cloze answer ------------------------------------------------------------

export type Verdict = 'right' | 'almost' | 'wrong'

const fold = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ')
const loose = (s: string) => fold(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')

/** Exactly right; right but for capitals or umlaut spelling (ae/oe/ue/ss); or wrong. */
export function clozeVerdict(typed: string, answer: string): Verdict {
  if (fold(typed) === fold(answer)) return 'right'
  if (typed.trim() && loose(typed) === loose(answer)) return 'almost'
  return 'wrong'
}
