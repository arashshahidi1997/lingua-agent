import { useState } from 'react'
import { ArrowRight, Check, MessagesSquare, PenLine, Plus, Quote, RotateCcw, X } from 'lucide-react'
import { GAP, phrasesApi, REGISTER_LABEL, type Phrase, type PhraseCheck, type PhraseExercise, type PhraseReview, type PhraseSet } from '../lib/phrases-api'
import { errorMessage, useAsync } from '../lib/hooks'
import { Markdown } from '../lib/markdown'
import { newEventId } from '../lib/ids'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { Button, ErrorNote, ExamTag, List, Loading, Row, Screen } from '../components/ui'
import { PlayButton } from '../components/PlayButton'

// Redemittel in the Lab, one set: the phrases with an example each (Piper audio, add to cards), the Schreiben
// and Sprechen tasks that use them, then context exercises (gap in a dialogue, pick the register, put a reply
// in order). The server checks every answer, so answers never sit in the page before you commit.

const kindLabel: Record<PhraseExercise['kind'], string> = {
  gap: 'Fill the gap',
  register: 'Pick what fits',
  order: 'Put the reply in order',
}

export default function PhraseSetView({ courseId, setId }: { courseId: string; setId: string }) {
  const nav = useNav()
  const { data, error, loading, reload } = useAsync(`phrases|${courseId}|${setId}`, () => phrasesApi.set(courseId, setId))
  return (
    <Screen title={data?.title_target ?? 'Redemittel'} onBack={nav.close} label="Redemittel">
      <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6">
        {loading && !data && <Loading />}
        <ErrorNote error={error} onRetry={reload} />
        {data && <SetBody set={data} />}
      </div>
    </Screen>
  )
}

function SetBody({ set }: { set: PhraseSet }) {
  const nav = useNav()
  const me = useMe()
  const [mode, setMode] = useState<'phrases' | 'practice' | 'done'>('phrases')
  const [results, setResults] = useState<boolean[]>([])
  const [saveErr, setSaveErr] = useState<string | null>(null)
  const [review, setReview] = useState<PhraseReview>(set.review)
  const [started, setStarted] = useState(() => Date.now())

  const finish = async (res: boolean[]) => {
    setResults(res)
    setMode('done')
    try {
      await phrasesApi.complete(set.course_id, set.id, {
        results: res.map((correct, i) => ({ item_id: set.exercises[i]?.id ?? String(i), correct })),
        seconds: Math.round((Date.now() - started) / 1000),
        event_id: newEventId(),
      })
      nav.bumpData()
    } catch (e) {
      setSaveErr(errorMessage(e))
    }
  }

  const openLink = (kind: 'writing' | 'talk', id: string) =>
    kind === 'writing' ? nav.open({ kind: 'writing', courseId: set.course_id, taskId: id }) : nav.open({ kind: 'talk', scenarioId: id })

  return (
    <div>
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">
        Lab · Redemittel{review === 'pending' ? ' · draft for your review' : ''} {set.exam && <ExamTag />}
      </p>
      {me?.owner && <ReviewBar set={set} review={review} onChange={(r) => { setReview(r); nav.bumpData() }} />}
      <h1 lang="de" className="mt-1 font-serif text-2xl font-semibold tracking-tight">{set.title_target}</h1>
      <p className="text-[15px] text-ink-3">{set.title}</p>

      {mode === 'phrases' && (
        <>
          {set.intro && <Markdown text={set.intro} rtlLang="de" className="mt-4 text-[15px] text-ink-2" />}
          {set.used_in.length > 0 && (
            <div className="mt-4">
              <p className="text-[13px] text-ink-3">Used in</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {set.used_in.map((l) => (
                  <button key={`${l.kind}-${l.id}`} type="button" onClick={() => openLink(l.kind, l.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13px] text-ink hover:bg-surface-2">
                    {l.kind === 'writing' ? <PenLine size={14} aria-hidden /> : <MessagesSquare size={14} aria-hidden />}
                    {!/^(Schreiben|Sprechen)\b/.test(l.title) && <span className="text-ink-3">{l.kind === 'writing' ? 'Schreiben' : 'Sprechen'} ·</span>}
                    <span lang="de">{l.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <ul className="mt-5 divide-y divide-line rounded-2xl bg-surface">
            {set.phrases.map((p) => <PhraseRow key={p.id} phrase={p} set={set} />)}
          </ul>
          {set.exercises.length > 0 && (
            <Button className="mt-6" onClick={() => { setStarted(Date.now()); setMode('practice') }}>
              Practise in context · {set.exercises.length} <ArrowRight size={16} aria-hidden />
            </Button>
          )}
          {set.done && <p className="mt-2 text-[13px] text-ink-3">Done before{set.best_score !== null ? ` · best ${Math.round(set.best_score * 100)}%` : ''}.</p>}
        </>
      )}

      {mode === 'practice' && <Practice set={set} onDone={finish} />}

      {mode === 'done' && (
        <section className="mt-8">
          <p className="text-[2rem] font-semibold tabular-nums">{results.filter(Boolean).length} / {results.length}</p>
          <p className="text-[15px] text-ink-2">The phrases stay in the Lab; add the ones you want to keep to your cards.</p>
          <ErrorNote error={saveErr} />
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setMode('phrases')}>Phrases</Button>
            <Button variant="secondary" onClick={() => { setStarted(Date.now()); setMode('practice') }}><RotateCcw size={16} aria-hidden /> Again</Button>
            <Button onClick={nav.close}>Done</Button>
          </div>
        </section>
      )}
    </div>
  )
}

function ReviewBar({ set, review, onChange }: { set: PhraseSet; review: PhraseReview; onChange: (r: PhraseReview) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const go = async (next: PhraseReview) => {
    setBusy(true); setErr(null)
    try { await phrasesApi.setReview(set.course_id, set.id, next); onChange(next) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <div className="mt-3 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-ink-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">{review === 'pending' ? 'Only you see this set until you approve it.' : 'Approved: everyone sees this set.'}</span>
        {review === 'pending'
          ? <Button size="sm" disabled={busy} onClick={() => go('approved')}>Approve for everyone</Button>
          : <Button size="sm" variant="ghost" disabled={busy} onClick={() => go('pending')}>Back to draft</Button>}
      </div>
      <ErrorNote error={err} />
    </div>
  )
}

function PhraseRow({ phrase, set }: { phrase: Phrase; set: PhraseSet }) {
  const [inCards, setInCards] = useState(phrase.in_cards)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const add = async () => {
    setBusy(true); setErr(null)
    try { await phrasesApi.addCard(set.course_id, set.id, phrase.id); setInCards(true) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  const reg = REGISTER_LABEL[phrase.level]
  return (
    <li className="px-4 py-4">
      <div className="flex items-start gap-3">
        <PlayButton text={phrase.say} lang="de" size="sm" label={`Play: ${phrase.say}`} />
        <div className="min-w-0 flex-1">
          <p lang="de" className="font-serif text-[20px] leading-snug text-ink">{phrase.text}</p>
          <p className="text-[14px] text-ink-2">
            {phrase.gloss}
            {reg && <span className="ms-2 rounded-full bg-surface-2 px-2 py-0.5 text-[12px] text-ink-3">{reg}</span>}
          </p>
          {phrase.note && <Markdown text={phrase.note} rtlLang="de" className="mt-1 text-[13px] text-ink-3" />}
        </div>
        <Button size="sm" variant={inCards ? 'ghost' : 'secondary'} disabled={busy || inCards} onClick={add}
          aria-label={inCards ? 'In your cards' : `Add “${phrase.text}” to cards`}>
          {inCards ? <><Check size={15} aria-hidden /> Card</> : <><Plus size={15} aria-hidden /> Card</>}
        </Button>
      </div>
      <div className="ms-11 mt-2 flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2">
        <PlayButton text={phrase.example.text} lang="de" size="sm" tone="plain" label="Play the example" />
        <div className="min-w-0">
          <p lang="de" className="font-serif text-[17px] leading-snug text-ink">{phrase.example.text}</p>
          <p className="text-[13px] text-ink-3">{phrase.example.gloss}</p>
        </div>
      </div>
      <ErrorNote error={err} />
    </li>
  )
}

function Practice({ set, onDone }: { set: PhraseSet; onDone: (r: boolean[]) => void }) {
  const [i, setI] = useState(0)
  const [results, setResults] = useState<boolean[]>([])
  const ex = set.exercises[i]
  const next = (correct: boolean) => {
    const res = [...results, correct]
    if (i + 1 >= set.exercises.length) { onDone(res); return }
    setResults(res)
    setI(i + 1)
  }
  return (
    <section className="mt-6">
      <p className="text-[13px] text-ink-3">{i + 1} of {set.exercises.length} · {kindLabel[ex.kind]}</p>
      <ExerciseCard key={ex.id} set={set} ex={ex} last={i + 1 >= set.exercises.length} onNext={next} />
    </section>
  )
}

function ExerciseCard({ set, ex, last, onNext }: { set: PhraseSet; ex: PhraseExercise; last: boolean; onNext: (correct: boolean) => void }) {
  const [answer, setAnswer] = useState('')
  const [picked, setPicked] = useState<number[]>([])   // order: indexes into ex.parts, in the learner's order
  const [checked, setChecked] = useState<PhraseCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const check = async (value: string) => {
    if (!value.trim()) { setErr('Type an answer first.'); return }
    setBusy(true); setErr(null)
    try { setChecked(await phrasesApi.check(set.course_id, set.id, ex.id, value)) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  const built = picked.map((k) => ex.parts[k]).join(' ')
  const filled = ex.kind === 'gap' ? (checked ? (checked.correct ? answer : checked.answer) : answer) : ''

  return (
    <div>
      <p className="mt-1 text-[16px] text-ink-2">{ex.situation}</p>
      {ex.prompt && <p className="mt-2 text-[16px] font-medium text-ink">{ex.prompt}</p>}

      {ex.lines.length > 0 && (
        <div className="mt-3 space-y-2 rounded-2xl bg-surface px-4 py-3">
          {ex.lines.map((l, k) => (
            <p key={k} className="text-[18px] leading-relaxed">
              {l.who && <span className="me-2 text-[13px] font-medium text-ink-3">{l.who}</span>}
              <span lang="de" className="font-serif text-ink"><GapLine text={l.text} filled={filled} state={checked ? (checked.correct ? 'right' : 'wrong') : 'open'} /></span>
            </p>
          ))}
        </div>
      )}

      {(ex.kind === 'register' || (ex.kind === 'gap' && !ex.typed)) && (
        <div className="mt-4 grid gap-2">
          {ex.choices.map((c) => {
            const tone = !checked ? 'border-line-strong bg-surface hover:bg-surface-2'
              : c === checked.answer ? 'border-accent bg-accent-soft' : c === answer ? 'border-danger bg-danger-soft' : 'border-line bg-surface opacity-70'
            return (
              <button key={c} type="button" disabled={!!checked || busy} onClick={() => { setAnswer(c); void check(c) }}
                className={`rounded-2xl border px-4 py-3 text-start text-[17px] text-ink ${tone}`}>
                <span lang="de" className="font-serif">{c}</span>
              </button>
            )
          })}
        </div>
      )}

      {ex.typed && (
        <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!checked) void check(answer) }}>
          <input value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={!!checked} lang="de"
            autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="The missing words" placeholder="in German"
            className="h-12 min-w-0 flex-1 rounded-xl border border-line-strong bg-surface px-3 font-serif text-[18px] text-ink outline-none focus:border-accent" />
          {!checked && <Button type="submit" disabled={busy}>Check</Button>}
        </form>
      )}

      {ex.kind === 'order' && (
        <div className="mt-4">
          <div className="min-h-14 rounded-2xl border border-dashed border-line-strong bg-surface px-3 py-2" aria-label="Your reply">
            <div className="flex flex-wrap gap-2">
              {picked.length === 0 && <span className="py-1.5 text-[14px] text-ink-3">Tap the pieces in order</span>}
              {picked.map((k, at) => (
                <button key={k} type="button" disabled={!!checked} onClick={() => setPicked(picked.filter((_, j) => j !== at))}
                  className="rounded-xl bg-accent-soft px-3 py-1.5 font-serif text-[17px] text-ink" lang="de">{ex.parts[k]}</button>
              ))}
            </div>
          </div>
          {!checked && (
            <div className="mt-3 flex flex-wrap gap-2">
              {ex.parts.map((p, k) => picked.includes(k) ? null : (
                <button key={k} type="button" onClick={() => setPicked([...picked, k])}
                  className="rounded-xl border border-line-strong bg-surface px-3 py-1.5 font-serif text-[17px] text-ink hover:bg-surface-2" lang="de">{p}</button>
              ))}
            </div>
          )}
          {!checked && (
            <Button className="mt-3" disabled={busy || picked.length < ex.parts.length} onClick={() => { setAnswer(built); void check(built) }}>Check</Button>
          )}
        </div>
      )}

      <ErrorNote error={err} />

      {checked && (
        <div className={`mt-4 rounded-2xl px-4 py-3 ${checked.correct ? 'bg-accent-soft' : 'bg-danger-soft'}`}>
          <p className="flex items-center gap-2 font-medium text-ink">
            {checked.correct ? <Check size={18} className="text-accent" aria-hidden /> : <X size={18} className="text-danger" aria-hidden />}
            {checked.correct ? 'Right' : 'The answer'}
          </p>
          {!checked.correct && <p lang="de" className="mt-1 font-serif text-[18px] text-ink">{checked.answer}</p>}
          {checked.note && <p className="mt-1 text-[14px] text-ink-2">{checked.note}</p>}
          {checked.why && <Markdown text={checked.why} rtlLang="de" className="mt-1 text-[14px] text-ink-2" />}
          <Button className="mt-3" onClick={() => onNext(checked.correct)}>{last ? 'Finish' : 'Next'} <ArrowRight size={16} aria-hidden /></Button>
        </div>
      )}
    </div>
  )
}

/** A dialogue line with its ___ shown as a slot: empty, your answer, or (after a miss) the right one. */
function GapLine({ text, filled, state }: { text: string; filled: string; state: 'open' | 'right' | 'wrong' }) {
  const at = text.indexOf(GAP)
  if (at < 0) return <>{text}</>
  const tone = state === 'open' ? 'border-b-2 border-accent text-accent' : state === 'right' ? 'rounded bg-accent-soft px-1 text-accent' : 'rounded bg-danger-soft px-1 text-ink'
  return (
    <>
      {text.slice(0, at)}
      <span className={`inline-block min-w-16 text-center ${tone}`}>{filled || ' '}</span>
      {text.slice(at + GAP.length)}
    </>
  )
}

/** The Lab's Redemittel sets as a list (Library → Grammar and the exam Path). Renders nothing without phrases. */
export function PhraseSetsSection({ courseId, heading = 'h2' }: { courseId: string; heading?: 'h2' | 'h3' }) {
  const nav = useNav()
  const sets = useAsync(`phrase-sets|${courseId}|${nav.dataVersion}`, () => phrasesApi.sets(courseId).catch(() => []))
  if (!sets.data?.length) return null
  const H = heading
  return (
    <section aria-labelledby="lab-redemittel">
      <H id="lab-redemittel" className="pt-3 text-xl font-semibold">Redemittel</H>
      <p className="mt-1 mb-2 text-sm text-ink-2">Common phrases by what they do, each with an example to hear, then short situations to use them in.</p>
      <List>
        {sets.data.map((s) => (
          <Row
            key={s.id}
            icon={s.done ? <Check size={18} /> : <Quote size={18} />}
            title={<span className="inline-flex flex-wrap items-center gap-2"><span lang="de">{s.title_target}</span>{s.exam && <ExamTag />}</span>}
            detail={`${s.review === 'pending' ? 'Draft for your review · ' : ''}${s.title} · ${s.phrase_count} phrases · ${s.exercise_count} exercises${s.best_score !== null ? ` · best ${Math.round(s.best_score * 100)}%` : ''}`}
            onClick={() => nav.open({ kind: 'phrases', courseId, setId: s.id })}
          />
        ))}
      </List>
    </section>
  )
}
