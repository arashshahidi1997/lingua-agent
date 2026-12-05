// Redemittel in the Lab: phrase sets by function, context exercises, phrases as Review cards.
// Mirrors src/lingua_agent/api/phrase_routes.py and src/lingua_agent/course/phrases.py.

export type Register = 'neutral' | 'formal' | 'informal'
export type PhraseReview = 'pending' | 'approved'

export interface PhraseSetSummary {
  id: string
  title: string          // English: what the phrases do
  title_target: string   // German
  exam: boolean          // trains a Goethe B1 task: shown with an "Exam" label
  review: PhraseReview
  phrase_count: number
  exercise_count: number
  done: boolean
  best_score: number | null
}

export interface Phrase {
  id: string
  text: string
  gloss: string
  level: Register
  note: string
  example: { text: string; gloss: string }
  say: string            // what the voice reads
  in_cards: boolean
}

export interface PhraseExercise {
  id: string
  kind: 'gap' | 'register' | 'order'
  situation: string
  lines: { who: string; text: string }[]   // gap: one line holds ___
  prompt: string
  choices: string[]
  parts: string[]        // order: scrambled
  typed: boolean         // gap without choices: type the missing words
}

export interface TaskLink { kind: 'writing' | 'talk'; id: string; title: string }

export interface PhraseSet extends PhraseSetSummary {
  course_id: string
  intro: string
  used_in: TaskLink[]
  phrases: Phrase[]
  exercises: PhraseExercise[]
}

export interface PhraseCheck { correct: boolean; answer: string; note: string | null; why: string }
export interface SetLink { id: string; title: string; exam: boolean }
export type PhraseLinks = Record<'writing' | 'talk', Record<string, SetLink[]>>

export const GAP = '___'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/courses${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* ignore */ }
    throw new Error(`${res.status} ${detail}`)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

const post = <T>(path: string, body: unknown, method = 'POST') => req<T>(path, { method, body: JSON.stringify(body) })

export const phrasesApi = {
  sets: (courseId: string) => req<PhraseSetSummary[]>(`/${courseId}/phrases`),
  set: (courseId: string, setId: string) => req<PhraseSet>(`/${courseId}/phrases/${setId}`),
  setReview: (courseId: string, setId: string, review: PhraseReview) =>
    post<void>(`/${courseId}/phrases/${setId}/review`, { review }, 'PUT'),
  check: (courseId: string, setId: string, exercise: string, answer: string) =>
    post<PhraseCheck>(`/${courseId}/phrases/${setId}/check`, { exercise, answer }),
  complete: (courseId: string, setId: string, body: { results: { item_id: string; correct: boolean }[]; seconds: number; event_id: string }) =>
    post<{ score: number }>(`/${courseId}/phrases/${setId}/complete`, body),
  addCard: (courseId: string, setId: string, phrase: string) =>
    post<{ id: string; created: boolean }>(`/${courseId}/phrases/${setId}/cards`, { phrase }),
  links: (courseId: string) => req<PhraseLinks>(`/${courseId}/phrase-links`),
}

export const REGISTER_LABEL: Record<Register, string> = { neutral: '', formal: 'formal · Sie', informal: 'informal · du' }
