// DW slow news (NEWS): the newest episode from DW's podcast feed, the learner's pasted text, a drill.
// Mirrors src/lingua_agent/api/news_routes.py and src/lingua_agent/news/{dw,drill}.py.

import { apiFetch } from './net'
export const DW_SHOW_URL = 'https://www.dw.com/langsamenachrichten'

export interface NewsStatus {
  available: boolean   // the owner only
  drill: boolean       // ChatGPT through Codex is set up here
  show_url: string
}

export interface Episode {
  id: string
  title: string
  published: string
  page_url: string
  audio_url: string | null
  duration: string | null
}

export interface Latest {
  episode: Episode
  show_url: string
  fetched_at: string
  stale: boolean
  note: string
}

export interface Reading {
  episode: Episode
  paragraphs: string[]
  saved_at: string
}

export interface NewWord { lemma: string; meaning: string; sentence: string }
export interface Question { question: string; options: string[]; answer: number; evidence: string }
export interface Cloze { sentence: string; answer: string; hint: string }

export interface Drill {
  episode_id: string
  words: NewWord[]
  questions: Question[]
  cloze: Cloze[]
  cards: { id: string; lemma: string; created: boolean }[]
  provider: string
  model: string | null
  latency_seconds: number
  cached: boolean
}

export interface EpisodeState { reading: Reading | null; drill: Drill | null }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(`/api/news/dw${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* not JSON */ }
    throw new Error(detail)
  }
  return (await res.json()) as T
}

export const newsApi = {
  status: () => call<NewsStatus>('/status'),
  latest: (refresh = false) => call<Latest>(`/latest${refresh ? '?refresh=true' : ''}`),
  episode: (id: string) => call<EpisodeState>(`/${encodeURIComponent(id)}`),
  saveText: (id: string, text: string) =>
    call<Reading>(`/${encodeURIComponent(id)}/text`, { method: 'PUT', body: JSON.stringify({ text }) }),
  drill: (id: string) => call<Drill>(`/${encodeURIComponent(id)}/drill`, { method: 'POST' }),
}
