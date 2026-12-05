import { useState } from 'react'
import { ArrowRight, Check, GitFork, Plus, RotateCcw, Sprout, X } from 'lucide-react'
import { familiesApi, type DrillCheck, type Family, type FamilyDrill, type FamilyReview, type FamilyWord } from '../lib/families-api'
import { errorMessage, useAsync } from '../lib/hooks'
import { Markdown } from '../lib/markdown'
import { newEventId } from '../lib/ids'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { Button, ErrorNote, ExamTag, List, Loading, Row, Screen } from '../components/ui'
import { PlayButton } from '../components/PlayButton'
import { OriginPanel } from '../components/OriginPanel'

// Wortfamilien in the Lab, one root: the picture behind it, its prefix verbs and nouns (Piper audio, an
// original example each, + Card at the "exposed" stage), the root's Origin panel, then drills: pick the
// right prefix verb in a sentence. The server checks, so answers never sit in the page before you commit.

const GROUPS: { pos: FamilyWord['pos']; label: string }[] = [
  { pos: 'verb', label: 'Verbs' },
  { pos: 'noun', label: 'Nouns' },
  { pos: 'adj', label: 'Adjectives and adverbs' },
]

export default function WordFamilyView({ courseId, familyId }: { courseId: string; familyId: string }) {
  const nav = useNav()
  const { data, error, loading, reload } = useAsync(`family|${courseId}|${familyId}`, () => familiesApi.get(courseId, familyId))
  return (
    <Screen title={data ? `Familie ${data.root}` : 'Wortfamilie'} onBack={nav.close} label="Wortfamilie">
      <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6">
        {loading && !data && <Loading />}
        <ErrorNote error={error} onRetry={reload} />
        {data && <FamilyBody fam={data} />}
      </div>
    </Screen>
  )
}

function FamilyBody({ fam }: { fam: Family }) {
  const nav = useNav()
  const me = useMe()
  const [mode, setMode] = useState<'words' | 'practice' | 'done'>('words')
  const [results, setResults] = useState<boolean[]>([])
  const [saveErr, setSaveErr] = useState<string | null>(null)
  const [review, setReview] = useState<FamilyReview>(fam.review)
  const [started, setStarted] = useState(() => Date.now())
  const [origin, setOrigin] = useState(false)

  const finish = async (res: boolean[]) => {
    setResults(res)
    setMode('done')
    try {
      await familiesApi.complete(fam.course_id, fam.id, {
        results: res.map((correct, i) => ({ item_id: fam.drills[i]?.id ?? String(i), correct })),
        seconds: Math.round((Date.now() - started) / 1000),
        event_id: newEventId(),
      })
      nav.bumpData()
    } catch (e) {
      setSaveErr(errorMessage(e))
    }
  }

  return (
    <div>
      <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">
        Lab · Wortfamilien{review === 'pending' ? ' · draft for your review' : ''}
      </p>
      {me?.owner && <ReviewBar fam={fam} review={review} onChange={(r) => { setReview(r); nav.bumpData() }} />}
      <div className="mt-1 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 lang="de" className="font-serif text-3xl font-semibold tracking-tight">{fam.root}</h1>
          <p className="text-[15px] text-ink-3">
            {fam.gloss}{fam.english && <> · compare English <i>{fam.english}</i></>}
          </p>
        </div>
        <PlayButton text={fam.root} lang="de" size="md" label={`Play: ${fam.root}`} />
      </div>

      {mode === 'words' && (
        <>
          {fam.idea && <p className="mt-3 inline-block rounded-full bg-accent-soft px-3 py-1 text-[14px] text-accent">The picture: {fam.idea}</p>}
          {fam.intro && <Markdown text={fam.intro} rtlLang="de" className="mt-3 text-[15px] text-ink-2" />}
          <button type="button" onClick={() => setOrigin(true)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13.5px] text-ink hover:bg-surface-2">
            <Sprout size={15} aria-hidden /> Origin of <span lang="de">{fam.root}</span> and more of the family
          </button>
          {GROUPS.map((g) => {
            const words = fam.words.filter((w) => w.pos === g.pos)
            if (!words.length) return null
            return (
              <section key={g.pos} className="mt-6">
                <h2 className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">{g.label}</h2>
                <ul className="mt-2 divide-y divide-line rounded-2xl bg-surface">
                  {words.map((w) => <WordRow key={w.id} word={w} fam={fam} />)}
                </ul>
              </section>
            )
          })}
          {fam.drills.length > 0 && (
            <Button className="mt-6" onClick={() => { setStarted(Date.now()); setMode('practice') }}>
              Pick the right verb · {fam.drills.length} <ArrowRight size={16} aria-hidden />
            </Button>
          )}
          {fam.done && <p className="mt-2 text-[13px] text-ink-3">Done before{fam.best_score !== null ? ` · best ${Math.round(fam.best_score * 100)}%` : ''}.</p>}
        </>
      )}

      {mode === 'practice' && <Practice fam={fam} onDone={finish} />}

      {mode === 'done' && (
        <section className="mt-8">
          <p className="text-[2rem] font-semibold tabular-nums">{results.filter(Boolean).length} / {results.length}</p>
          <p className="text-[15px] text-ink-2">Add the words you want to keep to your cards: they start at “exposed” and climb from there.</p>
          <ErrorNote error={saveErr} />
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setMode('words')}>Words</Button>
            <Button variant="secondary" onClick={() => { setStarted(Date.now()); setMode('practice') }}><RotateCcw size={16} aria-hidden /> Again</Button>
            <Button onClick={nav.close}>Done</Button>
          </div>
        </section>
      )}

      {origin && <OriginPanel start={{ word: fam.root, pos: 'verb' }} lang="de" support="en" onClose={() => setOrigin(false)} />}
    </div>
  )
}

function ReviewBar({ fam, review, onChange }: { fam: Family; review: FamilyReview; onChange: (r: FamilyReview) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const go = async (next: FamilyReview) => {
    setBusy(true); setErr(null)
    try { await familiesApi.setReview(fam.course_id, fam.id, next); onChange(next) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <div className="mt-3 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[14px] text-ink-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">{review === 'pending' ? 'Only you see this family until you approve it.' : 'Approved: everyone sees this family.'}</span>
        {review === 'pending'
          ? <Button size="sm" disabled={busy} onClick={() => go('approved')}>Approve for everyone</Button>
          : <Button size="sm" variant="ghost" disabled={busy} onClick={() => go('pending')}>Back to draft</Button>}
      </div>
      <ErrorNote error={err} />
    </div>
  )
}

function WordRow({ word, fam }: { word: FamilyWord; fam: Family }) {
  const [inCards, setInCards] = useState(word.in_cards)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const add = async () => {
    setBusy(true); setErr(null)
    try { await familiesApi.addCard(fam.course_id, fam.id, word.id); setInCards(true) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <li className="px-4 py-4">
      <div className="flex items-start gap-3">
        <PlayButton text={word.text.replace('der/die ', 'der ')} lang="de" size="sm" label={`Play: ${word.text}`} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span lang="de" className="font-serif text-[20px] leading-snug text-ink">{word.text}</span>
            {word.sep !== null && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[12px] text-ink-3">{word.sep ? 'separable' : 'inseparable'}</span>
            )}
            {word.exam && <ExamTag />}
          </p>
          <p className="text-[14px] text-ink-2">{word.gloss}</p>
          {word.note && <p lang="de" className="mt-0.5 text-[13px] text-ink-3">{word.note}</p>}
        </div>
        <Button size="sm" variant={inCards ? 'ghost' : 'secondary'} disabled={busy || inCards} onClick={add}
          aria-label={inCards ? 'In your cards' : `Add “${word.text}” to cards`}>
          {inCards ? <><Check size={15} aria-hidden /> Card</> : <><Plus size={15} aria-hidden /> Card</>}
        </Button>
      </div>
      <div className="ms-11 mt-2 flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2">
        <PlayButton text={word.example.text} lang="de" size="sm" tone="plain" label="Play the example" />
        <div className="min-w-0">
          <p lang="de" className="font-serif text-[17px] leading-snug text-ink">{word.example.text}</p>
          <p className="text-[13px] text-ink-3">{word.example.gloss}</p>
        </div>
      </div>
      <ErrorNote error={err} />
    </li>
  )
}

function Practice({ fam, onDone }: { fam: Family; onDone: (r: boolean[]) => void }) {
  const [i, setI] = useState(0)
  const [results, setResults] = useState<boolean[]>([])
  const d = fam.drills[i]
  const next = (correct: boolean) => {
    const res = [...results, correct]
    if (i + 1 >= fam.drills.length) { onDone(res); return }
    setResults(res)
    setI(i + 1)
  }
  return (
    <section className="mt-6">
      <p className="text-[13px] text-ink-3">{i + 1} of {fam.drills.length} · Pick the right verb</p>
      <DrillCard key={d.id} fam={fam} drill={d} last={i + 1 >= fam.drills.length} onNext={next} />
    </section>
  )
}

function DrillCard({ fam, drill, last, onNext }: { fam: Family; drill: FamilyDrill; last: boolean; onNext: (correct: boolean) => void }) {
  const [picked, setPicked] = useState('')
  const [checked, setChecked] = useState<DrillCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const check = async (c: string) => {
    setPicked(c); setBusy(true); setErr(null)
    try { setChecked(await familiesApi.check(fam.course_id, fam.id, drill.id, c)) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  const [before, after] = drill.sentence.split('___')
  const filled = checked ? checked.answer : ''
  return (
    <div>
      <p lang="de" className="mt-2 rounded-2xl bg-surface px-4 py-3 font-serif text-[19px] leading-relaxed text-ink">
        {before}
        <span className={`inline-block min-w-16 text-center ${!checked ? 'border-b-2 border-accent text-accent' : checked.correct ? 'rounded bg-accent-soft px-1 text-accent' : 'rounded bg-danger-soft px-1'}`}>{filled || ' '}</span>
        {after}
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {drill.choices.map((c) => {
          const tone = !checked ? 'border-line-strong bg-surface hover:bg-surface-2'
            : c === checked.answer ? 'border-accent bg-accent-soft' : c === picked ? 'border-danger bg-danger-soft' : 'border-line bg-surface opacity-70'
          return (
            <button key={c} type="button" disabled={!!checked || busy} onClick={() => void check(c)}
              className={`rounded-2xl border px-4 py-3 text-start text-[17px] text-ink ${tone}`}>
              <span lang="de" className="font-serif">{c}</span>
            </button>
          )
        })}
      </div>
      <ErrorNote error={err} />
      {checked && (
        <div className={`mt-4 rounded-2xl px-4 py-3 ${checked.correct ? 'bg-accent-soft' : 'bg-danger-soft'}`}>
          <p className="flex items-center gap-2 font-medium text-ink">
            {checked.correct ? <Check size={18} className="text-accent" aria-hidden /> : <X size={18} className="text-danger" aria-hidden />}
            {checked.correct ? 'Right' : <>The answer: <span lang="de" className="font-serif">{checked.answer}</span></>}
          </p>
          <div className="mt-1 flex items-start gap-2">
            <PlayButton text={drill.sentence.replace('___', checked.answer)} lang="de" size="sm" tone="plain" label="Play the sentence" />
            <p className="text-[14px] text-ink-2">{checked.gloss}</p>
          </div>
          {checked.why && <Markdown text={checked.why} rtlLang="de" className="mt-1 text-[14px] text-ink-2" />}
          <Button className="mt-3" onClick={() => onNext(checked.correct)}>{last ? 'Finish' : 'Next'} <ArrowRight size={16} aria-hidden /></Button>
        </div>
      )}
    </div>
  )
}

/** The Lab's word families as a list (Path and Library → Grammar). Renders nothing without families. */
export function WordFamiliesSection({ courseId }: { courseId: string }) {
  const nav = useNav()
  const fams = useAsync(`families|${courseId}|${nav.dataVersion}`, () => familiesApi.list(courseId).catch(() => []))
  if (!fams.data?.length) return null
  return (
    <section aria-labelledby="lab-wortfamilien">
      <h2 id="lab-wortfamilien" className="pt-3 text-xl font-semibold">Wortfamilien</h2>
      <p className="mt-1 mb-2 text-sm text-ink-2">Twelve big verbs and what their prefixes make of them: the picture behind each root, its family with examples to hear, then sentences to pick the right verb in.</p>
      <List>
        {fams.data.map((f) => (
          <Row
            key={f.id}
            icon={f.done ? <Check size={18} /> : <GitFork size={18} />}
            title={<span className="inline-flex flex-wrap items-center gap-2"><span lang="de">{f.root}</span><span className="text-ink-3">· {f.gloss}</span></span>}
            detail={`${f.review === 'pending' ? 'Draft for your review · ' : ''}${f.word_count} words · ${f.exam_count} exam words · ${f.drill_count} drills${f.best_score !== null ? ` · best ${Math.round(f.best_score * 100)}%` : ''}`}
            onClick={() => nav.open({ kind: 'family', courseId, familyId: f.id })}
          />
        ))}
      </List>
    </section>
  )
}
