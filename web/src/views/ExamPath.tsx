import { Fragment, useState } from 'react'
import { courseApi, type ExamOverview, type ExamSignal } from '../lib/course-api'
import { errorMessage } from '../lib/hooks'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { Button, ErrorNote } from '../components/ui'

export function SkillProfile({ signals }: { signals: ExamSignal[] }) {
  return (
    <section aria-labelledby="skill-profile">
      <h2 id="skill-profile" className="text-xl font-semibold">Skill profile</h2>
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
    <div className="space-y-6">
      <section aria-label="German B1 activities" className="space-y-3">
        {exam.activities.length === 0 && <p className="text-sm text-ink-2">German B1 activities are awaiting review.</p>}
        {exam.activities.map((activity, i) => (
          <Fragment key={activity.id}>
          {activity.kind === 'writing' && exam.activities[i - 1]?.kind !== 'writing' && (
            <h2 className="pt-3 text-xl font-semibold">Schreiben</h2>
          )}
          <article className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="text-lg font-semibold">{activity.title}</h2>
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
      </section>
      <a
        href="https://www.goethe.de/ins/de/de/prf/gzb1/ueb.html"
        className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-4"
      >
        Official Goethe B1 practice materials
      </a>
      <SkillProfile signals={exam.signals} />
    </div>
  )
}
