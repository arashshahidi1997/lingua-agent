// Official mock exams (MOCK): formats, modules and the verdict, mirrored from src/lingua_agent/stats/mocks.py
// so a result logged with no connection shows its verdict before it syncs (OFF). No imports: the parity
// tool runs this file with Node (`PYTHONPATH=src python tools/mock_verdict_parity.py`). Keep the two in step.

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
  updated_at: string
  title: string
  results: MockModuleOut[]
  verdict: MockVerdict
  /** Logged or edited with no connection; waiting in the outbox. Set by the app, never by the server. */
  pending?: boolean
}

export interface FormatModule { module: string; label: string; english: string; max: number }

export interface Mocks {
  kinds: { kind: MockKindId; title: string; format: MockFormat | null }[]
  formats: Record<MockFormat, FormatModule[]>
  results: MockResult[]
  note: string
}

export const MOCK_FORMATS: Record<MockFormat, FormatModule[]> = {
  goethe: [
    { module: 'lesen', label: 'Lesen', english: 'Reading', max: 100 },
    { module: 'hoeren', label: 'Hören', english: 'Listening', max: 100 },
    { module: 'schreiben', label: 'Schreiben', english: 'Writing', max: 100 },
    { module: 'sprechen', label: 'Sprechen', english: 'Speaking', max: 100 },
  ],
  telc: [
    { module: 'lesen', label: 'Leseverstehen', english: 'Reading', max: 75 },
    { module: 'sprachbausteine', label: 'Sprachbausteine', english: 'Language elements', max: 30 },
    { module: 'hoeren', label: 'Hörverstehen', english: 'Listening', max: 75 },
    { module: 'schreiben', label: 'Schriftlicher Ausdruck', english: 'Writing', max: 45 },
    { module: 'sprechen', label: 'Mündliche Prüfung', english: 'Speaking', max: 75 },
  ],
}

export const MOCK_KINDS: Mocks['kinds'] = [
  { kind: 'goethe-modellsatz', title: 'Goethe B1 Modellsatz Erwachsene', format: 'goethe' },
  { kind: 'goethe-uebungssatz', title: 'Goethe B1 Übungssatz Erwachsene', format: 'goethe' },
  { kind: 'telc-uebungstest-1', title: 'telc Deutsch B1 Übungstest 1', format: 'telc' },
  { kind: 'other', title: 'Other', format: null },
]

export const MOCK_NOTE = 'Scores from the official practice sets, marked by you. The app keeps only your points, never the ' +
  'exam material. Schreiben and Sprechen are hard to mark yourself: use the official criteria and be strict.'

const TELC_WRITTEN = ['lesen', 'sprachbausteine', 'hoeren', 'schreiben']
const SKILL_OF: Record<string, string> = {
  lesen: 'lesen', hoeren: 'hoeren', schreiben: 'schreiben', sprechen: 'sprechen', sprachbausteine: 'grammatik',
}
const PASS = 0.6, READY = 0.7

/** Python's round() for a percentage: halves go to the even number. */
function pct(x: number): string {
  const v = x * 100
  const f = Math.floor(v)
  const d = v - f
  const r = Math.abs(d - 0.5) < 1e-9 ? (f % 2 === 0 ? f : f + 1) : Math.round(v)
  return `${r}%`
}

/** Python's `:g` for the points we store (at most a few decimals). */
const g = (x: number) => String(Number(x.toPrecision(6)))

const join = (labels: string[]) =>
  labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`

export function describeMock(rec: MockIn & { id: string; created_at: string; updated_at: string }): MockResult {
  const fmt: MockFormat = MOCK_KINDS.find((k) => k.kind === rec.kind)?.format ?? rec.format ?? 'goethe'
  const order = MOCK_FORMATS[fmt].map((m) => m.module)
  const info = Object.fromEntries(MOCK_FORMATS[fmt].map((m) => [m.module, m]))
  const modules = [...rec.modules].sort((a, b) => order.indexOf(a.module) - order.indexOf(b.module))
  const results: MockModuleOut[] = modules.map((m) => {
    const share = m.points / m.max
    const band = share >= READY ? 'ready' : share >= PASS ? 'close' : 'weak'
    return { ...m, label: info[m.module].label, english: info[m.module].english, skill: SKILL_OF[m.module],
      share, band, passed: share >= PASS }
  })
  const logged = new Set(results.map((r) => r.module))
  const missing = MOCK_FORMATS[fmt].filter((m) => !logged.has(m.module)).map((m) => m.label)
  const weak = results.filter((r) => r.band === 'weak').map((r) => r.label)
  const close = results.filter((r) => r.band === 'close').map((r) => r.label)
  let level: MockVerdict['level'], headline: string, detail: string, weakOut: string[]
  if (weak.length) {
    level = 'train'
    headline = `Two weeks on ${join(weak)}, then another mock`
    detail = `${join(weak)} ${weak.length === 1 ? 'is' : 'are'} under 60%. Spend about two weeks mostly ` +
      'on that, then take another official mock before booking.'
    weakOut = weak
  } else if (close.length) {
    level = 'book-later'
    headline = 'Book 4–6 weeks out, train the weak modules'
    detail = `Every module is at 60% or more, but ${join(close)} ${close.length === 1 ? 'is' : 'are'} under ` +
      '70%: too close to the line for exam-day nerves. Book a date 4–6 weeks away and train ' +
      `${close.length === 1 ? 'it' : 'them'} until then.`
    weakOut = close
  } else {
    level = 'ready'
    headline = 'Ready to book'
    detail = '70% or more in every module logged.'
    weakOut = []
  }
  if (missing.length) {
    detail += ` Not logged: ${join(missing)}, so this covers only the modules you entered.`
    if (level === 'ready') headline = `Ready to book ${join(results.map((r) => r.label))}`
  }
  let rule: string
  if (fmt === 'goethe') {
    const passed = results.filter((r) => r.passed).map((r) => r.label)
    rule = 'Goethe B1 is modular: each module passes on its own at 60%, and you can book, take or retake ' +
      'modules separately.'
    if (passed.length) rule += ` On this mock you would have passed ${join(passed)}.`
  } else {
    rule = 'telc Deutsch B1 passes as a whole: 60% of the written part (225 points) and 60% of the oral part (75).'
    const written = modules.filter((m) => TELC_WRITTEN.includes(m.module))
    const oral = modules.find((m) => m.module === 'sprechen')
    const parts: string[] = []
    if (written.length === TELC_WRITTEN.length) {
      const pts = written.reduce((n, m) => n + m.points, 0), mx = written.reduce((n, m) => n + m.max, 0)
      parts.push(`written ${g(pts)}/${g(mx)} (${pct(pts / mx)}, ${pts / mx >= PASS ? 'pass' : 'not a pass'})`)
    } else if (written.length) {
      parts.push('written part incomplete')
    }
    if (oral) {
      parts.push(`oral ${g(oral.points)}/${g(oral.max)} (${pct(oral.points / oral.max)}, ` +
        `${oral.points / oral.max >= PASS ? 'pass' : 'not a pass'})`)
    }
    if (parts.length) rule += ` Here: ${parts.join('; ')}.`
  }
  const title = rec.kind === 'other' ? rec.name : MOCK_KINDS.find((k) => k.kind === rec.kind)!.title
  return { ...rec, format: fmt, name: rec.kind === 'other' ? rec.name : '', modules, title, results,
    verdict: { level, headline, detail, weak: weakOut, missing, pass_rule: rule } }
}
