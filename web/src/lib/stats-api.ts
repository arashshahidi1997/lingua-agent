// Stats: where you stand. Mirrors src/lingua_agent/api/stats_routes.py and src/lingua_agent/stats/*.py.

import type { Stage } from './api'
import { newEventId } from './ids'
import { describeMock, MOCK_FORMATS, MOCK_KINDS, MOCK_NOTE, type MockIn, type MockResult, type Mocks } from './mock-verdict'
import { apiFetch, isNetworkError } from './net'
import { orQueue, pendingEntries } from './offline'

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
  exam_unit?: string          // "answers"; Sprechen: "rehearsal parts"
  exam_enough?: number        // exam-format evidence before the figure is held against the mark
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
//
// Writes go through the offline outbox (OFF): the app makes the id, a save is an idempotent PUT and a delete
// an idempotent POST, both stamped with when they happened. Until they sync, the list shows them from the
// outbox, with the verdict worked out on the tablet (lib/mock-verdict.ts).

export type { MockFormat, MockIn, MockKindId, MockModuleOut, MockResult, MockVerdict, Mocks } from './mock-verdict'

const mq = (target: string) => `?${new URLSearchParams({ target })}`
const mockPath = (target: string, id: string) => `/stats/mocks/${encodeURIComponent(id)}${mq(target)}`

/** A new id for a mock result (the server accepts [A-Za-z0-9_-]{6,64}). */
export const newMockId = () => `mock_${newEventId().replace(/-/g, '').slice(0, 16)}`

/** The server's list with the outbox's waiting saves and deletes for this language laid over it. */
function withPending(base: Mocks, target: string): Mocks {
  let results = [...base.results]
  for (const e of pendingEntries()) {
    const op = e.op
    if (op.type !== 'http' || !op.ref?.startsWith('mock:')) continue
    const u = new URL(op.path, 'http://x')
    if (u.searchParams.get('target') !== target) continue
    const id = op.ref.slice('mock:'.length)
    const old = results.find((r) => r.id === id)
    results = results.filter((r) => r.id !== id)
    if (op.method === 'PUT') {
      const when = new Date(e.at).toISOString()
      results.push({ ...describeMock({ ...(op.body as unknown as MockIn), id, created_at: old?.created_at ?? when, updated_at: when }), pending: true })
    }
  }
  results.sort((a, b) => (b.taken_on.localeCompare(a.taken_on) || b.created_at.localeCompare(a.created_at)))
  return { ...base, results }
}

const offlineBase = (): Mocks => ({ kinds: MOCK_KINDS, formats: MOCK_FORMATS, results: [], note: MOCK_NOTE })

export const mocksApi = {
  /** Kept for offline by apiFetch; a never-read list offline starts empty. Waiting changes are laid over it. */
  get: async (target: string): Promise<Mocks> => {
    let base: Mocks
    try {
      base = await call<Mocks>(`/stats/mocks${mq(target)}`)
    } catch (e) {
      if (!isNetworkError(e)) throw e
      base = offlineBase()
    }
    return withPending(base, target)
  },
  save: (target: string, id: string, body: MockIn, existing?: MockResult) =>
    orQueue<MockResult>({
      type: 'http', method: 'PUT', path: mockPath(target, id), body: { ...body }, kind: 'other',
      label: `Mock exam result ${existing ? 'edited' : 'logged'}`, ref: `mock:${id}`, stamp: 'at',
    }, () => {
      const now = new Date().toISOString()
      return { ...describeMock({ ...body, id, created_at: existing?.created_at ?? now, updated_at: now }), pending: true }
    }),
  remove: (target: string, id: string) =>
    orQueue<{ ok: boolean }>({
      type: 'http', method: 'POST', path: `/stats/mocks/${encodeURIComponent(id)}/delete${mq(target)}`, body: {},
      kind: 'other', label: 'Mock exam result deleted', ref: `mock:${id}`, stamp: 'at',
    }, () => ({ ok: true })),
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
