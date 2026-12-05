import { Fragment, useState } from 'react'
import { Check, Lightbulb } from 'lucide-react'
import { courseApi, type ExamOverview, type ExamSignal, type GrammarTopicSummary } from '../lib/course-api'
import { errorMessage } from '../lib/hooks'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { Button, ErrorNote, ExamTag, List, Row } from '../components/ui'
import { DwNews } from '../components/DwNews'

export function SkillProfile({ signals }: { signals: ExamSignal[] }) {
  return (
    <section aria-labelledby="skill-profile">
      <h3 id="skill-profile" className="text-xl font-semibold">Skill profile</h3>
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        {signals.map((signal) => (
          <div key={signal.skill} className="rounded-2xl border border-line bg-surface p-3">
            <dt className="font-medium">{signal.label}</dt>
            <dd className="text-sm text-ink-2">
              <span className="font-medium capitalize">{signal.status}</span> · {signal.reason}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Grammar Lab topics that no unit carries yet: discover, rule, practice. */
export function GrammarSection({ courseId, topics }: { courseId: string; topics: GrammarTopicSummary[] }) {
  const nav = useNav()
  return (
    <section aria-labelledby="course-grammar">
      <h2 id="course-grammar" className="pt-3 text-xl font-semibold">Grammatik</h2>
      <p className="mt-1 mb-2 text-sm text-ink-2">Find the pattern in examples, check the rule, then practise. More topics sit in the units above.</p>
      <List>
        {topics.map((t) => (
          <Row
            key={t.id}
            icon={t.done ? <Check size={18} /> : <Lightbulb size={18} />}
            title={t.title}
            detail={`${t.status === 'draft' ? 'Draft for your review · ' : ''}${t.task_count} tasks${t.best_score !== null ? ` · best ${Math.round(t.best_score * 100)}%` : ''}`}
            onClick={() => nav.open({ kind: 'grammar', courseId, topicId: t.id })}
          />
        ))}
      </List>
    </section>
  )
}

/** The Goethe-Zertifikat B1 section: exam-format activities, kept apart from the everyday units. */
export default function ExamPath({ courseId, exam }: { courseId: string; exam: ExamOverview }) {
  const nav = useNav()
  const me = useMe()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const skip = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await courseApi.skipPlacement(courseId)
      nav.bumpData()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="goethe-b1" className="scroll-mt-20 space-y-6">
      <header>
        <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">Exam practice</p>
        <h2 id="goethe-b1" className="mt-0.5 flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
          Goethe-Zertifikat B1 <ExamTag />
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          Placement, Lesen, Hören and Schreiben in the exam format, timed, with a skill profile. Optional: skip this
          section if you are learning German for everyday life. Sprechen is in Talk.
        </p>
      </header>
      <div className="space-y-3">
        {exam.activities.length === 0 && <p className="text-sm text-ink-2">Exam activities are awaiting review.</p>}
        {exam.activities.map((activity, i) => (
          <Fragment key={activity.id}>
          {activity.kind === 'writing' && exam.activities[i - 1]?.kind !== 'writing' && (
            <h3 className="pt-3 text-xl font-semibold">Schreiben</h3>
          )}
          <article className="rounded-2xl border border-line bg-surface p-4">
            <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold"><ExamTag />{activity.title}</h3>
            <p className="mt-1 text-sm text-ink-2">{activity.description}</p>
            <p className="mt-1 text-sm text-ink-3">
              {activity.kind === 'reading' || activity.kind === 'writing' ? `${activity.minutes} min pacing target` : `About ${activity.minutes} min`}
              {activity.kind === 'placement' && exam.placement === 'completed' && ' · Completed'}
              {activity.kind === 'placement' && exam.placement === 'skipped' && ' · Skipped'}
              {activity.review === 'pending' && ' · Pending review'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => nav.open(activity.kind === 'writing'
                ? { kind: 'writing', courseId, taskId: activity.id }
                : { kind: 'exam', courseId, activityId: activity.id })}>
                {activity.kind === 'placement' && exam.placement === 'completed' ? 'Retake' : 'Start'}
              </Button>
              {activity.kind === 'placement' && exam.placement === 'available' && (
                <Button variant="ghost" onClick={() => void skip()} disabled={busy}>Skip placement</Button>
              )}
              {me?.owner && (
                <Button variant="ghost" onClick={() => nav.open(activity.kind === 'writing'
                  ? { kind: 'writing', courseId, taskId: activity.id, review: true }
                  : { kind: 'exam', courseId, activityId: activity.id, review: true })}>
                  Review content
                </Button>
              )}
            </div>
          </article>
          </Fragment>
        ))}
        <ErrorNote error={error} />
      </div>
      <DwNews />
      <a
        href="https://www.goethe.de/ins/de/de/prf/gzb1/ueb.html"
        className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-4"
      >
        Official Goethe B1 practice materials
      </a>
      <SkillProfile signals={exam.signals} />
    </section>
  )
}
