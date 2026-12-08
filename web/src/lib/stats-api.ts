// Stats: where you stand. Mirrors src/lingua_agent/api/stats_routes.py and src/lingua_agent/stats/*.py.

import { apiFetch } from './net'
import type { Stage } from './api'

export interface VocabBand {
  lo: number
  hi: number
  size: number
  cards: number
  checked: number
  yes: number
  known_share: number
  estimate: number
}

export interface VocabEstimate {
  available: boolean
  list_size: number
  source: string
  cards_known: number
  estimate: number | null
  low: number | null
  high: number | null
  checked_at: string | null
  false_alarms: number
  pseudo: number
  guessing: boolean
  bands: VocabBand[]
  note: string
}

export interface SkillSource { source: string; label: string; unit: string; score: number; n: number }
export interface WeekPoint { week: string; score: number; n: number }

export interface SkillStat {
  skill: string
  label: string
  english: string
  score: number | null
  exam_score: number | null
  exam_n: number
  enough: boolean
  recent: boolean
  note: string
  sources: SkillSource[]
  trend: WeekPoint[]
}

export interface Stats {
  target: string
  course: { id: string; title: string; exam: boolean } | null
  stages: {
    stages: Stage[]
    total: Record<Stage, number>
    due: Record<Stage, number>
    sources: { source: string; label: string; counts: Record<Stage, number> }[]
  }
  vocab: VocabEstimate
  skills: { pass_mark: number | null; skills: SkillStat[]; note: string } | null
}

export interface VocabCheck { items: { word: string }[]; per_band: number; pseudo: number }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* ignore */ }
    throw new Error(`${res.status} ${detail}`)
  }
  return res.json() as Promise<T>
}

export const statsApi = {
  get: (target: string, support: string) => call<Stats>(`/stats?${new URLSearchParams({ target, support })}`),
  check: (target: string, support: string) =>
    call<VocabCheck>(`/stats/vocab-check?${new URLSearchParams({ target, support })}`),
  submitCheck: (target: string, support: string, answers: { word: string; yes: boolean }[]) =>
    call<VocabEstimate>(`/stats/vocab-check?${new URLSearchParams({ target, support })}`,
      { method: 'POST', body: JSON.stringify({ answers }) }),
}
