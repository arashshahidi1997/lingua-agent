// Wortfamilien in the Lab: verb roots with their prefix verbs and nouns, cards, and context drills.
// Mirrors src/lingua_agent/api/family_routes.py and src/lingua_agent/course/families.py.

export type FamilyReview = 'pending' | 'approved'

export interface FamilySummary {
  id: string
  root: string           // "stehen"
  gloss: string          // "to stand"
  english: string        // an English relative of the root
  review: FamilyReview
  word_count: number
  exam_count: number
  drill_count: number
  done: boolean
  best_score: number | null
}

export interface FamilyWord {
  id: string
  text: string           // as on the card: "aufstehen", "sich vorstellen", "der Zustand"
  gloss: string
  pos: 'verb' | 'noun' | 'adj'
  sep: boolean | null    // verbs: separable prefix
  exam: boolean
  note: string
  example: { text: string; gloss: string }
  in_cards: boolean
}

export interface FamilyDrill { id: string; sentence: string; choices: string[] }

export interface Family extends FamilySummary {
  course_id: string
  idea: string
  intro: string
  words: FamilyWord[]
  drills: FamilyDrill[]
}

export interface DrillCheck { correct: boolean; answer: string; gloss: string; why: string }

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

export const familiesApi = {
  list: (courseId: string) => req<FamilySummary[]>(`/${courseId}/families`),
  get: (courseId: string, id: string) => req<Family>(`/${courseId}/families/${id}`),
  setReview: (courseId: string, id: string, review: FamilyReview) => post<void>(`/${courseId}/families/${id}/review`, { review }, 'PUT'),
  check: (courseId: string, id: string, drill: string, answer: string) => post<DrillCheck>(`/${courseId}/families/${id}/check`, { drill, answer }),
  complete: (courseId: string, id: string, body: { results: { item_id: string; correct: boolean }[]; seconds: number; event_id: string }) =>
    post<{ score: number }>(`/${courseId}/families/${id}/complete`, body),
  addCard: (courseId: string, id: string, word: string) => post<{ id: string; created: boolean }>(`/${courseId}/families/${id}/cards`, { word }),
}
