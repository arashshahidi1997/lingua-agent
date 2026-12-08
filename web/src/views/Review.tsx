import { useEffect, useRef, useState } from 'react'
import { api, type Card, type ReviewResponse, type Stage } from '../lib/api'
import { errorMessage, useAsync } from '../lib/hooks'
import { STAGES, STAGE_INFO, clozeVerdict, stagesApi, type Verdict } from '../lib/stages-api'
import { newEventId } from '../lib/ids'
import { keptRead } from '../lib/net'
import { offlineDuePath } from '../lib/download'
import { isNetworkError, onSynced, pendingCount, pendingReviewIds, sendOrQueue } from '../lib/offline'
import { dirOf } from '../lib/rtl'
import { useNav } from '../state/nav'
import { loadJson, saveJson, useSettings } from '../state/settings'
import { Button, Empty, ErrorNote, Loading, ProgressLine, Screen, Segmented } from '../components/ui'
import { Target } from '../components/Text'
import { PlayButton } from '../components/PlayButton'

const RATINGS = [
  { q: 1, label: 'Again', key: '1' },
  { q: 3, label: 'Hard', key: '2' },
  { q: 4, label: 'Good', key: '3' },
  { q: 5, label: 'Easy', key: '4' },
]

const BATCH = 50
const cacheKey = (target: string, stage?: Stage) => `lingua.dueCards.${target}${stage ? `.${stage}` : ''}`

/**
 * Due cards from the server, remembered for offline review. Offline (or when the server can't be reached)
 * the remembered cards are used, minus those with a review still waiting to sync.
 */
async function loadDue(target: string, stage?: Stage): Promise<{ cards: Card[]; offline: boolean }> {
  try {
    const cards = await api.cardsDue(target, BATCH, stage)
    saveJson(cacheKey(target, stage), cards)
    const pending = pendingReviewIds()
    return { cards: cards.filter((c) => !pending.has(c.id)), offline: false }
  } catch (e) {
    if (!isNetworkError(e)) throw e
    const cached = loadJson<Card[]>(cacheKey(target, stage), [])
    // The downloaded reserve (Settings → Offline) goes on where the last session's batch ends.
    const reserve = ((await keptRead<Card[]>(offlineDuePath(target))) ?? []).filter((c) => !stage || c.stage === stage)
    const seen = new Set<string>()
    const pending = pendingReviewIds()
    const now = Date.now()
    return {
      cards: [...(Array.isArray(cached) ? cached : []), ...reserve]
        .filter((c) => !seen.has(c.id) && !!seen.add(c.id))
        .filter((c) => !pending.has(c.id) && Date.parse(c.due_at) <= now + 60_000),
      offline: true,
    }
  }
}

type Pick = 'all' | Stage

/**
 * Review, all due cards or one stage at a time. The stage row shows how many cards are due at each stage
 * (exposed → passive → semi-active → active); picking one starts a session with only those.
 */
export default function Review({ stage: initialStage }: { stage?: Stage }) {
  const nav = useNav()
  const { pair } = useSettings()
  const [pick, setPick] = useState<Pick>(initialStage ?? 'all')
  const [version, setVersion] = useState(0)
  const counts = useAsync(`stages|${pair.target}|${version}`, () => stagesApi.counts(pair.target))
  const c = counts.data
  const label = (p: Pick) => {
    if (p === 'all') return c ? `All · ${STAGES.reduce((n, st) => n + c.due[st], 0)}` : 'All'
    return c ? `${STAGE_INFO[p].label} · ${c.due[p]}` : STAGE_INFO[p].label
  }
  return (
    <Screen title="Review" onBack={nav.close} backIcon="close">
      <div className="mx-auto w-full max-w-xl px-4 pt-4">
        <Segmented<Pick>
          label="Stage"
          value={pick}
          onChange={setPick}
          options={(['all', ...STAGES] as Pick[]).map((p) => ({ value: p, label: label(p) }))}
        />
        <p className="mt-2 text-[13px] text-ink-3">
          {pick === 'all'
            ? 'Due cards from every stage. Good or Easy moves a card up a step; Again on something it knew moves it down.'
            : `${STAGE_INFO[pick].detail}.${c ? ` ${c.total[pick]} card${c.total[pick] === 1 ? '' : 's'} at this stage, ${c.due[pick]} due.` : ''}`}
        </p>
      </div>
      <ReviewSession key={pick} stage={pick === 'all' ? undefined : pick} onStageChange={() => setVersion((v) => v + 1)} />
    </Screen>
  )
}

/** Due flashcards: front, tap to reveal, then rate. Again and Hard come back at the end of the session. */
function ReviewSession({ stage, onStageChange }: { stage?: Stage; onStageChange: () => void }) {
  const nav = useNav()
  const { pair } = useSettings()
  const initial = useAsync(`due|${pair.target}|${stage ?? ''}`, () => loadDue(pair.target, stage))
  const [added, setAdded] = useState<Card[]>([])   // Again / Hard again, and later batches
  const [pos, setPos] = useState(0)
  const [moreError, setMoreError] = useState<string | null>(null)
  const [fetching, setFetching] = useState(false)
  const [wentOffline, setWentOffline] = useState(false)
  const [queued, setQueued] = useState(false)
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rateError, setRateError] = useState<string | null>(null)
  const [exhausted, setExhausted] = useState(false)
  const [reviewedCount, setReviewedCount] = useState(0)
  const [typed, setTyped] = useState('')
  const [moved, setMoved] = useState<{ word: string; from: Stage; to: Stage } | null>(null)
  const shownAt = useRef(0)
  const settled = useRef(new Set<string>())   // rated Good/Easy this session: not shown again
  const reviewed = useRef(0)

  // Once the queued reviews reach the server, the "saved offline" note has done its job.
  useEffect(() => onSynced(() => {
    if (pendingCount() === 0) { setQueued(false); setWentOffline(false) }
  }), [])

  const queue = initial.data ? [...initial.data.cards, ...added] : null
  const offline = wentOffline || !!initial.data?.offline
  const loadError = initial.error ?? moreError

  const fetchMore = async () => {
    setFetching(true); setMoreError(null)
    try {
      const { cards, offline: off } = await loadDue(pair.target, stage)
      if (off) setWentOffline(true)
      const fresh = off ? [] : cards.filter((c) => !settled.current.has(c.id))
      setAdded((a) => [...a, ...fresh])
      setExhausted(fresh.length === 0)
    } catch (e) {
      setMoreError(errorMessage(e))
    } finally {
      setFetching(false)
    }
  }

  // Leaving midway still updates Today's count.
  const bumpRef = useRef(nav.bumpData)
  useEffect(() => { bumpRef.current = nav.bumpData })
  useEffect(() => () => { if (reviewed.current > 0) bumpRef.current() }, [])

  const card: Card | undefined = queue?.[pos]
  const total = queue?.length ?? 0
  const atEnd = queue !== null && pos >= queue.length

  const rate = async (q: number) => {
    if (!card || busy) return
    setBusy(true); setRateError(null)
    const seconds = shownAt.current ? Math.min(120, Math.round((Date.now() - shownAt.current) / 1000)) : 0
    try {
      const sent = await sendOrQueue<ReviewResponse>({
        type: 'review', cardId: card.id, rating: q, eventId: newEventId(), seconds, drill: card.drill,
      })
      if (sent.queued) { setQueued(true); setWentOffline(true) }
      const res = sent.queued ? null : sent.data
      if (res?.stage_before && res.stage_after && res.stage_before !== res.stage_after) {
        setMoved({ word: card.target ?? card.front, from: res.stage_before, to: res.stage_after })
        onStageChange()
      } else setMoved(null)
      setTyped('')
      reviewed.current++
      setReviewedCount((n) => n + 1)
      if (q >= 4) settled.current.add(card.id)
      // Again / Hard: once more at the end of this session.
      else setAdded((a) => [...a, card])
      const nextLen = total + (q >= 4 ? 0 : 1)
      setPos(pos + 1)
      setShown(false)
      shownAt.current = Date.now()
      // Out of cards: ask the server for more (more than one batch was due, or new ones are due by now).
      // Offline, the cards saved on this device are all there is.
      if (pos + 1 >= nextLen && !sent.queued && !offline) void fetchMore()
    } catch (e) {
      setRateError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card) return
      if (e.target instanceof HTMLInputElement && !shown) return  // typing the cloze answer
      if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setShown(true); return }
      if (shown) {
        const r = RATINGS.find((x) => x.key === e.key)
        if (r) void rate(r.q)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // What to ask: recognise (target first), recall (meaning first) or cloze (a fresh sentence with a gap).
  // Cards from an older server have no drill: their direction decides, as before.
  const drill = card?.drill ?? (card?.direction === 'recognition' ? 'recognise' : 'recall')
  const recog = drill === 'recognise'
  const cloze = drill === 'cloze' ? card?.cloze ?? null : null
  const verdict = cloze && shown ? clozeVerdict(typed, cloze.answer) : null
  const frontLang = card?.source_language ?? pair.source
  const backLang = card?.target_language ?? pair.target
  // Course and Talk cards carry the target side on its own (no transliteration mixed in): speak that.
  const targetSide = card ? (card.text ?? (card.target_language === pair.target ? card.back : card.front)) : ''
  const big = (lang: string) => (dirOf(lang) === 'rtl' ? 'text-[2rem]' : 'text-2xl')
  const finished = atEnd && !fetching && (offline || exhausted || total === 0)

  return (
    <>
      <div className="mx-auto flex w-full max-w-xl flex-col px-4 pb-8 pt-4">
        {total > 0 && (
          <div className="mb-6 flex items-center gap-3">
            <ProgressLine value={Math.min(pos, total) / total} label="Reviewed" />
            <span className="shrink-0 text-[13px] tabular-nums text-ink-3">{Math.min(pos, total)}/{total}</span>
          </div>
        )}
        {(queue === null || (atEnd && !finished)) && !loadError && <Loading />}
        <ErrorNote error={loadError} onRetry={() => (initial.error ? initial.reload() : void fetchMore())} />
        {(offline || queued) && card && (
          <p className="mb-4 text-center text-[13px] text-ink-3" role="status">
            {queued ? 'Saved offline — will sync.' : 'Offline: reviewing the cards saved on this device.'}
          </p>
        )}
        {moved && (
          <p className="mb-4 text-center text-[13px] text-ink-2" role="status">
            <span lang={pair.target}>{moved.word}</span>: {STAGE_INFO[moved.from].label} → <b className="font-medium">{STAGE_INFO[moved.to].label}</b>
          </p>
        )}
        {finished && !loadError && (
          <div className="pt-8">
            <Empty title={reviewedCount ? 'All caught up' : stage ? `Nothing ${STAGE_INFO[stage].label.toLowerCase()} is due` : 'Nothing to review right now'}>
              {reviewedCount
                ? `You reviewed ${reviewedCount} card${reviewedCount === 1 ? '' : 's'}.${queued ? ' Saved offline — will sync.' : ''}`
                : offline ? 'You’re offline, and no due cards are saved on this device.' : 'New cards appear here as you finish lessons or look up words while reading.'}
            </Empty>
            <div className="mt-6 flex justify-center"><Button onClick={nav.close}>Done</Button></div>
          </div>
        )}

        {card && cloze && (
          <ClozeCard
            card={card} cloze={cloze} typed={typed} setTyped={setTyped} shown={shown} verdict={verdict}
            onCheck={() => { shownAt.current ||= Date.now(); setShown(true) }}
          />
        )}
        {card && !cloze && (
          <>
            <button
              type="button"
              onClick={() => { shownAt.current ||= Date.now(); setShown(true) }}
              aria-label={shown ? 'Card' : 'Show answer'}
              className="relative flex min-h-[18rem] flex-1 flex-col items-center justify-center rounded-3xl border border-line bg-surface px-6 py-10 text-center"
            >
              <StageBadge card={card} drill={drill} />
              {recog ? (
                <span lang={card.target_language} dir={dirOf(card.target_language)} className={`${big(card.target_language)} text-ink`}>
                  {card.target ?? card.front}
                </span>
              ) : (
                <span lang={frontLang} dir={dirOf(frontLang)} className={`${big(frontLang)} text-ink`}>
                  {card.meaning ?? card.front}
                </span>
              )}
              {card.example && (recog || shown) && (
                <span lang={card.target_language} dir={dirOf(card.target_language)} className="mt-3 max-w-md text-[15px] leading-snug text-ink-2">
                  {card.example}
                </span>
              )}
              {shown ? (
                <>
                  <span className="my-6 h-px w-16 bg-line" aria-hidden />
                  {recog ? (
                    <span lang={card.source_language} dir={dirOf(card.source_language)} className={`${big(card.source_language)} text-ink`}>
                      {card.meaning ?? card.back}
                    </span>
                  ) : card.text ? (
                    <Target text={card.text} tr={card.tr} lang={backLang} stack className={`${big(backLang)} text-ink`}
                      trClassName="mt-1 text-base text-ink-3" />
                  ) : (
                    <span lang={backLang} dir={dirOf(backLang)} className={`${big(backLang)} text-ink`}>{card.target ?? card.back}</span>
                  )}
                </>
              ) : (
                <span className="mt-8 text-[13px] text-ink-3">Tap to reveal</span>
              )}
            </button>
          </>
        )}
        {card && (
          <>
            <div className="mt-3 flex justify-center">
              {(!cloze || shown) && <PlayButton text={cloze ? `${cloze.before}${cloze.answer}${cloze.after}` : targetSide} lang={pair.target} />}
            </div>
            <div className="mt-4"><ErrorNote error={rateError} /></div>
            <div className="mt-4 grid grid-cols-4 gap-2">
              {RATINGS.map((r) => (
                <Button
                  key={r.q}
                  variant={r.q === (verdict === 'wrong' ? 1 : verdict === 'almost' ? 3 : 4) ? 'primary' : 'secondary'}
                  disabled={!shown || busy}
                  onClick={() => rate(r.q)}
                  className="px-1"
                >
                  {r.label}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  )
}

const DRILL_LABEL = { recognise: 'recognise', recall: 'recall', cloze: 'use in context' } as const

function StageBadge({ card, drill }: { card: Card; drill: keyof typeof DRILL_LABEL }) {
  if (!card.stage) return null
  return (
    <span className="absolute start-4 top-3 rounded-full bg-surface-2 px-2.5 py-0.5 text-[12px] text-ink-3">
      {STAGE_INFO[card.stage].label} · {DRILL_LABEL[drill]}
    </span>
  )
}

/** The "use in context" drill: a fresh sentence with one gap; type the word in the form the sentence needs. */
function ClozeCard({ card, cloze, typed, setTyped, shown, verdict, onCheck }: {
  card: Card
  cloze: NonNullable<Card['cloze']>
  typed: string
  setTyped: (s: string) => void
  shown: boolean
  verdict: Verdict | null
  onCheck: () => void
}) {
  const lang = card.target_language
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!shown) inputRef.current?.focus() }, [shown, card.id])
  const width = `${Math.max(6, cloze.answer.length + 2)}ch`
  return (
    <div className="relative flex min-h-[18rem] flex-1 flex-col justify-center rounded-3xl border border-line bg-surface px-6 py-10" data-lookup="off">
      <StageBadge card={card} drill="cloze" />
      <p className="text-[13px] text-ink-3">
        Fill the gap with <span className="text-ink-2">“{card.meaning}”</span> in the right form.
      </p>
      <form
        className="mt-4"
        onSubmit={(e) => { e.preventDefault(); if (!shown) onCheck() }}
      >
        <p lang={lang} dir={dirOf(lang)} className="text-xl leading-relaxed text-ink">
          {cloze.before}
          {shown ? (
            <span className={`rounded px-1 font-medium ${verdict === 'right' ? 'bg-accent-soft text-accent-strong' : verdict === 'almost' ? 'bg-surface-2 text-ink' : 'bg-danger-soft text-danger'}`}>
              {cloze.answer}
            </span>
          ) : (
            <input
              ref={inputRef}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              lang={lang}
              aria-label="Missing word"
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              style={{ width }}
              className="mx-1 inline-block border-b-2 border-accent bg-transparent px-1 text-center text-xl text-ink focus:outline-none"
            />
          )}
          {cloze.after}
        </p>
        {!shown && <Button type="submit" className="mt-6">Check</Button>}
      </form>
      {shown && (
        <div className="mt-4 space-y-1 text-[15px]">
          <p className={verdict === 'right' ? 'text-accent-strong' : verdict === 'almost' ? 'text-ink' : 'text-danger'}>
            {verdict === 'right' ? 'Right.' : verdict === 'almost' ? `Almost: “${cloze.answer}” (check capitals and umlauts).`
              : typed.trim() ? <>You wrote <span lang={lang} className="line-through">{typed}</span>.</> : 'No answer.'}
          </p>
          {cloze.translation && <p className="text-ink-3">{cloze.translation}</p>}
          {cloze.source === 'model' && <p className="text-[12px] text-ink-3">Sentence written by ChatGPT; not reviewed.</p>}
        </div>
      )}
    </div>
  )
}
