import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, Loader2, Mic, Presentation, SendHorizontal, Square, Timer, WifiOff } from 'lucide-react'
import {
  sprechenApi, type PhraseSetRef, type RehearsalFull, type RehearsalList, type RehearsalReview, type Run,
} from '../lib/sprechen-api'
import type { TalkMessage } from '../lib/course-api'
import { errorMessage, useAsync } from '../lib/hooks'
import { getSpeechInfo, speak, stopSpeech } from '../lib/speech'
import { canRecord, useRecorder } from '../lib/recorder'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { Button, ErrorNote, ExamTag, IconButton, List, Loading, Row, Screen, SectionLabel, Segmented } from '../components/ui'
import { Target } from '../components/Text'
import { PlayButton } from '../components/PlayButton'
import { SprechenAssessment } from '../components/SprechenAssessment'

// Goethe B1 Sprechen rehearsal (SPRECH): preparation, then Teil 1 (plan together, ~3 min), Teil 2 (present on
// five slides, ~3 min) and Teil 3 (feedback and questions, ~2 min), each with a visible timer. With the owner's
// AI the partner and examiner reply; otherwise it is a timer with the prompts and phrase lists, for practising
// aloud. Online only: everything goes through the server.

const LANG = 'de'

function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

function NeedsConnection({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-5 text-center" role="status">
      <WifiOff size={22} className="mx-auto text-ink-3" aria-hidden />
      <p className="mt-2 text-[15px] font-medium text-ink">Needs a connection</p>
      <p className="mt-1 text-sm text-ink-2">
        The Sprechen rehearsal runs on the server (the timer, your turns and the partner’s replies). Connect to the
        internet and try again.
      </p>
      {onRetry && <Button className="mt-3" variant="secondary" onClick={onRetry}>Try again</Button>}
    </div>
  )
}

/** Wall-clock time, for the stage clocks (called from handlers, never during render). */
const nowMs = () => Date.now()

const mmss = (s: number) => `${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`

/** Seconds since `since` (ticking once a second), or 0 when not running. */
function useSeconds(since: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === null) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [since])
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000))
}

/** A countdown that keeps counting into overtime, in red, instead of cutting the learner off. */
function Clock({ used, total, label }: { used: number; total: number; label: string }) {
  const left = total - used
  const over = left < 0
  const frac = Math.min(1, used / Math.max(1, total))
  return (
    <div className="flex items-center gap-3" role="timer" aria-label={`${label}: ${over ? `${mmss(left)} over` : `${mmss(left)} left`}`}>
      <Timer size={18} className={over ? 'text-danger' : 'text-ink-3'} aria-hidden />
      <span className={`text-2xl font-semibold tabular-nums ${over ? 'text-danger' : 'text-ink'}`}>
        {over ? '+' : ''}{mmss(left)}
      </span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <span className={`block h-full ${over ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${frac * 100}%` }} />
      </span>
      <span className="text-[13px] text-ink-3">{over ? 'Time’s up: finish your sentence' : `of ${mmss(total)}`}</span>
    </div>
  )
}

export default function SprechenRehearsal({ courseId, rehearsalId }: { courseId: string; rehearsalId?: string }) {
  return rehearsalId ? <RehearsalView courseId={courseId} rehearsalId={rehearsalId} /> : <RehearsalListView courseId={courseId} />
}

// ---- list ------------------------------------------------------------------------------

function RehearsalListView({ courseId }: { courseId: string }) {
  const nav = useNav()
  const online = useOnline()
  const { data, error, reload } = useAsync<RehearsalList>(`sprechen|${courseId}|${nav.dataVersion}|${online}`,
    () => sprechenApi.list(courseId))
  return (
    <Screen title="Sprechen rehearsal" onBack={nav.close}>
      <div className="mx-auto max-w-2xl px-4 pb-10 pt-5">
        <p className="flex items-center gap-2 text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">
          Goethe-Zertifikat B1 <ExamTag />
        </p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">All three Teile, timed</h1>
        <p className="mt-2 text-[15px] text-ink-2">
          As in the exam: 15 minutes to prepare, then Teil 1 (plan something together, about 3 minutes), Teil 2
          (present a topic on five slides, about 3 minutes) and Teil 3 (react to your partner’s talk and answer
          questions about yours, about 2 minutes).
          {data && (data.ai
            ? ' The AI partner and examiner reply by voice or text, and you get an assessment at the end.'
            : ' Practise aloud with the timer, the prompts and the phrase lists.')}
        </p>
        <div className="mt-5">
          {!online ? <NeedsConnection onRetry={reload} />
            : error ? <ErrorNote error={error} onRetry={reload} />
            : !data ? <Loading />
            : data.rehearsals.length === 0 ? <p className="text-sm text-ink-3">The rehearsal sets are waiting for review.</p>
            : (
              <List>
                {data.rehearsals.map((r) => (
                  <Row
                    key={r.id}
                    icon={r.runs > 0 ? <Check size={18} /> : <Presentation size={18} />}
                    title={<span>{r.title}</span>}
                    detail={[
                      `${r.plan} · ${r.topic}`,
                      r.runs > 0 ? `Done ${r.runs}×${r.last_score !== null ? ` · last ${Math.round(r.last_score * 100)}%` : ''}` : null,
                      r.review === 'pending' ? 'pending review' : null,
                    ].filter(Boolean).join(' · ')}
                    onClick={() => nav.open({ kind: 'sprechen', courseId, rehearsalId: r.id })}
                  />
                ))}
              </List>
            )}
        </div>
      </div>
    </Screen>
  )
}

// ---- one rehearsal -----------------------------------------------------------------------

type Stage = 'intro' | 'prep' | 1 | 2 | 3 | 'review'

function RehearsalView({ courseId, rehearsalId }: { courseId: string; rehearsalId: string }) {
  const nav = useNav()
  const online = useOnline()
  const { data, error, reload } = useAsync<RehearsalFull>(`sprechen|${courseId}|${rehearsalId}`,
    () => sprechenApi.get(courseId, rehearsalId))
  const [stage, setStage] = useState<Stage>('intro')
  const [run, setRun] = useState<Run | null>(null)
  const [prepMinutes, setPrepMinutes] = useState<'15' | '5' | '0'>('15')
  const [notes, setNotes] = useState('')
  const [since, setSince] = useState<number | null>(null)
  const seconds = useRef<Record<string, number>>({})
  const [review, setReview] = useState<RehearsalReview | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => () => stopSpeech(), [])

  const used = useSeconds(since)
  const title = data ? data.rehearsal.title : 'Sprechen rehearsal'

  if (!data) {
    return (
      <Screen title={title} onBack={nav.close}>
        <div className="mx-auto max-w-2xl px-4 pt-8">
          {!online ? <NeedsConnection onRetry={reload} /> : error ? <ErrorNote error={error} onRetry={reload} /> : <Loading />}
        </div>
      </Screen>
    )
  }
  const r = data.rehearsal
  const parts = data.timings.part_seconds

  const start = async (mode: 'ai' | 'self') => {
    setBusy(true); setErr(null)
    try {
      setRun(await sprechenApi.open(courseId, rehearsalId, mode))
      seconds.current = {}
      if (prepMinutes === '0') go(1)
      else { setStage('prep'); setSince(nowMs()) }
    } catch (e) {
      setErr(online ? errorMessage(e) : 'Needs a connection.')
    } finally {
      setBusy(false)
    }
  }

  // Leaving a stage records its time; entering a Teil starts its clock.
  const go = (next: Stage) => {
    const key = stage === 'prep' ? 'prep' : typeof stage === 'number' ? String(stage) : null
    if (key && since !== null) seconds.current[key] = (seconds.current[key] ?? 0) + Math.floor((nowMs() - since) / 1000)
    stopSpeech()
    setStage(next)
    setSince(typeof next === 'number' || next === 'prep' ? nowMs() : null)
  }

  const finish = async () => {
    if (!run) return
    go('review')
    setBusy(true); setErr(null)
    try {
      const { prep = 0, ...rest } = seconds.current
      setReview(await sprechenApi.finish(run.id, rest, prep))
      nav.bumpData()
    } catch (e) {
      setErr(online ? errorMessage(e) : 'Needs a connection to finish. Connect and tap Try again.')
    } finally {
      setBusy(false)
    }
  }

  const header = typeof stage === 'number' ? `Teil ${stage} · ${stage === 1 ? 'Gemeinsam planen' : stage === 2 ? 'Präsentation' : 'Rückmeldung und Fragen'}` : title
  const nextLabel = stage === 'prep' ? 'Start Teil 1' : stage === 1 ? 'On to Teil 2' : stage === 2 ? 'On to Teil 3' : 'Finish'
  const onNext = () => (stage === 'prep' ? go(1) : stage === 1 ? go(2) : stage === 2 ? go(3) : void finish())

  return (
    <Screen
      title={header}
      onBack={nav.close}
      footer={(stage === 'prep' || typeof stage === 'number') ? (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-2 px-4 py-3">
          <Clock
            used={used}
            total={stage === 'prep' ? Number(prepMinutes) * 60 : parts[String(stage) as '1' | '2' | '3']}
            label={stage === 'prep' ? 'Preparation' : `Teil ${stage}`}
          />
          {!online && <p className="text-[13px] text-danger">Needs a connection: your turns can’t be sent right now.</p>}
          <Button block size="lg" onClick={onNext} disabled={busy}>{nextLabel}</Button>
        </div>
      ) : undefined}
    >
      <div className="mx-auto w-full max-w-2xl px-4 pb-8 pt-4">
        {stage === 'intro' && (
          <Intro data={data} courseId={courseId} prep={prepMinutes} setPrep={setPrepMinutes} busy={busy} online={online}
            onStart={(m) => void start(m)} onApproved={reload} />
        )}
        {stage === 'prep' && <Prep data={data} notes={notes} setNotes={setNotes} />}
        {run && stage === 1 && <TeilOne data={data} run={run} setRun={setRun} notes={notes} />}
        {run && stage === 2 && <TeilTwo data={data} run={run} setRun={setRun} notes={notes} />}
        {run && stage === 3 && <TeilThree data={data} run={run} setRun={setRun} />}
        {stage === 'review' && (
          <ReviewView data={data} courseId={courseId} review={review} busy={busy} mode={run?.mode ?? 'self'}
            onRetry={() => void finish()} error={err} onClose={nav.close} />
        )}
        {stage !== 'review' && <ErrorNote error={err} />}
        <p className="sr-only" aria-live="polite">{r.title}</p>
      </div>
    </Screen>
  )
}

function Intro({ data, courseId, prep, setPrep, busy, online, onStart, onApproved }: {
  data: RehearsalFull; courseId: string; prep: '15' | '5' | '0'; setPrep: (p: '15' | '5' | '0') => void
  busy: boolean; online: boolean; onStart: (mode: 'ai' | 'self') => void; onApproved: () => void
}) {
  const me = useMe()
  const r = data.rehearsal
  const [approving, setApproving] = useState(false)
  const approve = async () => {
    setApproving(true)
    try { await sprechenApi.setReview(courseId, r.id, r.review === 'pending' ? 'approved' : 'pending'); onApproved() } finally { setApproving(false) }
  }
  return (
    <>
      <p className="flex items-center gap-2 text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">Goethe-Zertifikat B1 · Sprechen <ExamTag /></p>
      <h1 className="mt-1 text-xl font-semibold tracking-tight">{r.title}</h1>
      <ol className="mt-4 space-y-3 text-[15px]">
        <li><span className="font-medium">Teil 1 · <span lang={LANG}>{r.teil1.title_target}</span></span> <span className="text-ink-3">· about {Math.round(data.timings.part_seconds['1'] / 60)} min</span><p className="text-ink-2">{r.teil1.situation}</p></li>
        <li><span className="font-medium">Teil 2 · <span lang={LANG}>{r.teil2.topic}</span></span> <span className="text-ink-3">· about {Math.round(data.timings.part_seconds['2'] / 60)} min</span><p className="text-ink-2">Present the topic on five slides: introduce it, your experience, the situation in your country, pros and cons with your opinion, end and thanks.</p></li>
        <li><span className="font-medium">Teil 3 · Rückmeldung und Fragen</span> <span className="text-ink-3">· about {Math.round(data.timings.part_seconds['3'] / 60)} min</span><p className="text-ink-2">{r.teil3.partner} presents “<span lang={LANG}>{r.teil3.partner_topic}</span>”. React, ask a question, then answer questions about your own talk.</p></li>
      </ol>
      <div className="mt-6">
        <SectionLabel>Preparation</SectionLabel>
        <Segmented label="Preparation time" value={prep} onChange={setPrep}
          options={[{ value: '15', label: '15 min, as in the exam' }, { value: '5', label: '5 min' }, { value: '0', label: 'None' }]} />
      </div>
      {!online ? <div className="mt-6"><NeedsConnection /></div> : (
        <div className="mt-6 flex flex-col gap-2">
          {data.ai && <Button size="lg" block onClick={() => onStart('ai')} disabled={busy}>Start with the AI partner</Button>}
          <Button size="lg" block variant={data.ai ? 'secondary' : 'primary'} onClick={() => onStart('self')} disabled={busy}>
            Practise aloud with the timer
          </Button>
          <p className="text-[13px] text-ink-3">
            {data.ai
              ? 'With the AI partner, speak (tap the microphone, speak, tap again) or type; you get an assessment per Teil and the Redemittel that would have helped.'
              : 'No AI partner here: you get the timer, the prompts and the phrase lists. Speak aloud, alone or with a friend.'}
          </p>
        </div>
      )}
      {me?.owner && (
        <div className="mt-8 border-t border-line pt-4 text-sm">
          <p className="text-ink-3">Content review: this set is <strong>{r.review === 'pending' ? 'pending' : 'approved'}</strong>{r.review === 'pending' ? ' (only you see it).' : ' (everyone sees it).'}</p>
          <Button className="mt-2" size="sm" variant="secondary" onClick={() => void approve()} disabled={approving}>
            {r.review === 'pending' ? 'Approve for everyone' : 'Back to pending'}
          </Button>
        </div>
      )}
    </>
  )
}

function PhraseLists({ sets, open = false, label = 'Redemittel for this Teil' }: { sets: PhraseSetRef[]; open?: boolean; label?: string }) {
  if (sets.length === 0) return null
  return (
    <details className="mt-4 rounded-2xl border border-line bg-surface" open={open}>
      <summary className="min-h-11 cursor-pointer px-4 py-2.5 text-[14px] font-medium text-ink">{label}</summary>
      <div className="space-y-4 border-t border-line px-4 py-3">
        {sets.map((ps) => (
          <div key={ps.id}>
            <p className="text-[13px] text-ink-3"><span lang={LANG}>{ps.title_target}</span> · {ps.title}</p>
            <ul className="mt-1 space-y-1">
              {ps.phrases.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <PlayButton text={p.say} lang={LANG} size="sm" tone="plain" />
                  <span className="min-w-0">
                    <Target text={p.text} lang={LANG} className="block text-[15px] text-ink" />
                    <span className="block text-[12px] text-ink-3">{p.gloss}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  )
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-surface px-4 py-3 ${className}`}>{children}</div>
}

function TaskCard({ data }: { data: RehearsalFull }) {
  const t = data.rehearsal.teil1
  return (
    <Card>
      <p className="text-[13px] text-ink-3">Teil 1 · {t.situation}</p>
      <p className="mt-1 text-[13px] text-ink-3">Partner: {t.partner}</p>
      <ul lang={LANG} className="mt-2 space-y-1 rounded-xl bg-surface-2 px-3 py-2 text-[15px] text-ink">
        {t.card.map((c) => <li key={c}>{c}</li>)}
      </ul>
    </Card>
  )
}

function Slide({ data, i, large = false }: { data: RehearsalFull; i: number; large?: boolean }) {
  const s = data.rehearsal.teil2.slides[i]
  return (
    <div className={`flex flex-col justify-center rounded-2xl border border-line-strong bg-surface px-6 py-4 shadow-sm ${large ? 'min-h-52 sm:aspect-[16/9]' : 'h-full min-h-40'}`}>
      <p className="text-[12px] text-ink-3">Folie {i + 1} / 5</p>
      <p lang={LANG} className={`mt-1 font-semibold tracking-tight text-ink ${large ? 'text-2xl' : 'text-lg'}`}>{s.title}</p>
      <p className="mt-2 text-[14px] text-ink-2">{s.hint}</p>
    </div>
  )
}

function Prep({ data, notes, setNotes }: { data: RehearsalFull; notes: string; setNotes: (s: string) => void }) {
  const r = data.rehearsal
  return (
    <>
      <p className="text-[15px] text-ink-2">Read the tasks, plan what you will say, and note key words (not whole sentences: in the exam you speak freely).</p>
      <h2 className="mt-5 text-[15px] font-semibold">Teil 1 · <span lang={LANG}>{r.teil1.title_target}</span></h2>
      <div className="mt-2"><TaskCard data={data} /></div>
      <PhraseLists sets={data.phrases['1']} />
      <h2 className="mt-6 text-[15px] font-semibold">Teil 2 · <span lang={LANG}>{r.teil2.topic}</span> <span className="font-normal text-ink-3">({r.teil2.gloss})</span></h2>
      <div className="-mx-1 mt-2 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
        {r.teil2.slides.map((_, i) => <div key={i} className="w-72 shrink-0 snap-start"><Slide data={data} i={i} /></div>)}
      </div>
      <PhraseLists sets={data.phrases['2']} />
      <h2 className="mt-6 text-[15px] font-semibold">Teil 3 · Rückmeldung und Fragen</h2>
      <p className="mt-1 text-[14px] text-ink-2">
        After your talk, {r.teil3.partner} presents “<span lang={LANG}>{r.teil3.partner_topic}</span>”. Say what you liked,
        ask a question, then answer questions about your own presentation.
      </p>
      <PhraseLists sets={data.phrases['3']} />
      <label className="mt-6 block">
        <span className="text-[13px] text-ink-3">Your notes (only on this device, shown during the Teile)</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} lang={LANG}
          className="mt-1 w-full rounded-2xl border border-line-strong bg-surface px-3 py-2 text-[15px] text-ink focus:border-accent focus:outline-none" />
      </label>
    </>
  )
}

function Notes({ notes }: { notes: string }) {
  if (!notes.trim()) return null
  return (
    <details className="mt-3 rounded-2xl border border-line bg-surface">
      <summary className="min-h-11 cursor-pointer px-4 py-2.5 text-[14px] text-ink-2">Your notes</summary>
      <p lang={LANG} className="whitespace-pre-wrap border-t border-line px-4 py-3 text-[14px] text-ink">{notes}</p>
    </details>
  )
}

// ---- the Teile ---------------------------------------------------------------------------

type RunProps = { data: RehearsalFull; run: Run; setRun: (r: Run) => void }

function Bubble({ m, name, runId }: { m: TalkMessage; name: string; runId: string }) {
  if (m.role === 'assistant') {
    return (
      <li className="flex max-w-[92%] items-start gap-2">
        <div className="min-w-0 rounded-3xl rounded-ss-md border border-line bg-surface px-4 py-3">
          <p className="mb-0.5 text-[12px] text-ink-3">{m.content.startsWith('Prüferin:') ? 'Prüferin' : name}</p>
          <p lang={LANG} className="text-[17px] text-ink">{m.content.replace(/^Prüferin:\s*/, '')}</p>
        </div>
        <PlayButton text={m.content.replace(/^Prüferin:\s*/, '')} lang={LANG} size="sm" />
      </li>
    )
  }
  return (
    <li className="flex flex-col items-end">
      <div className="flex max-w-[85%] items-center gap-1">
        {m.audio && <PlayButton url={sprechenApi.audioUrl(runId, m.audio)} size="sm" tone="plain" label="Hear your recording" />}
        <div lang={LANG} className="min-w-0 rounded-3xl rounded-ee-md bg-surface-2 px-4 py-2.5 text-[17px] text-ink">{m.content}</div>
      </div>
    </li>
  )
}

/** Type or speak a turn. Speaking: tap the microphone to start, tap again to send (local Whisper on the server). */
function Composer({ runId, disabled, placeholder, onSend }: {
  runId: string; disabled: boolean; placeholder: string; onSend: (text: string, audio: string | null) => Promise<void>
}) {
  const me = useMe()
  const [stt, setStt] = useState(false)
  const recorder = useRecorder()
  const [input, setInput] = useState('')
  const [transcribing, setTranscribing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    getSpeechInfo().then((i) => { if (alive) setStt(!!i?.stt) })
    return () => { alive = false }
  }, [])
  const voice = me?.owner === true && stt && canRecord()

  const send = async (text: string, audio: string | null = null) => {
    const t = text.trim()
    if (!t || disabled) return
    setError(null); setInput('')
    try { await onSend(t, audio) } catch (e) { setError(errorMessage(e)); setInput(t) }
  }
  const mic = async () => {
    if (!recorder.recording) { stopSpeech(); await recorder.start(); return }
    const take = await recorder.stop()
    if (!take) return
    URL.revokeObjectURL(take.url)
    if (take.seconds < 0.6) { setError('That was very short. Tap, speak, then tap again.'); return }
    setTranscribing(true); setError(null)
    try {
      const out = await sprechenApi.transcribe(runId, take.blob)
      if (!out.text.trim()) { setError('Nothing was recognised. Try again, a little closer to the microphone.'); return }
      setTranscribing(false)
      await send(out.text, out.audio)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setTranscribing(false)
    }
  }
  return (
    <div className="mt-4">
      <ErrorNote error={recorder.error ?? error} />
      {(recorder.recording || transcribing) && (
        <p className="mb-1 text-center text-[13px] text-ink-2" role="status">{transcribing ? 'Writing down what you said' : 'Listening · tap the microphone to send'}</p>
      )}
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(input) }}>
        <textarea
          value={input} onChange={(e) => setInput(e.target.value)} rows={2} lang={LANG} dir="auto" aria-label="Your turn"
          placeholder={placeholder}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input) } }}
          className="max-h-40 min-h-11 flex-1 resize-none rounded-2xl border border-line-strong bg-surface px-4 py-2.5 text-[16px] text-ink placeholder:text-[14px] placeholder:text-ink-3 focus:border-accent focus:outline-none"
        />
        {voice && (
          <button
            type="button" onClick={() => void mic()} disabled={disabled || transcribing}
            aria-label={recorder.recording ? 'Stop and send' : 'Speak'} aria-pressed={recorder.recording}
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40 ${
              recorder.recording ? 'animate-pulse bg-danger-soft text-danger ring-2 ring-danger' : 'bg-accent-soft text-accent hover:bg-accent hover:text-accent-ink'}`}
          >
            {transcribing ? <Loader2 size={18} className="animate-spin" /> : recorder.recording ? <Square size={16} fill="currentColor" /> : <Mic size={20} />}
          </button>
        )}
        <IconButton type="submit" label="Send" tone="solid" disabled={!input.trim() || disabled} className="h-11 w-11">
          <SendHorizontal size={18} className="rtl:rotate-180" />
        </IconButton>
      </form>
    </div>
  )
}

/** Teil 1 and Teil 3 with the AI: a short dialogue; the reply is spoken when the turn was. */
function Dialogue({ run, setRun, teil, name }: { run: Run; setRun: (r: Run) => void; teil: 1 | 3; name: string }) {
  const [waiting, setWaiting] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const part = run.parts[String(teil) as '1' | '3']
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [part.messages.length, waiting])
  const onSend = async (text: string, audio: string | null) => {
    const mine: TalkMessage = { role: 'user', content: text, turn: null, audio, created_at: new Date().toISOString() }
    const withMine = { ...run, parts: { ...run.parts, [teil]: { ...part, messages: [...part.messages, mine] } } }
    setRun(withMine)
    setWaiting(true)
    try {
      const { reply } = await sprechenApi.say(run.id, teil, text, audio)
      if (reply) {
        setRun({ ...withMine, parts: { ...withMine.parts, [teil]: { ...part, messages: [...part.messages, mine, reply] } } })
        if (audio) void speak(reply.content.replace(/^Prüferin:\s*/, ''), LANG)
      }
    } catch (e) {
      setRun(run)
      throw e
    } finally {
      setWaiting(false)
    }
  }
  return (
    <>
      <ol className="mt-4 space-y-4">
        {part.messages.map((m, i) => <Bubble key={i} m={m} name={name} runId={run.id} />)}
        {waiting && <li className="text-sm text-ink-3" role="status">{name} is answering…</li>}
      </ol>
      <div ref={endRef} />
      <Composer runId={run.id} disabled={waiting} placeholder="Speak or write in German" onSend={onSend} />
    </>
  )
}

function TeilOne({ data, run, setRun, notes }: RunProps & { notes: string }) {
  const t = data.rehearsal.teil1
  const name = t.partner.split(',')[0].trim()
  return (
    <>
      <TaskCard data={data} />
      <Notes notes={notes} />
      {run.mode === 'ai' ? <Dialogue run={run} setRun={setRun} teil={1} name={name} /> : (
        <>
          <ol className="mt-4"><Bubble m={run.parts['1'].messages[0]} name={name} runId={run.id} /></ol>
          <p className="mt-4 text-[14px] text-ink-2">
            Answer {name} aloud and plan every point on the card: make proposals, react to the other side, agree on a
            result. Alone, play both roles; with a friend, take one each.
          </p>
        </>
      )}
      <PhraseLists sets={data.phrases['1']} />
    </>
  )
}

function TeilTwo({ data, run, setRun, notes }: RunProps & { notes: string }) {
  const [slide, setSlide] = useState(0)
  const part = run.parts['2']
  const said = part.messages.map((m, i) => ({ m, slide: part.slides[i] ?? 0 })).filter((x) => x.m.role === 'user' && x.slide === slide)
  const onSend = async (text: string, audio: string | null) => {
    await sprechenApi.say(run.id, 2, text, audio, slide)
    const mine: TalkMessage = { role: 'user', content: text, turn: null, audio, created_at: new Date().toISOString() }
    setRun({ ...run, parts: { ...run.parts, 2: { ...part, messages: [...part.messages, mine], slides: [...part.slides, slide] } } })
  }
  return (
    <>
      <p className="text-[14px] text-ink-2">
        Present “<span lang={LANG}>{data.rehearsal.teil2.topic}</span>” to the examiner and your partner, slide by
        slide. {run.mode === 'ai' ? 'Speak or write what you say on each slide; nobody interrupts.' : 'Speak aloud; nobody interrupts.'}
      </p>
      <div className="mt-3"><Slide data={data} i={slide} large /></div>
      <div className="mt-2 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => setSlide((s) => Math.max(0, s - 1))} disabled={slide === 0}>
          <ChevronLeft size={16} className="rtl:rotate-180" /> Previous
        </Button>
        <span className="text-[13px] text-ink-3" aria-live="polite">Folie {slide + 1} / 5</span>
        <Button variant="ghost" size="sm" onClick={() => setSlide((s) => Math.min(4, s + 1))} disabled={slide === 4}>
          Next <ChevronRight size={16} className="rtl:rotate-180" />
        </Button>
      </div>
      <Notes notes={notes} />
      {run.mode === 'ai' && (
        <>
          {said.length > 0 && (
            <ol className="mt-4 space-y-3">{said.map((x, i) => <Bubble key={i} m={x.m} name="" runId={run.id} />)}</ol>
          )}
          <Composer runId={run.id} disabled={false} placeholder={`What you say on slide ${slide + 1}`} onSend={onSend} />
        </>
      )}
      <PhraseLists sets={data.phrases['2']} />
    </>
  )
}

function TeilThree({ data, run, setRun }: RunProps) {
  const t = data.rehearsal.teil3
  const [gloss, setGloss] = useState(false)
  const [asked, setAsked] = useState(0)
  return (
    <>
      <Card>
        <p className="text-[13px] text-ink-3">{t.partner}’s presentation · <span lang={LANG}>{t.partner_topic}</span></p>
        <div className="mt-1 flex items-start gap-2">
          <p lang={LANG} className="min-w-0 flex-1 text-[16px] text-ink">{t.partner_talk}</p>
          <PlayButton text={t.partner_talk} lang={LANG} size="sm" />
        </div>
        <button type="button" onClick={() => setGloss((g) => !g)} className="mt-1 min-h-8 text-[13px] text-accent underline underline-offset-4">
          {gloss ? 'Hide the English' : 'Show in English'}
        </button>
        {gloss && <p className="text-[13px] text-ink-2">{t.partner_gloss}</p>}
      </Card>
      <p className="mt-3 text-[14px] text-ink-2">Say what you liked or found interesting, and ask {t.partner} a question. Then answer the questions about your presentation.</p>
      {run.mode === 'ai' ? (
        <Dialogue run={{ ...run, parts: { ...run.parts, 3: { ...run.parts['3'], messages: run.parts['3'].messages.slice(1) } } }}
          setRun={(next) => setRun({ ...next, parts: { ...next.parts, 3: { ...next.parts['3'], messages: [run.parts['3'].messages[0], ...next.parts['3'].messages] } } })}
          teil={3} name={t.partner} />
      ) : (
        <div className="mt-4">
          <SectionLabel>Questions about your presentation</SectionLabel>
          <ol className="space-y-2">
            {t.questions.slice(0, asked).map((q) => (
              <li key={q.text} className="flex items-center gap-2">
                <PlayButton text={q.text} lang={LANG} size="sm" />
                <span><span className="text-[12px] text-ink-3">{q.who}</span><br /><span lang={LANG} className="text-[16px] text-ink">{q.text}</span></span>
              </li>
            ))}
          </ol>
          {asked < t.questions.length && (
            <Button className="mt-3" variant="secondary" onClick={() => { void speak(t.questions[asked].text, LANG); setAsked((a) => a + 1) }}>
              {asked === 0 ? 'First question' : 'Next question'}
            </Button>
          )}
        </div>
      )}
      <PhraseLists sets={data.phrases['3']} />
    </>
  )
}

// ---- review ------------------------------------------------------------------------------

function ReviewView({ data, courseId, review, busy, mode, error, onRetry, onClose }: {
  data: RehearsalFull; courseId: string; review: RehearsalReview | null; busy: boolean; mode: 'ai' | 'self'
  error: string | null; onRetry: () => void; onClose: () => void
}) {
  if (!review) {
    return busy
      ? <Loading label={mode === 'ai' ? 'Assessing your three Teile' : 'Saving'} />
      : <><ErrorNote error={error} onRetry={onRetry} />{error?.startsWith('Needs') && <NeedsConnection onRetry={onRetry} />}</>
  }
  const names = { 1: 'Teil 1 · Gemeinsam planen', 2: 'Teil 2 · Präsentation', 3: 'Teil 3 · Rückmeldung und Fragen' }
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Rehearsal done</h1>
      {review.score !== null && (
        <p className="mt-2 flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums">{Math.round(review.score * 100)}%</span>
          <span className="text-[13px] text-ink-3">over the Teile, ChatGPT’s estimate · pass mark 60%</span>
        </p>
      )}
      {review.overall && <p className="mt-2 text-[15px] text-ink-2">{review.overall}</p>}
      <ul className="mt-4 space-y-1 text-[14px] text-ink-2">
        {review.parts.map((p) => (
          <li key={p.teil}>
            {names[p.teil]}: {mmss(p.seconds)} of about {mmss(p.target_seconds)}
            {p.seconds > p.target_seconds + 30 ? ' (too long: in the exam you would be stopped)' : p.seconds < p.target_seconds * 0.6 ? ' (short: say more)' : ''}
          </li>
        ))}
      </ul>
      {review.parts.map((p) => p.assessment && (
        <div key={p.teil} className="mt-4 border-t border-line pt-2">
          <SprechenAssessment assessment={p.assessment} lang={LANG} courseId={courseId} title={names[p.teil]} />
        </div>
      ))}
      {review.score === null && (
        <>
          <p className="mt-4 text-[15px] text-ink-2">
            {mode === 'self' && review.parts.reduce((n, p) => n + p.seconds, 0) < 240 ? 'A timer run counts on the Path once you speak for at least four minutes in all. ' : ''}
            {mode === 'self' ? 'Ask yourself: did you cover every card point, all five slides, and answer each question in full sentences?' : 'Nothing was said, so there is nothing to assess.'}
          </p>
          <SectionLabel className="mt-5">Redemittel for next time</SectionLabel>
          {(['1', '2', '3'] as const).map((k) => <PhraseLists key={k} sets={data.phrases[k]} label={names[k]} />)}
        </>
      )}
      <Button className="mt-6" block size="lg" onClick={onClose}>Done</Button>
    </>
  )
}
