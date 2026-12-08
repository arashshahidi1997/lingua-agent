import { useCallback, useEffect, useState } from 'react'
import { Check, Undo2, X } from 'lucide-react'
import { errorMessage, useAsync } from '../lib/hooks'
import { STAGE_INFO } from '../lib/stages-api'
import { latestMockBySkill, mocksApi, statsApi, type MockMark, type SkillStat, type Stats, type VocabCheck, type VocabEstimate } from '../lib/stats-api'
import { MockDiamond, MocksSection } from './StatsMocks'
import type { Stage } from '../lib/api'
import { languageName } from '../lib/rtl'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Button, ErrorNote, Loading, Page, Panel, Screen, SectionLabel } from '../components/ui'

/**
 * Stats: where you stand in the current course. Words by stage (and where they came from), an estimate of
 * your vocabulary from a frequency list with an optional yes/no check, and strength per skill against the
 * Goethe B1 pass mark. Opened from Today. Charts are small and every figure is also written out.
 * For an exam course, official mock exam results (MOCK, StatsMocks.tsx) sit next to the skill bars.
 */
export default function StatsView() {
  const nav = useNav()
  const { pair } = useSettings()
  const [checking, setChecking] = useState(false)
  const stats = useAsync(`stats|${pair.target}|${pair.support}|${nav.dataVersion}`,
    () => statsApi.get(pair.target, pair.support))
  const exam = !!stats.data?.course?.exam
  const mocks = useAsync(exam ? `mocks|${pair.target}|${nav.dataVersion}` : null, () => mocksApi.get(pair.target))

  if (checking) {
    return (
      <VocabCheckView
        onDone={() => { setChecking(false); stats.reload() }}
        onCancel={() => setChecking(false)}
      />
    )
  }
  const d = stats.data
  return (
    <Screen title="Stats" onBack={nav.close} label="Stats">
      <Page className="py-6">
        {stats.loading && !d && <Loading />}
        <ErrorNote error={stats.error} onRetry={stats.reload} />
        {d && (
          <div className="space-y-10">
            <header>
              <h1 className="text-[1.65rem] font-semibold leading-tight tracking-tight">Where you stand</h1>
              <p className="mt-1 text-[15px] text-ink-2">{d.course ? d.course.title : 'No course for this language pair'}</p>
            </header>
            <StagesSection stats={d} />
            <VocabSection vocab={d.vocab} language={languageName(pair.target)} onCheck={() => setChecking(true)} />
            {d.skills && <SkillsSection skills={d.skills} marks={exam ? latestMockBySkill(mocks.data) : {}} />}
            {exam && <MocksSection mocks={mocks.data} error={mocks.error} onRetry={mocks.reload} onChanged={mocks.reload} />}
          </div>
        )}
      </Page>
    </Screen>
  )
}

const pct = (x: number) => `${Math.round(x * 100)}%`
const fmt = (n: number) => n.toLocaleString('en-GB')

/** Stage shades: one hue, light (exposed) to full (active), from the course's own accent, so light and dark both work. */
const STAGE_SHADE: Record<Stage, string> = {
  exposed: 'color-mix(in oklab, var(--accent) 30%, var(--surface))',
  passive: 'color-mix(in oklab, var(--accent) 55%, var(--surface))',
  'semi-active': 'color-mix(in oklab, var(--accent) 78%, var(--surface))',
  active: 'var(--accent)',
}

// ---- words by stage ----------------------------------------------------------------------

function StagesSection({ stats }: { stats: Stats }) {
  const { stages, total, due, sources } = stats.stages
  const all = stages.reduce((n, st) => n + total[st], 0)
  const dueAll = stages.reduce((n, st) => n + due[st], 0)
  return (
    <section aria-labelledby="stats-stages">
      <SectionLabel><span id="stats-stages">Words by stage</span></SectionLabel>
      <Panel className="p-4 sm:p-5">
        <p className="text-[15px] text-ink">
          <span className="text-2xl font-semibold tabular-nums">{fmt(all)}</span> words and phrases on cards
          {dueAll > 0 && <span className="text-ink-2"> · {fmt(dueAll)} due now</span>}
        </p>
        {all > 0 && (
          <div className="mt-3 flex h-3 w-full gap-[2px] overflow-hidden rounded-full" aria-hidden>
            {stages.filter((st) => total[st] > 0).map((st) => (
              <div key={st} style={{ flexGrow: total[st], background: STAGE_SHADE[st] }} className="h-full first:rounded-s-full last:rounded-e-full" />
            ))}
          </div>
        )}
        <table className="mt-3 w-full text-[14px]">
          <caption className="sr-only">Cards per stage, and how many are due</caption>
          <thead>
            <tr className="text-start text-[12px] text-ink-3">
              <th scope="col" className="py-1 text-start font-normal">Stage</th>
              <th scope="col" className="py-1 text-end font-normal">Words</th>
              <th scope="col" className="py-1 text-end font-normal">Due</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((st) => (
              <tr key={st} className="border-t border-line">
                <th scope="row" className="py-1.5 text-start font-normal">
                  <span className="me-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: STAGE_SHADE[st] }} aria-hidden />
                  {STAGE_INFO[st].label}
                  <span className="ms-2 hidden text-[12px] text-ink-3 sm:inline">{STAGE_INFO[st].detail}</span>
                </th>
                <td className="py-1.5 text-end tabular-nums">{fmt(total[st])}</td>
                <td className="py-1.5 text-end tabular-nums text-ink-2">{due[st] ? fmt(due[st]) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      {sources.length > 0 && (
        <Panel className="mt-3 overflow-x-auto p-4 sm:p-5">
          <table className="w-full min-w-[22rem] text-[13px]">
            <caption className="mb-2 text-start text-[13px] text-ink-3">Where the words came from</caption>
            <thead>
              <tr className="text-[12px] text-ink-3">
                <th scope="col" className="py-1 text-start font-normal">Source</th>
                {stages.map((st) => <th key={st} scope="col" className="py-1 text-end font-normal">{STAGE_INFO[st].label}</th>)}
              </tr>
            </thead>
            <tbody>
              {sources.map((row) => (
                <tr key={row.source} className="border-t border-line">
                  <th scope="row" className="py-1.5 pe-2 text-start font-normal">{row.label}</th>
                  {stages.map((st) => (
                    <td key={st} className="py-1.5 text-end tabular-nums">{row.counts[st] ? fmt(row.counts[st]) : '–'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </section>
  )
}

// ---- vocabulary estimate ------------------------------------------------------------------

const CARD_SHADE = 'var(--accent)'
const CHECK_SHADE = 'color-mix(in oklab, var(--accent) 45%, var(--surface))'

function VocabSection({ vocab, language, onCheck }: { vocab: VocabEstimate; language: string; onCheck: () => void }) {
  return (
    <section aria-labelledby="stats-vocab">
      <SectionLabel><span id="stats-vocab">Your {language} vocabulary</span></SectionLabel>
      <Panel className="p-4 sm:p-5">
        {!vocab.available ? (
          <p className="text-[15px] text-ink-2">{vocab.note}</p>
        ) : (
          <>
            {vocab.estimate !== null ? (
              <p className="text-[15px] text-ink">
                About <span className="text-2xl font-semibold tabular-nums">{fmt(vocab.estimate)}</span> of the {fmt(vocab.list_size)} most common words
                <span className="mt-0.5 block text-[13px] text-ink-2">
                  Likely between {fmt(vocab.low ?? 0)} and {fmt(vocab.high ?? 0)} (90% range)
                  {vocab.checked_at && <> · check of {new Date(vocab.checked_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</>}
                </span>
              </p>
            ) : (
              <p className="text-[15px] text-ink">
                At least <span className="text-2xl font-semibold tabular-nums">{fmt(vocab.cards_known)}</span> of the {fmt(vocab.list_size)} most common words
                <span className="mt-0.5 block text-[13px] text-ink-2">From your cards (passive or higher) alone</span>
              </p>
            )}
            <p className="mt-3 text-[13px] text-ink-2">{vocab.note}</p>
            <BandChart vocab={vocab} />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button onClick={onCheck}>{vocab.checked_at ? 'Check again' : 'Take the quick check'}</Button>
              <span className="text-[13px] text-ink-3">About 3 minutes: 68 words, yes or no</span>
            </div>
            <p className="mt-3 text-[12px] text-ink-3">Word list: {vocab.source}.</p>
          </>
        )}
      </Panel>
    </section>
  )
}

function BandChart({ vocab }: { vocab: VocabEstimate }) {
  const checked = vocab.estimate !== null
  return (
    <figure className="mt-4">
      <figcaption className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
        <span>Share known, by frequency rank</span>
        <span><span className="me-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: CARD_SHADE }} aria-hidden />on your cards</span>
        {checked && <span><span className="me-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: CHECK_SHADE }} aria-hidden />from the check</span>}
      </figcaption>
      <table className="w-full text-[13px]">
        <caption className="sr-only">Share of each frequency band known: from cards, and estimated from the check</caption>
        <tbody>
          {vocab.bands.map((b) => {
            const cardShare = b.cards / b.size
            const checkShare = Math.max(0, b.known_share - cardShare)
            return (
              <tr key={b.lo}>
                <th scope="row" className="w-24 py-1 pe-2 text-start font-normal tabular-nums text-ink-2">{fmt(b.lo)}–{fmt(b.hi)}</th>
                <td className="py-1">
                  <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset" aria-hidden>
                    {cardShare > 0 && <div className="h-full rounded-s-full" style={{ width: `${cardShare * 100}%`, background: CARD_SHADE }} />}
                    {checkShare > 0 && <div className="h-full" style={{ width: `${checkShare * 100}%`, background: CHECK_SHADE }} />}
                  </div>
                </td>
                <td className="w-28 py-1 ps-2 text-end tabular-nums">
                  {pct(b.known_share)}
                  <span className="sr-only"> known ({fmt(b.cards)} on cards{checked ? `, ${b.yes} of ${b.checked} said yes in the check` : ''})</span>
                  <span className="ms-1 text-[12px] text-ink-3" aria-hidden>({fmt(b.cards)})</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-1 text-[12px] text-ink-3">In brackets: words on your cards in that band.</p>
    </figure>
  )
}

// ---- the yes/no check -------------------------------------------------------------------

function VocabCheckView({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { pair } = useSettings()
  const check = useAsync<VocabCheck>(`vcheck|${pair.target}`, () => statsApi.check(pair.target, pair.support))
  const [answers, setAnswers] = useState<{ word: string; yes: boolean }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<VocabEstimate | null>(null)
  const items = check.data?.items ?? []
  const i = answers.length
  const word = items[i]?.word

  const finish = useCallback(async (all: { word: string; yes: boolean }[]) => {
    setBusy(true); setError(null)
    try {
      setResult(await statsApi.submitCheck(pair.target, pair.support, all))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }, [pair.target, pair.support])

  const answer = useCallback((yes: boolean) => {
    if (!word || busy) return
    const next = [...answers, { word, yes }]
    setAnswers(next)
    if (next.length === items.length) void finish(next)
  }, [answers, word, items.length, busy, finish])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (result || !word) return
      if (e.key === 'y' || e.key === 'j' || e.key === 'ArrowRight') { e.preventDefault(); answer(true) }
      if (e.key === 'n' || e.key === 'ArrowLeft') { e.preventDefault(); answer(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answer, result, word])

  return (
    <Screen title="Vocabulary check" onBack={onCancel} backIcon="close" label="Vocabulary check">
      <Page className="py-6">
        {check.loading && !check.data && <Loading />}
        <ErrorNote error={check.error ?? error} onRetry={check.error ? check.reload : () => void finish(answers)} />
        {result ? (
          <div className="space-y-4 text-center">
            <p className="text-[15px] text-ink-2">Done.</p>
            {result.estimate !== null ? (
              <p className="text-ink">About <span className="text-3xl font-semibold tabular-nums">{fmt(result.estimate)}</span> words
                <span className="block text-[13px] text-ink-2">likely {fmt(result.low ?? 0)}–{fmt(result.high ?? 0)}</span></p>
            ) : <p className="text-[15px] text-ink">{result.note}</p>}
            {result.false_alarms > 0 && !result.guessing && (
              <p className="text-[13px] text-ink-2">You said yes to {result.false_alarms} of {result.pseudo} made-up words; the estimate is corrected for that.</p>
            )}
            <Button onClick={onDone}>Back to Stats</Button>
          </div>
        ) : word ? (
          <div className="mx-auto max-w-md text-center">
            <p className="text-[13px] text-ink-3">
              {i + 1} of {items.length} · Do you know what this word means? Some are made up: say no to those.
            </p>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-line" aria-hidden>
              <div className="h-full bg-(--road)" style={{ width: `${(i / items.length) * 100}%` }} />
            </div>
            <p lang={pair.target} aria-live="polite" className="my-12 font-serif text-4xl font-medium text-ink">{word}</p>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" onClick={() => answer(false)} disabled={busy}>
                <X size={18} aria-hidden /> No
              </Button>
              <Button size="lg" onClick={() => answer(true)} disabled={busy}>
                <Check size={18} aria-hidden /> I know it
              </Button>
            </div>
            <div className="mt-4 flex items-center justify-between text-[13px]">
              <button type="button" className="inline-flex items-center gap-1 text-ink-2 underline-offset-2 hover:underline disabled:opacity-40"
                onClick={() => setAnswers(answers.slice(0, -1))} disabled={i === 0 || busy}>
                <Undo2 size={14} aria-hidden /> Undo
              </button>
              {i >= 20 && (
                <button type="button" className="text-ink-2 underline-offset-2 hover:underline" onClick={() => void finish(answers)} disabled={busy}>
                  Finish early
                </button>
              )}
            </div>
            <p className="mt-6 text-[12px] text-ink-3">Say yes only if a meaning comes to mind. Keys: Y or → for yes, N or ← for no.</p>
          </div>
        ) : busy ? <Loading label="Working it out" /> : null}
      </Page>
    </Screen>
  )
}

// ---- skills ----------------------------------------------------------------------------

function SkillsSection({ skills, marks }: { skills: NonNullable<Stats['skills']>; marks: Record<string, MockMark> }) {
  const mark = skills.pass_mark
  const anyMock = Object.keys(marks).length > 0
  return (
    <section aria-labelledby="stats-skills">
      <SectionLabel><span id="stats-skills">Skills</span></SectionLabel>
      <Panel className="p-4 sm:p-5">
        {mark !== null && (
          <p className="mb-3 flex items-center gap-2 text-[12px] text-ink-3">
            <span className="inline-block h-3 border-s-2 border-dashed border-ink-2" aria-hidden />
            Goethe B1 pass mark: {pct(mark)} in each module
            {anyMock && <span className="ms-3 inline-flex items-center gap-1.5"><MockDiamond /> your latest official mock</span>}
          </p>
        )}
        <ul className="divide-y divide-line">
          {skills.skills.map((s) => <SkillRow key={s.skill} s={s} mark={mark} mock={marks[s.skill]} />)}
        </ul>
        <p className="mt-3 text-[13px] text-ink-2">{skills.note}</p>
      </Panel>
    </section>
  )
}

function SkillRow({ s, mark, mock }: { s: SkillStat; mark: number | null; mock?: MockMark }) {
  const thin = s.score === null || !s.enough
  const enough = s.exam_enough ?? 10
  return (
    <li className="py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] text-ink">
          <span lang="de">{s.label}</span> <span className="text-[13px] text-ink-3">{s.english}</span>
        </span>
        <span className={`tabular-nums ${thin ? 'text-ink-3' : 'text-ink'}`}>
          {s.score === null ? 'no data' : pct(s.score)}
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-3">
        <ScoreBar score={s.score} mark={mark} faint={thin} mock={mock?.share} />
        <Sparkline s={s} mark={mark} />
      </div>
      {mock && (
        <p className="mt-1 text-[13px] text-ink-2">
          <MockDiamond className="me-2 align-middle" />
          Official mock: <span className="font-medium tabular-nums text-ink">{pct(mock.share)}</span>
          {mark !== null && <> · {mock.share >= mark ? 'at or above' : 'below'} the {pct(mark)} mark</>}
          <span className="block ps-[1.1rem] text-[12px] text-ink-3">
            {mock.label !== s.label ? <><span lang="de">{mock.label}</span>, </> : null}<span lang="de">{mock.title}</span>,{' '}
            {new Date(`${mock.taken_on}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
          </span>
        </p>
      )}
      {s.exam_score !== null && (
        <p className="mt-1 text-[13px] text-ink-2">
          Exam tasks only: <span className="font-medium tabular-nums text-ink">{pct(s.exam_score)}</span> ({s.exam_n} {s.exam_unit ?? 'answers'})
          {mark !== null && s.exam_n >= enough && <> · {s.exam_score >= mark ? 'at or above' : 'below'} the {pct(mark)} mark</>}
          {s.exam_n < enough && <> · too few to compare with the mark</>}
        </p>
      )}
      {s.note && <p className="mt-1 text-[13px] text-ink-3">{s.note}</p>}
      {s.sources.length > 0 && (
        <details className="mt-1 text-[13px] text-ink-2">
          <summary className="cursor-pointer text-ink-3">From</summary>
          <ul className="mt-1 space-y-0.5">
            {s.sources.map((src) => (
              <li key={src.source}>{src.label}: <span className="tabular-nums">{pct(src.score)}</span> <span className="text-ink-3">({src.n} {src.unit})</span></li>
            ))}
          </ul>
          {s.trend.length > 0 && (
            <p className="mt-1 text-ink-3">By week: {s.trend.map((w) => `${new Date(w.week).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${pct(w.score)}`).join(' · ')}</p>
          )}
        </details>
      )}
    </li>
  )
}

function ScoreBar({ score, mark, faint, mock }: { score: number | null; mark: number | null; faint: boolean; mock?: number }) {
  return (
    <div className="relative h-2.5 min-w-0 flex-1 rounded-full bg-surface-2 ring-1 ring-line ring-inset" aria-hidden>
      {score !== null && (
        <div className="h-full rounded-full" style={{
          width: `${Math.max(2, score * 100)}%`,
          background: faint ? 'color-mix(in oklab, var(--accent) 40%, var(--surface))' : 'var(--accent)',
        }} />
      )}
      {mark !== null && (
        <div className="absolute -top-1 -bottom-1 border-s-2 border-dashed border-ink-2" style={{ insetInlineStart: `${mark * 100}%` }} />
      )}
      {mock !== undefined && (
        <MockDiamond className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2"
          style={{ insetInlineStart: `${Math.min(1, mock) * 100}%` }} />
      )}
    </div>
  )
}

/** The last weeks as a small line: one point per week with practice, 0–100%, the pass mark dashed. */
function Sparkline({ s, mark }: { s: SkillStat; mark: number | null }) {
  const W = 88, H = 28, P = 4
  const pts = s.trend
  if (pts.length === 0) return <span className="w-[88px] shrink-0" aria-hidden />
  const weeks = 8
  const last = new Date(pts[pts.length - 1].week).getTime()
  const x = (w: string) => {
    const back = Math.round((last - new Date(w).getTime()) / (7 * 864e5))
    return W - P - (Math.min(back, weeks - 1) / (weeks - 1)) * (W - 2 * P)
  }
  const y = (v: number) => H - P - v * (H - 2 * P)
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.week).toFixed(1)},${y(p.score).toFixed(1)}`).join(' ')
  const label = `${s.english} by week: ${pts.map((p) => `week of ${p.week} ${pct(p.score)}`).join(', ')}`
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="shrink-0">
      {mark !== null && <line x1={P} x2={W - P} y1={y(mark)} y2={y(mark)} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="3 3" />}
      {pts.length > 1 && <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
      {pts.map((p) => (
        <circle key={p.week} cx={x(p.week)} cy={y(p.score)} r={3} fill="var(--accent)" stroke="var(--surface)" strokeWidth={1.5}>
          <title>{`Week of ${p.week}: ${pct(p.score)} (${p.n})`}</title>
        </circle>
      ))}
    </svg>
  )
}
