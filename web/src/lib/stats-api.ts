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
    try {
      const d = (await res.json()).detail
      // FastAPI validation errors come as a list; show their messages, not "[object Object]".
      detail = Array.isArray(d) ? d.map((e: { msg?: string }) => (e.msg ?? '').replace(/^Value error, /, '')).join('; ') : d ?? detail
    } catch { /* ignore */ }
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

// ---- official mock exams (MOCK) — mirrors src/lingua_agent/stats/mocks.py ----

export type MockFormat = 'goethe' | 'telc'
export type MockKindId = 'goethe-modellsatz' | 'goethe-uebungssatz' | 'telc-uebungstest-1' | 'other'

export interface MockModuleScore { module: string; points: number; max: number }

export interface MockIn {
  kind: MockKindId
  name: string
  format: MockFormat | null
  taken_on: string            // YYYY-MM-DD
  modules: MockModuleScore[]
  timed: boolean
  note: string
}

export interface MockModuleOut extends MockModuleScore {
  label: string
  english: string
  skill: string
  share: number
  band: 'ready' | 'close' | 'weak'
  passed: boolean
}

export interface MockVerdict {
  level: 'ready' | 'book-later' | 'train'
  headline: string
  detail: string
  weak: string[]
  missing: string[]
  pass_rule: string
}

export interface MockResult extends MockIn {
  id: string
  created_at: string
  title: string
  results: MockModuleOut[]
  verdict: MockVerdict
}

export interface Mocks {
  kinds: { kind: MockKindId; title: string; format: MockFormat | null }[]
  formats: Record<MockFormat, { module: string; label: string; english: string; max: number }[]>
  results: MockResult[]
  note: string
}

const mq = (target: string) => `?${new URLSearchParams({ target })}`

export const mocksApi = {
  get: (target: string) => call<Mocks>(`/stats/mocks${mq(target)}`),
  add: (target: string, body: MockIn) =>
    call<MockResult>(`/stats/mocks${mq(target)}`, { method: 'POST', body: JSON.stringify(body) }),
  update: (target: string, id: string, body: MockIn) =>
    call<MockResult>(`/stats/mocks/${encodeURIComponent(id)}${mq(target)}`, { method: 'PUT', body: JSON.stringify(body) }),
  remove: (target: string, id: string) =>
    call<{ ok: boolean }>(`/stats/mocks/${encodeURIComponent(id)}${mq(target)}`, { method: 'DELETE' }),
}

/** The newest official mock score per Stats skill (Sprachbausteine counts as Grammatik). */
export interface MockMark { share: number; title: string; taken_on: string; label: string }

export function latestMockBySkill(mocks: Mocks | undefined): Record<string, MockMark> {
  const out: Record<string, MockMark> = {}
  for (const m of mocks?.results ?? []) {       // newest first
    for (const r of m.results) {
      if (!out[r.skill]) out[r.skill] = { share: r.share, title: m.title, taken_on: m.taken_on, label: r.label }
    }
  }
  return out
}
