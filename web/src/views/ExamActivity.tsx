import { useState } from 'react'
import { Lightbulb } from 'lucide-react'
import {
  courseApi, type ExamActivity, type ExamAttempt, type ExamKey, type ExamQuestion, type ExamReview,
  type ExamSection, type ExamSubmission, type ExamTranscripts,
} from '../lib/course-api'
import { errorMessage, formatTime, isStatus, useAsync, useSecondsSince } from '../lib/hooks'
import { newEventId } from '../lib/ids'
import { useActivityClock } from '../lib/activity'
import { useNav } from '../state/nav'
import { Button, ErrorNote, Loading, Screen } from '../components/ui'
import { clearStored, useClipAudio, useStored } from '../lib/listening'
import { ClipReview, ListeningSection } from './ListeningParts'

export default function ExamActivityView({ courseId, activityId, review }: {
  courseId: string; activityId: string; review?: boolean
}) {
  const { close } = useNav()
  const { data, error, reload } = useAsync(
    `${courseId}/${activityId}/${!!review}`, () => courseApi.examActivity(courseId, activityId, review),
  )
  if (!data) {
    return (
      <Screen title={review ? 'Review content' : 'Goethe-Zertifikat B1'} onBack={close} backIcon="close">
        <div className="mx-auto max-w-3xl p-4">
          {error ? <ErrorNote error={error} onRetry={reload} /> : <Loading />}
        </div>
      </Screen>
    )
  }
  return review ? <ContentReview courseId={courseId} activity={data} /> : <Run courseId={courseId} activity={data} />
}

function SectionContent({ section }: { section: ExamSection }) {
  return (
    <div lang="de" className="space-y-3">
      {section.passages.map((passage) => (
        <article key={passage.id} className="rounded-2xl border border-line bg-surface p-4">
          <h3 className="mb-1 font-semibold">{passage.title}</h3>
          <p className="whitespace-pre-line leading-relaxed text-ink-2">{passage.text}</p>
        </article>
      ))}
    </div>
  )
}

function KeyEvidence({ question, evidence, attempt, rule }: {
  question: ExamQuestion; evidence: ExamKey; attempt?: ExamAttempt['items'][number]
  rule?: { title: string; open: () => void }   // the Grammar Lab topic behind a missed question
}) {
  const label = (id: string | null) => question.choices.find((choice) => choice.id === id)?.label
  return (
    <div className="space-y-2 rounded-xl bg-surface-2 p-3 text-sm">
      {attempt && (
        <p className={attempt.correct ? 'font-medium text-accent' : 'font-medium text-danger'}>
          {attempt.correct ? 'Correct' : attempt.selected ? <>Your answer · <span lang="de">{label(attempt.selected)}</span></> : 'Unanswered'}
        </p>
      )}
      <p className="font-medium">Answer · <span lang="de">{label(evidence.answer)}</span></p>
      <blockquote lang="de" className="border-s-2 border-accent ps-3 leading-relaxed">„{evidence.evidence}“</blockquote>
      <p className="text-ink-2">{evidence.explanation}</p>
      {rule && attempt && !attempt.correct && (
        <button type="button" onClick={rule.open}
          className="inline-flex min-h-11 items-center gap-2 font-medium text-accent underline underline-offset-4">
          <Lightbulb size={15} aria-hidden /> Rule card · {rule.title}
        </button>
      )}
    </div>
  )
}

function FeedbackSections({ courseId, activity, attempt, transcripts, audio }: {
  courseId: string; activity: ExamActivity; attempt?: ExamAttempt; transcripts?: ExamTranscripts | null; audio?: Record<string, string>
}) {
  const nav = useNav()
  const results = new Map(attempt?.items.map((item) => [item.question_id, item]))
  // Titles of the Grammar Lab topics this learner may open; only needed once there are misses to link.
  const missed = attempt?.items.some((item) => !item.correct && item.grammar) ?? false
  const topics = useAsync(missed ? `grammar|${courseId}` : null, () => courseApi.grammarTopics(courseId).catch(() => []))
  const ruleFor = (id?: string | null) => {
    const topic = id ? topics.data?.find((t) => t.id === id) : undefined
    return topic && { title: topic.title, open: () => nav.open({ kind: 'grammar', courseId, topicId: topic.id }) }
  }
  return (
    <div className="space-y-6">
      {activity.sections.map((section) => (
        <section key={section.id} className="space-y-3">
          <h2 lang="de" className="text-lg font-semibold">
            {section.title}
            {attempt && <span className="ms-2 text-sm text-ink-3">{section.questions.filter((q) => results.get(q.id)?.correct).length}/{section.questions.length}</span>}
          </h2>
          {(!attempt || section.passages.length > 0) && (
            <details open={!attempt}>
              <summary className="min-h-11 cursor-pointer py-3 text-sm text-ink-2">{attempt ? 'Show passage' : 'Passages and instructions'}</summary>
              <p lang="de" className="mb-3 text-sm text-ink-2">{section.instructions}</p>
              <SectionContent section={section} />
            </details>
          )}
          {section.questions.map((question, index) => {
            const item = results.get(question.id)
            const evidence = item ?? activity.keys?.[question.id]
            const clip = question.clip !== section.questions[index - 1]?.clip
              ? section.clips?.find((c) => c.id === question.clip) : undefined
            return evidence && (
              <div key={question.id} className="space-y-2">
                {clip && <ClipReview clip={clip} src={audio?.[clip.id] ?? clip.audio_url} lines={transcripts?.[clip.id]} />}
                <h3 lang="de" className="font-medium">{question.prompt}</h3>
                {!attempt && (
                  <ul lang="de" className="list-disc space-y-0.5 ps-5 text-sm text-ink-2">
                    {question.choices.map((choice) => <li key={choice.id}>{choice.label}</li>)}
                  </ul>
                )}
                <KeyEvidence question={question} evidence={evidence} attempt={item} rule={ruleFor(item?.grammar)} />
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}

function ContentReview({ courseId, activity }: { courseId: string; activity: ExamActivity }) {
  const nav = useNav()
  const [status, setStatus] = useState(activity.review)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const changeReview = async (review: ExamReview) => {
    setError(undefined)
    setBusy(true)
    try {
      await courseApi.setExamReview(courseId, activity.id, activity.version, review)
      setStatus(review)
      nav.bumpData()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen title={activity.title} onBack={nav.close} backIcon="close">
      <div className="mx-auto max-w-3xl space-y-5 p-4 pb-8">
        <p role="status" className="text-sm text-ink-2">{status === 'pending' ? 'Pending review' : 'Approved for everyone'}</p>
        <FeedbackSections courseId={courseId} activity={activity} transcripts={activity.transcripts} />
        <ErrorNote error={error} />
        <Button
          disabled={busy}
          variant={status === 'pending' ? 'primary' : 'secondary'}
          onClick={() => void changeReview(status === 'pending' ? 'approved' : 'pending')}
        >
          {status === 'pending' ? 'Approve activity for everyone' : 'Return to pending review'}
        </Button>
        <p className="text-sm text-ink-2">Approval covers every passage, question and key in this revision.</p>
      </div>
    </Screen>
  )
}

function Run({ courseId, activity }: { courseId: string; activity: ExamActivity }) {
  const nav = useNav()
  const clock = useActivityClock('other')
  // Hören: answers and play counts survive a reload, so a reload can't buy extra plays or lose work.
  const clips = activity.sections.flatMap((s) => s.clips ?? [])
  const listening = clips.length > 0
  const draft = listening ? `lingua.exam-draft.${courseId}.${activity.id}.${activity.version}` : null
  const [started, setStarted] = useStored<number | null>(draft && `${draft}.started`, null)
  const [sectionIndex, setSectionIndex] = useStored(draft && `${draft}.section`, 0)
  const [answers, setAnswers] = useStored<Record<string, string>>(draft && `${draft}.answers`, {})
  const [plays, setPlays] = useStored<Record<string, number>>(draft && `${draft}.plays`, {})
  const [submission, setSubmission] = useState<ExamSubmission>()
  const [result, setResult] = useState<ExamAttempt>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const audio = useClipAudio(clips, listening)
  const { data: transcripts } = useAsync(
    result && listening ? `${courseId}/${activity.id}/transcripts` : null,
    () => courseApi.examTranscripts(courseId, activity.id),
  )
  const elapsed = useSecondsSince(activity.kind === 'reading' && !submission ? started : null)
  const remaining = activity.minutes * 60 - (submission?.elapsed_seconds ?? elapsed)
  const total = activity.sections.reduce((sum, section) => sum + section.questions.length, 0)
  const answered = Object.keys(answers).length
  const section = activity.sections[sectionIndex]
  const last = sectionIndex === activity.sections.length - 1
  const matching = section.format === 'matching'

  const submit = async () => {
    if (started === null || busy) return
    const body = submission ?? {
      id: newEventId(), version: activity.version,
      elapsed_seconds: Math.max(0, Math.round((Date.now() - started) / 1000)), answers,
      ...(listening ? { plays } : {}),
    }
    clock.stop()
    setSubmission(body)
    setBusy(true)
    setError(undefined)
    try {
      setResult(await courseApi.submitExam(courseId, activity.id, body, activity.kind === 'reading' ? activity.minutes : undefined))
      clearStored(...['started', 'section', 'answers', 'plays'].map((k) => draft && `${draft}.${k}`))
      nav.bumpData()
    } catch (e) {
      if (isStatus(e, 422)) {
        setSubmission(undefined)
        clock.start()
      }
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (result) {
    return (
      <Screen key="result" title={activity.title} onBack={nav.close} backIcon="close">
        <div className="mx-auto max-w-3xl space-y-6 p-4 pb-8">
          <div>
            {result.unmarked
              ? <h1 className="text-2xl font-semibold">Answers saved</h1>
              : <h1 className="text-2xl font-semibold">{result.items.filter((item) => item.correct).length} of {total} correct</h1>}
            {result.offline && (
              <p role="status" className="mt-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
                {result.unmarked
                  ? 'No connection, and this activity isn’t in the downloaded course: your answers are kept on this tablet and marked when they sync.'
                  : 'Marked on this tablet (no connection). Your answers are sent when you’re back online.'}
              </p>
            )}
            {result.pacing_seconds !== null && (
              <p className="mt-1 text-sm text-ink-2">{formatTime(result.elapsed_seconds)} elapsed · {formatTime(result.pacing_seconds)} pacing target</p>
            )}
          </div>
          <FeedbackSections courseId={courseId} activity={activity} attempt={result} transcripts={transcripts} audio={audio.urls} />
          <Button onClick={() => { nav.setTab('today'); nav.close() }}>Go to Today</Button>
        </div>
      </Screen>
    )
  }

  if (started === null) {
    return (
      <Screen title={activity.title} onBack={nav.close} backIcon="close">
        <div className="mx-auto max-w-3xl space-y-4 p-4">
          <h1 className="text-2xl font-semibold">{activity.title}</h1>
          <p className="text-ink-2">{activity.description}</p>
          <p className="text-sm text-ink-2">
            {activity.kind === 'reading'
              ? `${activity.minutes} min pacing target. You can keep working when the timer runs out.`
              : `About ${activity.minutes} min · ${total} questions`}
          </p>
          {listening && (
            <div className="space-y-2 text-sm text-ink-2">
              <p>Play limits are as in the exam: you can’t replay beyond them, even after a reload. Use headphones if you can. Transcripts and free replay open after you submit.</p>
              <p role="status">{audio.ready ? 'Audio ready, also offline.' : `Loading audio… ${audio.loaded}/${audio.total}`}</p>
              <ErrorNote error={audio.error} onRetry={audio.retry} />
            </div>
          )}
          <Button disabled={listening && !audio.ready} onClick={() => { clock.start(); setStarted(Date.now()) }}>Begin</Button>
        </div>
      </Screen>
    )
  }

  const renderQuestion = (question: ExamQuestion) => (
    <fieldset key={question.id} disabled={!!submission}>
      <legend className="mb-2 font-semibold">{question.prompt}</legend>
      <div className="grid gap-2">
        {question.choices.map((choice) => {
          const used = matching && section.questions.some((other) =>
            other.id !== question.id && answers[other.id] === choice.id,
          )
          return (
            <label key={choice.id} className="flex min-h-11 items-center gap-3 rounded-xl border border-line-strong bg-surface px-3 py-2 has-checked:border-accent has-checked:bg-accent-soft has-disabled:opacity-55">
              <input
                type="radio"
                name={question.id}
                value={choice.id}
                checked={answers[question.id] === choice.id}
                onChange={() => setAnswers((current) => ({ ...current, [question.id]: choice.id }))}
                disabled={used}
                className="size-4 shrink-0 accent-accent"
              />
              {choice.label}
            </label>
          )
        })}
        {matching && answers[question.id] && (
          <Button className="justify-self-start" variant="ghost" lang="de" onClick={() => setAnswers((current) => {
            const next = { ...current }
            delete next[question.id]
            return next
          })}>Auswahl löschen</Button>
        )}
      </div>
    </fieldset>
  )

  return (
    <Screen
      key={section.id}
      title={activity.title}
      onBack={nav.close}
      backIcon="close"
      actions={activity.kind === 'reading' && (
        <span className="shrink-0 rounded-lg bg-surface-2 px-2 py-1 text-sm tabular-nums text-ink-2">
          {remaining > 0 ? `${formatTime(remaining)} left` : `${formatTime(-remaining)} over`}
        </span>
      )}
      footer={
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2">
          <span className="text-sm text-ink-3" role="status">{answered}/{total} answered</span>
          <div className="flex flex-wrap gap-2">
            {sectionIndex > 0 && (
              <Button variant="secondary" disabled={busy} onClick={() => setSectionIndex(sectionIndex - 1)}>Previous section</Button>
            )}
            {last ? (
              <Button disabled={busy || (activity.kind === 'placement' && answered < total)} onClick={() => void submit()}>
                {busy ? 'Submitting…' : submission ? 'Retry submission' : 'Submit answers'}
              </Button>
            ) : (
              <Button onClick={() => setSectionIndex(sectionIndex + 1)}>Next section</Button>
            )}
          </div>
          {last && !busy && (error || answered < total) && (
            <div className="w-full">
              <ErrorNote error={error} />
              {!error && <p className="text-sm text-ink-2">
                {activity.kind === 'placement' ? 'Answer every question to see your placement.' : 'Unanswered questions count as incorrect.'}
              </p>}
            </div>
          )}
        </div>
      }
    >
      {/* Exam conditions: no reading help until the answers are in. */}
      <div data-lookup="off" className="mx-auto max-w-5xl space-y-4 px-4 py-5">
        <header lang="de">
          <h1 className="text-2xl font-semibold">{section.title}</h1>
          <p className="mt-1 text-ink-2">{section.instructions}</p>
        </header>
        {(section.clips?.length ?? 0) > 0 ? (
          <ListeningSection
            section={section}
            urls={audio.urls}
            plays={plays}
            onCounted={(clipId) => setPlays((current) => ({ ...current, [clipId]: (current[clipId] ?? 0) + 1 }))}
            disabled={!!submission}
            renderQuestion={renderQuestion}
          />
        ) : <div className={section.passages.length ? 'grid gap-5 min-[720px]:grid-cols-2 min-[720px]:items-start' : ''}>
          {section.passages.length > 0 && (
            <div className="min-[720px]:sticky min-[720px]:top-2 min-[720px]:max-h-[calc(100dvh-13rem)] min-[720px]:overflow-y-auto min-[720px]:pe-2">
              <SectionContent section={section} />
            </div>
          )}
          <div lang="de" className="space-y-5">
            {section.questions.map(renderQuestion)}
          </div>
        </div>}
      </div>
    </Screen>
  )
}
