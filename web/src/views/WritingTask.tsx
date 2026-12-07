import { useEffect, useMemo, useState } from 'react'
import {
  courseApi, type ExamReview, type WritingAnswer, type WritingAttempt, type WritingCriterion, type WritingRating,
  type WritingTask,
} from '../lib/course-api'
import { errorMessage, formatTime, isStatus, useAsync, useSecondsSince } from '../lib/hooks'
import { newEventId } from '../lib/ids'
import { useOnline } from '../lib/net'
import { onSynced, pendingRef, sendOrQueue, usePending } from '../lib/offline'
import { NeedsConnection } from '../components/NeedsConnection'
import { useActivityClock } from '../lib/activity'
import { useNav } from '../state/nav'
import { PhraseLinks } from '../components/PhraseLinks'
import { Button, ErrorNote, Loading, Screen } from '../components/ui'

// Mirrors writing.count_words on the server: letter/digit runs, hyphenated compounds count once.
const WORD = /[\p{L}\p{N}_]+(?:[-'’][\p{L}\p{N}_]+)*/gu
const countWords = (text: string) => text.match(WORD)?.length ?? 0

const RATINGS: { value: WritingRating; label: string }[] = [
  { value: 'not yet', label: 'Not yet' }, { value: 'partly', label: 'Partly' }, { value: 'met', label: 'Met' },
]

/** A draft lives in this browser until it is submitted, so a reload or a closed tab loses nothing. */
interface Draft { text: string; startedAt: number; revisionOf: string | null }
const draftKey = (courseId: string, task: WritingTask) => `lingua.writing.${courseId}.${task.id}.v${task.version}`

function loadDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as Draft : null
  } catch { return null }
}

function saveDraft(key: string, draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(key, JSON.stringify(draft))
    else localStorage.removeItem(key)
  } catch { /* private mode or full storage: the draft just isn't kept */ }
}

export default function WritingTaskView({ courseId, taskId, review }: { courseId: string; taskId: string; review?: boolean }) {
  const { close } = useNav()
  const { data, error, reload } = useAsync(
    `${courseId}/${taskId}/${!!review}`, () => courseApi.writingTask(courseId, taskId, review),
  )
  if (!data) {
    return (
      <Screen title={review ? 'Review content' : 'Goethe B1 · Schreiben'} onBack={close} backIcon="close">
        <div className="mx-auto max-w-3xl p-4">{error ? <ErrorNote error={error} onRetry={reload} /> : <Loading />}</div>
      </Screen>
    )
  }
  return review ? <ContentReview courseId={courseId} task={data} /> : <Run courseId={courseId} task={data} />
}

function TaskCard({ task, open = true }: { task: WritingTask; open?: boolean }) {
  return (
    <details open={open} className="rounded-2xl border border-line bg-surface p-4">
      <summary className="cursor-pointer text-sm font-medium text-ink-2">
        {task.type_label} · {task.minutes} min · about {task.words} words
      </summary>
      <div lang="de" className="mt-2 space-y-2">
        <p className="whitespace-pre-line leading-relaxed">{task.situation}</p>
        <ul className="list-disc space-y-1 ps-5">
          {task.points.map((point) => <li key={point}>{point}</li>)}
        </ul>
      </div>
    </details>
  )
}

function ModelAnswer({ answer, open = false }: { answer: WritingAnswer; open?: boolean }) {
  return (
    <details open={open} className="rounded-2xl border border-line bg-surface p-4">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">Model answer</summary>
      <p lang="de" className="whitespace-pre-line leading-relaxed">{answer.text}</p>
      <p className="mt-3 text-sm text-ink-2">{answer.notes}</p>
      {answer.phrases.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-medium">Useful phrases</h3>
          <ul lang="de" className="mt-1 flex flex-wrap gap-2">
            {answer.phrases.map((p) => <li key={p} className="rounded-lg bg-surface-2 px-2 py-1 text-sm">{p}</li>)}
          </ul>
        </>
      )}
    </details>
  )
}

function ContentReview({ courseId, task }: { courseId: string; task: WritingTask }) {
  const nav = useNav()
  const [status, setStatus] = useState(task.review)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const change = async (review: ExamReview) => {
    setBusy(true)
    setError(undefined)
    try {
      await courseApi.setWritingReview(courseId, task.id, task.version, review)
      setStatus(review)
      nav.bumpData()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen title={task.title} onBack={nav.close} backIcon="close">
      <div className="mx-auto max-w-3xl space-y-4 p-4 pb-8">
        <p role="status" className="text-sm text-ink-2">{status === 'pending' ? 'Pending review' : 'Approved for everyone'}</p>
        <TaskCard task={task} />
        {task.answer && <ModelAnswer answer={task.answer} open />}
        <ErrorNote error={error} />
        <Button disabled={busy} variant={status === 'pending' ? 'primary' : 'secondary'}
          onClick={() => void change(status === 'pending' ? 'approved' : 'pending')}>
          {status === 'pending' ? 'Approve task for everyone' : 'Return to pending review'}
        </Button>
        <p className="text-sm text-ink-2">Approval covers the task text, the points and the model answer in this revision.</p>
      </div>
    </Screen>
  )
}

function Run({ courseId, task }: { courseId: string; task: WritingTask }) {
  const nav = useNav()
  const key = draftKey(courseId, task)
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft(key))
  const [result, setResult] = useState<{ attempt: WritingAttempt; answer: WritingAnswer } | null>(null)
  const ref = writingRef(courseId, task.id)
  const pending = usePending()
  const waiting = pending.find((e) => e.op.type === 'http' && e.op.ref === ref)

  useEffect(() => { saveDraft(key, draft) }, [key, draft])
  // A text submitted offline: once it has synced, reload the task (it is among the earlier texts then).
  useEffect(() => onSynced(() => { if (!pendingRef(ref)) nav.bumpData() }), [ref, nav])

  if (waiting && !draft && waiting.op.type === 'http') {
    return <Waiting task={task} text={String(waiting.op.body.text ?? '')} at={waiting.at} />
  }

  if (draft) {
    return (
      <Editor
        courseId={courseId} task={task} draft={draft} onChange={setDraft}
        onSubmitted={(r) => { setDraft(null); setResult(r); nav.bumpData() }}
        onQueued={() => setDraft(null)}
      />
    )
  }
  const revise = (attempt: WritingAttempt) => {
    setResult(null)
    setDraft({ text: attempt.text, startedAt: Date.now(), revisionOf: attempt.id })
  }
  if (result) {
    return <Review courseId={courseId} task={task} initial={result.attempt} answer={result.answer} onRevise={revise} />
  }
  return <Intro task={task} onBegin={() => setDraft({ text: '', startedAt: Date.now(), revisionOf: null })}
    onOpen={(attempt) => task.answer && setResult({ attempt, answer: task.answer })} />
}

const writingRef = (courseId: string, taskId: string) => `writing:${courseId}:${taskId}`

/** Submitted with no connection: the text is kept in the outbox and sent when the server can be reached. */
function Waiting({ task, text, at }: { task: WritingTask; text: string; at: number }) {
  const nav = useNav()
  return (
    <Screen title={task.title} onBack={nav.close} backIcon="close">
      <div className="mx-auto max-w-3xl space-y-4 p-4 pb-8">
        <h1 lang="de" className="text-2xl font-semibold">{task.title}</h1>
        <p role="status" className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
          Submitted with no connection on {new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.
          Your text is kept on this tablet and goes to the server when you’re back online; then you rate it with the
          checklist, see the model answer{task.feedback_available ? ' and can ask for feedback' : ''}.
        </p>
        <div lang="de" className="whitespace-pre-wrap rounded-2xl border border-line bg-surface p-4 font-serif text-[17px] leading-relaxed">{text}</div>
      </div>
    </Screen>
  )
}

function Intro({ task, onBegin, onOpen }: {
  task: WritingTask; onBegin: () => void; onOpen: (attempt: WritingAttempt) => void
}) {
  const nav = useNav()
  return (
    <Screen title={task.title} onBack={nav.close} backIcon="close">
      <div className="mx-auto max-w-3xl space-y-4 p-4 pb-8">
        <h1 lang="de" className="text-2xl font-semibold">{task.title}</h1>
        <TaskCard task={task} />
        <PhraseLinks kind="writing" id={task.id} />
        <p className="text-sm text-ink-2">
          {task.minutes} min pacing target; you can keep writing when it runs out. Your draft is kept on this
          device until you submit. After submitting you rate your text with a checklist and rubric, see a model
          answer{task.feedback_available ? ' and can ask for model feedback' : ''}.
        </p>
        <Button onClick={onBegin}>Begin writing</Button>
        {task.attempts.length > 0 && (
          <section className="space-y-2 pt-2">
            <h2 className="text-lg font-semibold">Your earlier texts</h2>
            {task.attempts.map((a) => (
              <button key={a.id} type="button" onClick={() => onOpen(a)}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-start hover:bg-surface-2">
                <span className="text-sm">
                  {new Date(a.submitted_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ·{' '}
                  {a.words} words · {formatTime(a.elapsed_seconds)}{a.revision_of ? ' · revision' : ''}
                </span>
                <span className="text-sm text-ink-3">{a.self_review ? 'Reviewed' : 'Not rated yet'}</span>
              </button>
            ))}
          </section>
        )}
      </div>
    </Screen>
  )
}

function Editor({ courseId, task, draft, onChange, onSubmitted, onQueued }: {
  courseId: string; task: WritingTask; draft: Draft; onChange: (d: Draft) => void
  onSubmitted: (r: { attempt: WritingAttempt; answer: WritingAnswer }) => void
  onQueued: () => void
}) {
  const nav = useNav()
  const clock = useActivityClock('other')
  const [submissionId] = useState(newEventId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const elapsed = useSecondsSince(draft.startedAt)
  const remaining = task.minutes * 60 - elapsed
  const words = countWords(draft.text)
  const low = Math.round(task.words * 0.8)
  const high = Math.round(task.words * 1.25)

  useEffect(() => { clock.start() }, [clock])

  const submit = async () => {
    if (busy || !draft.text.trim()) return
    setBusy(true)
    setError(undefined)
    try {
      // Offline the text waits in the outbox (the submission id makes a replay safe) and stays readable.
      const sent = await sendOrQueue<{ attempt: WritingAttempt; answer: WritingAnswer }>({
        type: 'http', method: 'POST', path: `/courses/${courseId}/writing/${task.id}/submit`,
        body: { id: submissionId, version: task.version, text: draft.text, elapsed_seconds: elapsed, revision_of: draft.revisionOf },
        kind: 'writing', label: `Schreiben: ${task.title}`, ref: writingRef(courseId, task.id),
      })
      clock.stop()
      if (sent.queued) onQueued()
      else onSubmitted(sent.data)
    } catch (e) {
      setError(isStatus(e, 409) ? 'This task changed. Copy your text, then reopen the task.' : errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen
      title={task.title}
      onBack={nav.close}
      backIcon="close"
      actions={
        <span className={`shrink-0 rounded-lg px-2 py-1 text-sm tabular-nums ${remaining > 0 ? 'bg-surface-2 text-ink-2' : 'bg-danger-soft text-danger'}`}>
          {remaining > 0 ? `${formatTime(remaining)} left` : `${formatTime(-remaining)} over`}
        </span>
      }
      footer={
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2">
          <span role="status" aria-live="polite"
            className={`text-sm tabular-nums ${words >= low && words <= high ? 'text-accent' : 'text-ink-2'}`}>
            {words} / about {task.words} words
          </span>
          <Button disabled={busy || words === 0} onClick={() => void submit()}>
            {busy ? 'Submitting…' : 'Submit'}
          </Button>
          {error && <div className="w-full"><ErrorNote error={error} /></div>}
        </div>
      }
    >
      <div className="mx-auto grid max-w-5xl gap-4 px-4 py-4 min-[720px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] min-[720px]:items-start">
        <div className="min-[720px]:sticky min-[720px]:top-0">
          {draft.revisionOf && <p className="mb-2 text-sm text-ink-2">Revising your earlier text. Fix what the review found, then submit again.</p>}
          <TaskCard task={task} />
        </div>
        <label className="block">
          <span className="sr-only">Your text</span>
          <textarea
            lang="de"
            value={draft.text}
            onChange={(e) => onChange({ ...draft, text: e.target.value })}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="sentences"
            placeholder={task.type === 'forum' ? 'Ihre Meinung …' : 'Liebe … / Sehr geehrte …'}
            className="block min-h-[14rem] w-full resize-y rounded-2xl border border-line-strong bg-surface p-4 text-[17px] leading-relaxed text-ink outline-none focus:border-accent min-[720px]:min-h-[20rem]"
          />
        </label>
      </div>
    </Screen>
  )
}

function Review({ courseId, task, initial, answer, onRevise }: {
  courseId: string; task: WritingTask; initial: WritingAttempt; answer: WritingAnswer
  onRevise: (attempt: WritingAttempt) => void
}) {
  const nav = useNav()
  const [attempt, setAttempt] = useState(initial)
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(initial.self_review?.checklist ?? []))
  const [ratings, setRatings] = useState<Partial<Record<WritingCriterion, WritingRating>>>(initial.self_review?.ratings ?? {})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(!!initial.self_review)
  const [error, setError] = useState<string>()
  const [askedAt, setAskedAt] = useState<number | null>(null)
  const asking = askedAt !== null
  const [feedbackError, setFeedbackError] = useState<string>()
  const online = useOnline()
  const complete = task.criteria.every((c) => ratings[c.id])
  const asked = useSecondsSince(askedAt)

  const save = async () => {
    setSaving(true)
    setError(undefined)
    try {
      setAttempt(await courseApi.saveSelfReview(courseId, task.id, attempt.id, {
        checklist: [...ticked], ratings: ratings as Record<WritingCriterion, WritingRating>,
      }))
      setSaved(true)
      nav.bumpData()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const askFeedback = async () => {
    setAskedAt(Date.now())
    setFeedbackError(undefined)
    try {
      setAttempt(await courseApi.writingFeedback(courseId, task.id, attempt.id))
    } catch (e) {
      setFeedbackError(errorMessage(e))
    } finally {
      setAskedAt(null)
    }
  }

  return (
    <Screen key="review" title={task.title} onBack={nav.close} backIcon="close">
      <div className="mx-auto max-w-3xl space-y-6 p-4 pb-10">
        <section>
          <h1 className="text-2xl font-semibold">Your text</h1>
          <p className="mt-1 text-sm text-ink-2">
            {attempt.words} words (target about {task.words}) · {formatTime(attempt.elapsed_seconds)} of {formatTime(attempt.pacing_seconds)} pacing
          </p>
          <p lang="de" className="mt-3 whitespace-pre-line rounded-2xl border border-line bg-surface p-4 leading-relaxed">{attempt.text}</p>
        </section>

        <section aria-labelledby="checklist" className="space-y-2">
          <h2 id="checklist" className="text-xl font-semibold">Self-review</h2>
          <p className="text-sm text-ink-2">Tick what your text does. Then rate it against the rubric; this is the evidence for your skill profile (self-assessed).</p>
          <ul className="space-y-1">
            {task.checklist.map((item, i) => (
              <li key={item}>
                <label className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-surface-2">
                  <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={ticked.has(i)}
                    onChange={() => { setSaved(false); setTicked((cur) => { const n = new Set(cur); if (n.has(i)) n.delete(i); else n.add(i); return n }) }} />
                  <span lang={item.startsWith('Covered:') ? 'de' : undefined}>{item}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="space-y-3 pt-2">
            {task.criteria.map((c) => (
              <fieldset key={c.id} className="rounded-2xl border border-line bg-surface p-3">
                <legend className="px-1 font-medium">{c.label}</legend>
                <p className="text-sm text-ink-2">{c.description}</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {RATINGS.map((r) => (
                    <label key={r.value} className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line-strong px-2 text-sm has-checked:border-accent has-checked:bg-accent-soft has-checked:font-medium">
                      <input type="radio" name={`rate-${c.id}`} className="sr-only" checked={ratings[c.id] === r.value}
                        onChange={() => { setSaved(false); setRatings((cur) => ({ ...cur, [c.id]: r.value })) }} />
                      {r.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          <ErrorNote error={error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={!complete || saving || saved} onClick={() => void save()}>
              {saving ? 'Saving…' : saved ? 'Self-review saved' : 'Save self-review'}
            </Button>
            {!complete && <span className="text-sm text-ink-2">Rate all five criteria to save.</span>}
          </div>
        </section>

        <ModelAnswer answer={answer} />

        <section aria-labelledby="feedback" className="space-y-3">
          <h2 id="feedback" className="text-xl font-semibold">Model feedback</h2>
          {attempt.feedback ? <FeedbackView attempt={attempt} task={task} /> : task.feedback_available && !online ? (
            <NeedsConnection what="Model feedback">Your text is saved; ask for feedback when you’re back online.</NeedsConnection>
          ) : task.feedback_available ? (
            <>
              <p className="text-sm text-ink-2">A language model reads your text and quotes each sentence it corrects. It can be wrong; your self-review stays the record.</p>
              <Button variant="secondary" disabled={asking} onClick={() => void askFeedback()}>
                {asking ? `Reading your text… ${formatTime(asked)}` : 'Get feedback'}
              </Button>
              {asking && <p className="text-sm text-ink-3">Usually under 30 s.</p>}
              <ErrorNote error={feedbackError} />
            </>
          ) : <p className="text-sm text-ink-2">No feedback model is set up here. Compare your text with the model answer and the rubric.</p>}
        </section>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => onRevise(attempt)}>Revise this text</Button>
          <Button onClick={() => { nav.setTab('today'); nav.close() }}>Go to Today</Button>
        </div>
      </div>
    </Screen>
  )
}

const RATING_TONE: Record<WritingRating, string> = { 'not yet': 'text-danger', partly: 'text-ink-2', met: 'text-accent' }

function FeedbackView({ attempt, task }: { attempt: WritingAttempt; task: WritingTask }) {
  const fb = attempt.feedback!
  const labels = useMemo(() => new Map(task.criteria.map((c) => [c.id, c.label])), [task.criteria])
  return (
    <div className="space-y-4">
      <p>{fb.summary}</p>
      <ul className="space-y-2">
        {fb.points.map((p, i) => (
          <li key={i} className="rounded-xl bg-surface-2 p-3 text-sm">
            <span lang="de" className="font-medium">{task.points[i] ?? p.point}</span>
            <span className={`ms-2 ${p.covered === 'yes' ? 'text-accent' : p.covered === 'no' ? 'text-danger' : 'text-ink-2'}`}>
              {p.covered === 'yes' ? 'covered' : p.covered === 'no' ? 'missing' : 'partly'}
            </span>
            {p.quote && <blockquote lang="de" className="mt-1 border-s-2 border-line-strong ps-2 text-ink-2">„{p.quote}“</blockquote>}
          </li>
        ))}
      </ul>
      <dl className="grid gap-2 sm:grid-cols-2">
        {fb.criteria.map((c) => (
          <div key={c.criterion} className="rounded-xl border border-line bg-surface p-3">
            <dt className="font-medium">{labels.get(c.criterion)} · <span className={RATING_TONE[c.rating]}>{c.rating}</span></dt>
            <dd className="text-sm text-ink-2">{c.comment}</dd>
          </div>
        ))}
      </dl>
      {fb.corrections.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">Corrections</h3>
          {fb.corrections.map((c, i) => (
            <div key={i} className="space-y-1 rounded-xl border border-line bg-surface p-3 text-sm">
              <p lang="de"><span className="text-danger line-through decoration-1">{c.quote}</span></p>
              <p lang="de" className="font-medium text-accent">{c.suggestion}</p>
              <p className="text-ink-2"><span className="font-medium text-ink">{c.issue.replace(/[.\s]+$/, '')}.</span> {c.explanation}</p>
            </div>
          ))}
        </div>
      )}
      {fb.provider !== 'codex' && (
        <p className="rounded-xl bg-surface-2 p-3 text-sm text-ink-2">
          Local model: it misses errors and sometimes corrects what is right. Check each point against the model answer.
        </p>
      )}
      <p className="text-xs text-ink-3">
        {fb.provider === 'codex' ? 'ChatGPT via Codex' : fb.provider}{fb.model ? ` · ${fb.model}` : ''} · {fb.latency_seconds} s
        {fb.dropped > 0 && ` · ${fb.dropped} correction${fb.dropped > 1 ? 's' : ''} removed: not quoted from your text`}
      </p>
    </div>
  )
}
