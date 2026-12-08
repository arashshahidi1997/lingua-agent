import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, Delete, Lightbulb, X } from 'lucide-react'
import { courseApi, type GrammarCheck, type GrammarExample, type GrammarTask, type GrammarTile, type GrammarTopic } from '../lib/course-api'
import { useAsync } from '../lib/hooks'
import { Markdown } from '../lib/markdown'
import { newEventId } from '../lib/ids'
import { dirOf, languageName } from '../lib/rtl'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Button, ErrorNote, Loading, Screen } from '../components/ui'
import { PlayButton } from '../components/PlayButton'

// Grammar lab, one topic: discover the pattern from examples (guess first), then the rule card, then
// practice (predict a new form, transform a sentence, or choose). Answers are checked by the server: Persian
// in script only (transliteration is a hint, never an answer), German with a gentle note for ae/oe/ue/ss and
// capitals. Target text takes the course's face: Vazirmatn right-to-left for Persian, Literata for German.
// Two learner toggles, kept with the other settings: word tiles (build the answer by tapping words instead of
// typing; both languages) and, for Persian, transliteration under each word.

/** Class for target-language text: the Persian face, or the book serif for a left-to-right course. */
const faceOf = (lang: string) => (dirOf(lang) === 'rtl' ? 'font-fa' : 'font-serif')

/** Transliteration hints are on: a Persian topic, and the learner's toggle (or a topic that is only heard). */
function useTrHints(lang: string, needsTr: boolean): boolean {
  const { settings } = useSettings()
  return dirOf(lang) === 'rtl' && (needsTr || settings.grammarTr)
}

type Step = 'discover' | 'rule' | 'practice' | 'done'

export default function GrammarTopicView({ courseId, topicId }: { courseId: string; topicId: string }) {
  const nav = useNav()
  const { data, error, loading, reload } = useAsync(`grammar|${courseId}|${topicId}`, () => courseApi.grammarTopic(courseId, topicId))
  return (
    <Screen title={data?.title ?? 'Grammar'} onBack={nav.close} label="Grammar">
      <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6">
        {loading && !data && <Loading />}
        <ErrorNote error={error} onRetry={reload} />
        {data && <Lab topic={data} />}
      </div>
    </Screen>
  )
}

function Lab({ topic }: { topic: GrammarTopic }) {
  const nav = useNav()
  const { pair } = useSettings()
  // The topic's own language (course ids start with it: de-en-b1), so a topic never borrows another pair's.
  const lang = topic.course_id.split('-')[0] || pair.target
  const [step, setStep] = useState<Step>(topic.done ? 'rule' : 'discover')
  const [guess, setGuess] = useState<number | null>(null)
  const [results, setResults] = useState<boolean[]>([])
  const [score, setScore] = useState<number | null>(null)
  const [saveErr, setSaveErr] = useState<string | null>(null)
  const [started] = useState(() => Date.now())
  const me = useMe()
  const [status, setStatus] = useState(topic.status)
  const [reviewing, setReviewing] = useState(false)
  const [reviewErr, setReviewErr] = useState<string | null>(null)

  const setReview = async (next: 'draft' | 'reviewed') => {
    setReviewing(true); setReviewErr(null)
    try {
      await courseApi.setGrammarStatus(topic.course_id, topic.id, next)
      setStatus(next)
      nav.bumpData()
    } catch (e) {
      setReviewErr(e instanceof Error ? e.message : String(e))
    } finally {
      setReviewing(false)
    }
  }

  const finish = async (res: boolean[]) => {
    setResults(res)
    setStep('done')
    try {
      const r = await courseApi.grammarComplete(topic.course_id, topic.id, {
        results: res.map((correct, i) => ({ item_id: String(i), correct })),
        seconds: Math.round((Date.now() - started) / 1000),
        event_id: newEventId(),
      })
      setScore(r.score)
      nav.bumpData()
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div>
      <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">
        Grammar lab{status === 'draft' ? ' · draft for your review' : ''}
      </p>
      {me?.owner && <ReviewBar status={status} busy={reviewing} error={reviewErr} onSet={setReview} />}
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">
        <bdi>{topic.title}</bdi> {topic.title_fa && <span className="font-normal text-ink-3">· <span lang="fa" dir="rtl" className="font-fa [unicode-bidi:isolate]">{topic.title_fa}</span></span>}
      </h1>
      <Steps step={step} />
      {(step === 'discover' || step === 'practice') && <LabToggles lang={lang} needsTr={topic.needs_tr} tiles={step === 'practice'} />}

      {step === 'discover' && (
        <section className="mt-6">
          {topic.intro && <p className="text-[16px] text-ink-2">{topic.intro}</p>}
          <ul className="mt-4 divide-y divide-line rounded-2xl bg-surface">
            {topic.examples.map((ex, i) => <ExampleRow key={i} ex={ex} lang={lang} needsTr={topic.needs_tr} />)}
          </ul>
          <p className="mt-6 text-[17px] font-medium text-ink">{topic.question}</p>
          <div className="mt-3 grid gap-2">
            {topic.choices.map((c, i) => {
              const picked = guess === i
              const tone = guess === null ? 'border-line-strong bg-surface hover:bg-surface-2'
                : i === topic.correct ? 'border-accent bg-accent-soft' : picked ? 'border-danger bg-danger-soft' : 'border-line bg-surface opacity-70'
              return (
                <button key={i} type="button" disabled={guess !== null} onClick={() => setGuess(i)}
                  className={`rounded-2xl border px-4 py-3 text-start text-[15px] text-ink transition-colors ${tone}`}>
                  <Markdown text={c} rtlLang={lang} />
                </button>
              )
            })}
          </div>
          {guess !== null && (
            <div className="mt-4 rounded-2xl bg-surface-2 px-4 py-3 text-[15px] text-ink-2">
              <p className="font-medium text-ink">{guess === topic.correct ? 'You found it.' : 'Not quite.'}</p>
              {topic.why && <Markdown text={topic.why} rtlLang={lang} className="mt-1" />}
              <Button className="mt-3" onClick={() => setStep('rule')}>See the rule <ArrowRight size={16} aria-hidden /></Button>
            </div>
          )}
        </section>
      )}

      {step === 'rule' && (
        <section className="mt-6">
          <div className="rounded-2xl border border-line bg-surface px-5 py-4">
            <p className="mb-2 flex items-center gap-2 text-[13px] font-medium uppercase tracking-[0.08em] text-accent">
              <Lightbulb size={15} aria-hidden /> Rule card
            </p>
            <Markdown text={topic.rule} rtlLang={lang} className="text-[15px] leading-relaxed text-ink-2" />
          </div>
          <Button className="mt-5" onClick={() => setStep('practice')}>
            Practice · {topic.tasks.length} tasks <ArrowRight size={16} aria-hidden />
          </Button>
          {topic.done && <p className="mt-2 text-[13px] text-ink-3">Done before{topic.best_score !== null ? ` · best ${Math.round(topic.best_score * 100)}%` : ''}.</p>}
        </section>
      )}

      {step === 'practice' && <Practice topic={topic} lang={lang} onDone={finish} />}

      {step === 'done' && (
        <section className="mt-8">
          <p className="text-[2rem] font-semibold tabular-nums">
            {results.filter(Boolean).length} / {results.length}
          </p>
          <p className="text-[15px] text-ink-2">
            {score === null && !saveErr ? 'Saving' : 'The rule card stays in your Grammar list.'}
          </p>
          <ErrorNote error={saveErr} />
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setStep('rule')}>Rule card</Button>
            <Button onClick={nav.close}>Done</Button>
          </div>
        </section>
      )}
    </div>
  )
}

/** Owner only: approve the topic for everyone once you've checked it, or take it back to draft. */
function ReviewBar({ status, busy, error, onSet }: {
  status: 'draft' | 'reviewed'; busy: boolean; error: string | null; onSet: (s: 'draft' | 'reviewed') => void
}) {
  return (
    <div className="mt-3 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-ink-2">
      {status === 'draft' ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1">Only you see this topic until you approve it.</span>
          <Button size="sm" disabled={busy} onClick={() => onSet('reviewed')}>Approve for everyone</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1">Approved: everyone sees this topic.</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSet('draft')}>Back to draft</Button>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  )
}

/** The learner's two switches, remembered with the other settings (Settings → Reading has them too). */
function LabToggles({ lang, needsTr, tiles }: { lang: string; needsTr: boolean; tiles: boolean }) {
  const { settings, update } = useSettings()
  const persian = dirOf(lang) === 'rtl'
  if (!tiles && !persian) return null
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {tiles && <Chip on={settings.grammarTiles} onClick={() => update({ grammarTiles: !settings.grammarTiles })}>Word tiles</Chip>}
      {persian && (
        <Chip on={needsTr || settings.grammarTr} disabled={needsTr} onClick={() => update({ grammarTr: !settings.grammarTr })}>
          Transliteration
        </Chip>
      )}
      {persian && needsTr && <span className="text-[13px] text-ink-3">stays on here: this pattern is heard, not written</span>}
    </div>
  )
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick}
      className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] transition-colors disabled:opacity-70 ${
        on ? 'border-accent bg-accent-soft text-accent' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-2'}`}>
      {on && <Check size={15} aria-hidden />}{children}
    </button>
  )
}

function Steps({ step }: { step: Step }) {
  const all: [Step, string][] = [['discover', 'Discover'], ['rule', 'Rule'], ['practice', 'Practice']]
  const at = step === 'done' ? 3 : all.findIndex(([s]) => s === step)
  return (
    <ol className="mt-4 flex gap-4 text-[13px]">
      {all.map(([s, label], i) => (
        <li key={s} className={i === at ? 'font-medium text-accent' : i < at ? 'text-ink-2' : 'text-ink-3'}>
          {i + 1}. {label}
        </li>
      ))}
    </ol>
  )
}

/** The example with its highlighted parts in the accent colour, at the places the server resolved (`marks`,
 *  one place per `hl` entry). A highlight that cuts through a word gets a zero-width joiner on both sides, so
 *  Persian letters keep their joined shapes across the cut. */
const LETTER = /[\u0600-\u06FF]/
const ZWJ = '\u200d'

function Highlighted({ text, marks }: { text: string; marks: [number, number][] }) {
  const spans: { s: string; mark: boolean }[] = []
  let at = 0
  for (const [a, b] of [...marks].sort((x, y) => x[0] - y[0])) {
    if (a < at || b <= a) continue
    if (a > at) spans.push({ s: text.slice(at, a), mark: false })
    spans.push({ s: text.slice(a, b), mark: true })
    at = b
  }
  if (at < text.length) spans.push({ s: text.slice(at), mark: false })
  const joins = (a: string, b: string) => LETTER.test(a.slice(-1)) && LETTER.test(b[0] ?? '') && a.slice(-1) !== '\u200c'
  const out: ReactNode[] = spans.map((sp, i) => {
    let s = sp.s
    if (i > 0 && joins(spans[i - 1].s, sp.s)) s = ZWJ + s
    if (i < spans.length - 1 && joins(sp.s, spans[i + 1].s)) s = s + ZWJ
    return sp.mark ? <mark key={i} className="rounded-sm bg-accent-soft text-accent">{s}</mark> : <span key={i}>{s}</span>
  })
  return <>{out}</>
}

/** A target-language sentence. With transliteration hints on and as many transliterated words as written
 *  ones, each word gets its transliteration underneath; otherwise the transliteration (if on) is one line. */
function Words({ text, tr, marks = [], lang, hints, size = 'text-[21px]', tone = 'text-ink' }: {
  text: string; tr: string | null | undefined; marks?: [number, number][]; lang: string; hints: boolean
  size?: string; tone?: string
}) {
  const face = faceOf(lang)
  const words = [...text.matchAll(/\S+/g)].map((m) => ({ s: m[0], at: m.index }))
  const trs = tr?.split(/\s+/) ?? []
  if (!hints || !tr || trs.length !== words.length) {
    return (
      <>
        <p dir={dirOf(lang)} lang={lang} className={`${face} ${size} leading-snug ${tone}`}><Highlighted text={text} marks={marks} /></p>
        {hints && tr && <p dir="ltr" className="text-[13px] text-ink-3">{tr}</p>}
      </>
    )
  }
  return (
    <p dir={dirOf(lang)} lang={lang} className="flex flex-wrap gap-x-3 gap-y-1">
      {words.map((w, i) => {
        const end = w.at + w.s.length
        const own = marks.filter(([a, b]) => a < end && b > w.at).map(([a, b]): [number, number] => [Math.max(a, w.at) - w.at, Math.min(b, end) - w.at])
        const hint = /^[→←]$/.test(trs[i]) ? '' : trs[i]
        return (
          <span key={i} className="inline-flex flex-col items-center">
            <span className={`${face} ${size} leading-snug ${tone}`}><Highlighted text={w.s} marks={own} /></span>
            <span dir="ltr" lang={`${lang}-Latn`} className="min-h-[1.25em] text-[12px] leading-tight text-ink-3">{hint}</span>
          </span>
        )
      })}
    </p>
  )
}

function ExampleRow({ ex, lang, needsTr }: { ex: GrammarExample; lang: string; needsTr: boolean }) {
  const hints = useTrHints(lang, needsTr)
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <PlayButton text={ex.text.split('←').pop()!.trim()} lang={lang} size="sm" />
      <div className="min-w-0 flex-1">
        <Words text={ex.text} tr={ex.tr} marks={ex.marks ?? []} lang={lang} hints={hints} />
        <p className="mt-0.5 text-[13px] text-ink-3">{ex.gloss}</p>
      </div>
    </li>
  )
}

/** A choice like «چای داغ (chây-e dâgh)»: the script, with its transliteration (part of the choice) under it. */
function ChoiceLabel({ text, lang }: { text: string; lang: string }) {
  const m = /^(.*\S)\s*\(([^()]*)\)$/.exec(text)
  if (!m || /[\u0600-\u06FF]/.test(m[2]) || !/[\u0600-\u06FF]/.test(m[1])) {
    return <span dir="auto" lang={lang} className={faceOf(lang)}>{text}</span>
  }
  return (
    <span className="flex flex-col items-start">
      <span dir="rtl" lang={lang} className={`${faceOf(lang)} text-[20px]`}>{m[1]}</span>
      <span dir="ltr" lang={`${lang}-Latn`} className="text-[14px] text-ink-3">{m[2]}</span>
    </span>
  )
}

/** Build the answer by tapping words: tapped tiles move up into the answer (tap again to take one back). */
function TileBuilder({ tiles, picked, setPicked, disabled, hints, lang }: {
  tiles: GrammarTile[]; picked: number[]; setPicked: (p: number[]) => void; disabled: boolean; hints: boolean; lang: string
}) {
  const dir = dirOf(lang)
  const tile = (t: GrammarTile, onClick: () => void, key: number | string) => (
    <button key={key} type="button" disabled={disabled} onClick={onClick}
      className="inline-flex min-h-12 flex-col items-center justify-center rounded-xl border border-line-strong bg-surface px-3 py-1 text-ink transition-colors hover:bg-surface-2 disabled:hover:bg-surface">
      <span lang={lang} className={`${faceOf(lang)} text-[19px] leading-snug`}>{t.w}</span>
      {hints && t.tr && <span dir="ltr" className="text-[12px] leading-tight text-ink-3">{t.tr}</span>}
    </button>
  )
  return (
    <div>
      <div className="flex items-start gap-2">
        <div dir={dir} aria-label="Your answer" aria-live="polite"
          className="flex min-h-[3.75rem] min-w-0 flex-1 flex-wrap items-center gap-2 rounded-xl border border-line-strong bg-surface-2 p-2">
          {picked.length === 0 && <span dir="ltr" className="px-1.5 text-[14px] text-ink-3">Tap the words in order</span>}
          {picked.map((ti, k) => tile(tiles[ti], () => setPicked(picked.filter((_, j) => j !== k)), `a${k}`))}
        </div>
        {!disabled && picked.length > 0 && (
          <button type="button" aria-label="Take back the last word" onClick={() => setPicked(picked.slice(0, -1))}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-ink-3 hover:bg-surface-2 hover:text-ink">
            <Delete size={20} aria-hidden className={dir === 'rtl' ? '-scale-x-100' : ''} />
          </button>
        )}
      </div>
      <div dir={dir} className="mt-3 flex flex-wrap gap-2">
        {tiles.map((t, ti) => picked.includes(ti)
          ? <span key={ti} aria-hidden className="inline-flex min-h-12 flex-col items-center justify-center rounded-xl border border-dashed border-line px-3 py-1">
              <span className={`${faceOf(lang)} invisible text-[19px] leading-snug`}>{t.w}</span>
              {hints && t.tr && <span className="invisible text-[12px] leading-tight">{t.tr}</span>}
            </span>
          : tile(t, () => setPicked([...picked, ti]), ti))}
      </div>
    </div>
  )
}

function Practice({ topic, lang, onDone }: { topic: GrammarTopic; lang: string; onDone: (r: boolean[]) => void }) {
  const { settings } = useSettings()
  const hints = useTrHints(lang, topic.needs_tr)
  const [i, setI] = useState(0)
  const [answer, setAnswer] = useState('')
  const [picked, setPicked] = useState<number[]>([])
  const [checked, setChecked] = useState<GrammarCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [results, setResults] = useState<boolean[]>([])
  const task: GrammarTask = topic.tasks[i]
  const tiles = settings.grammarTiles && task.kind !== 'choose' && (task.tiles?.length ?? 0) > 0
  const built = picked.map((ti) => task.tiles[ti].w).join(' ')

  const check = async (value = tiles ? built : answer) => {
    if (!value.trim()) { setErr(tiles ? 'Tap the words first.' : 'Type an answer first.'); return }
    setBusy(true); setErr(null)
    try {
      const r = await courseApi.grammarCheck(topic.course_id, topic.id, i, value)
      setChecked(r)
      setResults((rs) => [...rs, r.correct])
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const next = () => {
    if (i + 1 >= topic.tasks.length) { onDone(results); return }
    setAnswer(''); setPicked([]); setChecked(null); setErr(null)
    setI(i + 1)
  }

  const dir = dirOf(lang)
  const face = faceOf(lang)
  return (
    <section className="mt-6">
      <p className="text-[13px] text-ink-3">Task {i + 1} of {topic.tasks.length}</p>
      <div className="mt-1 text-[17px] font-medium text-ink"><Markdown text={task.prompt} rtlLang={lang} /></div>

      {task.from && (
        <div className="mt-3 rounded-2xl bg-surface px-4 py-3">
          <Words text={task.from.text} tr={task.from.tr} lang={lang} hints={hints} />
          {task.from.gloss && <p className="mt-0.5 text-[13px] text-ink-3">{task.from.gloss}</p>}
        </div>
      )}
      {task.given && task.kind !== 'transform' && (
        <p dir={dir} lang={lang} className={`${face} mt-3 text-[21px] text-ink-2`}>{task.given}</p>
      )}

      {task.kind === 'choose' ? (
        <div className="mt-4 grid gap-2">
          {task.choices.map((c) => {
            const tone = !checked ? 'border-line-strong bg-surface hover:bg-surface-2'
              : c === checked.answer ? 'border-accent bg-accent-soft' : c === answer ? 'border-danger bg-danger-soft' : 'border-line bg-surface opacity-70'
            return (
              <button key={c} type="button" disabled={!!checked || busy} onClick={() => { setAnswer(c); void check(c) }}
                className={`rounded-2xl border px-4 py-3 text-start text-[18px] text-ink ${tone}`}>
                <ChoiceLabel text={c} lang={lang} />
              </button>
            )
          })}
        </div>
      ) : tiles ? (
        <form className="mt-4" onSubmit={(e) => { e.preventDefault(); if (checked) next(); else void check() }}>
          <TileBuilder tiles={task.tiles} picked={picked} setPicked={(p) => { setPicked(p); setErr(null) }}
            disabled={!!checked || busy} hints={hints} lang={lang} />
          {!checked && <Button type="submit" className="mt-3" disabled={busy || picked.length === 0}>Check</Button>}
        </form>
      ) : (
        <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (checked) next(); else void check() }}>
          <input
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            disabled={!!checked}
            dir="auto"
            lang={lang}
            autoComplete="off" autoCapitalize="off" spellCheck={false}
            aria-label="Your answer"
            placeholder={`in ${languageName(lang)}${dirOf(lang) === 'rtl' ? ' script' : ''}`}
            className={`h-12 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-3 ${face} text-[18px] text-ink outline-none focus:border-accent`}
          />
          {!checked && <Button type="submit" disabled={busy}>Check</Button>}
        </form>
      )}
      <ErrorNote error={err} />

      {checked && (
        <div className={`mt-4 rounded-2xl px-4 py-3 ${checked.correct ? 'bg-accent-soft' : 'bg-danger-soft'}`}>
          <p className="flex items-center gap-2 font-medium text-ink">
            {checked.correct ? <Check size={18} className="text-accent" aria-hidden /> : <X size={18} className="text-danger" aria-hidden />}
            {checked.correct ? 'Right' : 'The answer'}
          </p>
          {!checked.correct && (
            <p className="mt-1"><span lang={lang} dir="auto" className={`${face} text-[19px] text-ink`}>{checked.answer}</span>
              {hints && checked.answer_tr && <span className="text-[14px] text-ink-3"> · {checked.answer_tr}</span>}</p>
          )}
          {checked.note && <p className="mt-1 text-[14px] text-ink-2">{checked.note}</p>}
          <Button className="mt-3" onClick={next}>{i + 1 < topic.tasks.length ? 'Next' : 'Finish'} <ArrowRight size={16} aria-hidden /></Button>
        </div>
      )}
    </section>
  )
}
