import { useState, type ReactNode } from 'react'
import { BookOpen, Check, Compass, Headphones, Lightbulb, MessageCircle, PenLine, Timer } from 'lucide-react'
import { courseApi, type ExamActivitySummary, type ExamOverview, type ExamSignal, type GrammarTopicSummary, type ScenarioSummary } from '../lib/course-api'
import { errorMessage, useAsync } from '../lib/hooks'
import { sprechenApi, type RehearsalList } from '../lib/sprechen-api'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Button, ErrorNote, ExamTag, List, Row } from '../components/ui'
import { Road, type RoadStep } from '../components/Road'
import { treatFor } from '../lib/treats'
import { useCourseLook } from '../lib/look'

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

/** The remaining Grammatik topics as a stretch of the road after the units, with a treat at its end. */
export function GrammarRoad({ courseId, topics, startStep, milestone }: {
  courseId: string; topics: GrammarTopicSummary[]; startStep: number; milestone: number
}) {
  const nav = useNav()
  const look = useCourseLook()
  const steps = topics.map((t): RoadStep => ({
    key: t.id,
    state: t.done ? 'done' : 'open',
    icon: t.done ? undefined : <Lightbulb size={20} />,
    title: t.title,
    detail: `${t.status === 'draft' ? 'Draft · ' : ''}${t.task_count} tasks${t.best_score !== null ? ` · best ${Math.round(t.best_score * 100)}%` : ''}`,
    onClick: () => nav.open({ kind: 'grammar', courseId, topicId: t.id }),
  }))
  return (
    <section aria-labelledby="course-grammar">
      <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">More grammar</p>
      <h2 id="course-grammar" className="mt-0.5 text-xl font-semibold tracking-tight">Grammatik</h2>
      <p className="mt-1 text-sm text-ink-2">Find the pattern in examples, check the rule, then practise. More topics sit in the units above.</p>
      <Road steps={steps} startStep={startStep} milestone={{
        treat: treatFor(milestone, look), earned: topics.every((t) => t.done), label: 'Grammatik milestone', pending: 'after these topics',
      }} />
    </section>
  )
}

interface ExamPart {
  key: string
  title: string
  blurb: string
  steps: RoadStep[]
  /** All of it walked at least once. */
  done: boolean
  extra?: ReactNode
}

const ICON: Record<ExamActivitySummary['kind'], ReactNode> = {
  placement: <Compass size={20} />,
  reading: <BookOpen size={20} />,
  listening: <Headphones size={20} />,
  drill: <Lightbulb size={20} />,
  writing: <PenLine size={20} />,
}

/**
 * The Goethe-Zertifikat B1 section: the exam parts as stretches of the same winding road as the units
 * (Einstufung, Lesen, Hören, Schreiben, Sprechen), a German souvenir after each part. `startStep` and
 * `firstTreat` continue the wave and the treats from the stretches above.
 */
export default function ExamPath({ courseId, exam, startStep = 0, firstTreat = 0 }: {
  courseId: string; exam: ExamOverview; startStep?: number; firstTreat?: number
}) {
  const nav = useNav()
  const me = useMe()
  const look = useCourseLook()
  const { pair } = useSettings()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // Sprechen tasks live in Talk; the road gets one step per Teil.
  const scenarios = useAsync(`scenarios|${pair.target}|${pair.support}|${nav.dataVersion}`,
    () => courseApi.scenarios(pair.target, pair.support).catch(() => [] as ScenarioSummary[]))
  // Timed rehearsals of all three Teile (SPRECH); a finished run walks every Teil.
  const rehearsals = useAsync(`sprechen|${courseId}|${nav.dataVersion}`,
    () => sprechenApi.list(courseId).catch(() => null as RehearsalList | null))
  const runs = (rehearsals.data?.rehearsals ?? []).reduce((n, r) => n + r.runs, 0)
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

  const next = exam.recommendation?.activity_id
  const step = (a: ExamActivitySummary): RoadStep => {
    const walked = (a.attempts ?? 0) > 0 || (a.kind === 'placement' && exam.placement === 'completed')
    const skipped = a.kind === 'placement' && exam.placement === 'skipped'
    return {
      key: a.id,
      state: walked || skipped ? 'done' : a.id === next ? 'current' : 'open',
      icon: walked ? undefined : ICON[a.kind],
      title: a.title,
      detail: [
        skipped ? 'Skipped' : walked && a.kind !== 'placement' ? `Done ${a.attempts}×` : null,
        a.kind === 'reading' || a.kind === 'writing' ? `${a.minutes} min` : `about ${a.minutes} min`,
        a.review === 'pending' ? 'pending review' : null,
      ].filter(Boolean).join(' · '),
      onClick: () => nav.open(a.kind === 'writing'
        ? { kind: 'writing', courseId, taskId: a.id }
        : { kind: 'exam', courseId, activityId: a.id }),
    }
  }
  const of = (pred: (a: ExamActivitySummary) => boolean) => exam.activities.filter(pred)
  const isHoeren = (a: ExamActivitySummary) => a.kind === 'listening' || (a.kind === 'drill' && a.id.startsWith('hoeren'))
  const allDone = (steps: RoadStep[]) => steps.length > 0 && steps.every((st) => st.state === 'done')

  const sprechen = (scenarios.data ?? []).filter((sc) => sc.exam && sc.course_id === courseId)
  const teile = [...new Set(sprechen.map((sc) => /Teil \d/.exec(sc.title)?.[0] ?? 'Sprechen'))]
  // A Teil is walked once one of its tasks was finished in Talk (ended after enough turns) or a rehearsal ran.
  const sprechenSteps = teile.map((teil): RoadStep => {
    const tasks = sprechen.filter((sc) => (/Teil \d/.exec(sc.title)?.[0] ?? 'Sprechen') === teil)
    const finished = tasks.reduce((n, sc) => n + (sc.finished ?? 0), 0)
    const walked = finished > 0 || runs > 0
    const next = tasks.find((sc) => !sc.finished) ?? tasks[0]
    return {
      key: `sprechen-${teil}`,
      state: walked ? 'done' : 'open',
      icon: walked ? undefined : <MessageCircle size={20} />,
      title: teil === 'Sprechen' ? 'Sprechen' : `Sprechen ${teil}`,
      detail: [`${tasks.length} task${tasks.length === 1 ? '' : 's'} in Talk`, finished ? `finished ${finished}×` : null]
        .filter(Boolean).join(' · '),
      onClick: () => nav.open({ kind: 'talk', scenarioId: next.id }),
    }
  })
  if (sprechen.length > 0 && (rehearsals.data?.rehearsals.length ?? 0) > 0) {
    sprechenSteps.push({
      key: 'sprechen-probe',
      state: runs > 0 ? 'done' : 'open',
      icon: runs > 0 ? undefined : <Timer size={20} />,
      title: 'Timed rehearsal · all three Teile',
      detail: [runs > 0 ? `Done ${runs}×` : null, '15 min preparation, about 8 min speaking'].filter(Boolean).join(' · '),
      onClick: () => nav.open({ kind: 'sprechen', courseId }),
    })
  }

  const placement = of((a) => a.kind === 'placement').map(step)
  const parts: ExamPart[] = [
    {
      key: 'einstufung', title: 'Einstufung', blurb: 'A short placement test: it fills in the skill profile below.',
      steps: placement, done: allDone(placement),
      extra: exam.placement === 'available' && (
        <Button variant="ghost" onClick={() => void skip()} disabled={busy}>Skip placement</Button>
      ),
    },
    { key: 'lesen', title: 'Lesen', blurb: 'The five Lesen parts in the exam format, timed, and drills for single parts.', steps: of((a) => a.kind === 'reading' || (a.kind === 'drill' && !isHoeren(a))).map(step), done: false },
    { key: 'hoeren', title: 'Hören', blurb: 'Listen once or twice as in the exam; the transcript comes after.', steps: of(isHoeren).map(step), done: false },
    { key: 'schreiben', title: 'Schreiben', blurb: 'Emails and a forum post, with a word count and pacing.', steps: of((a) => a.kind === 'writing').map(step), done: false },
    { key: 'sprechen', title: 'Sprechen', blurb: 'Plan together, present a topic, give feedback: with the partner in Talk (finish a task: at least four turns, then End) and in a timed rehearsal of all three Teile.', steps: sprechenSteps, done: false },
  ].filter((p) => p.steps.length > 0).map((p) => ({ ...p, done: p.done || allDone(p.steps) }))

  let at = startStep
  let treat = firstTreat
  return (
    <section aria-labelledby="goethe-b1" className="scroll-mt-20">
      <header>
        <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">Exam practice</p>
        <h2 id="goethe-b1" className="mt-0.5 flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
          Goethe-Zertifikat B1 <ExamTag />
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          The exam parts in order, in the exam format, with a German souvenir after each. Optional: skip this
          section if you are learning German for everyday life.
        </p>
        <a
          href="https://www.goethe.de/ins/de/de/prf/gzb1/ueb.html"
          className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-4"
        >
          Official Goethe B1 practice materials
        </a>
      </header>
      {exam.activities.length === 0 && <p className="mt-3 text-sm text-ink-2">Exam activities are awaiting review.</p>}
      <div className="mt-6 space-y-6">
        {parts.map((p, i) => {
          const start = at
          const kind = treatFor(treat, look)
          // The placement leads into Lesen without a souvenir of its own; every skill part ends with one.
          const withTreat = p.key !== 'einstufung'
          at += p.steps.length + (withTreat ? 1 : 0)
          if (withTreat) treat += 1
          return (
            <section key={p.key} aria-labelledby={`exam-${p.key}`}>
              <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">Exam · part {i + 1}</p>
              <h3 id={`exam-${p.key}`} className="mt-0.5 flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
                {p.title} <ExamTag />
              </h3>
              <p className="mt-1 text-sm text-ink-2">{p.blurb}</p>
              {p.extra}
              <Road
                steps={p.steps}
                startStep={start}
                milestone={withTreat ? { treat: kind, earned: p.done, label: `${p.title} souvenir`, pending: `after ${p.title}` } : undefined}
              />
            </section>
          )
        })}
        <ErrorNote error={error} />
      </div>
      <div className="mt-8"><SkillProfile signals={exam.signals} /></div>
      {me?.owner && exam.activities.length > 0 && <ReviewList courseId={courseId} activities={exam.activities} />}
    </section>
  )
}

/** Owner only: open any exam activity in review mode (approve, read the keys). */
function ReviewList({ courseId, activities }: { courseId: string; activities: ExamActivitySummary[] }) {
  const nav = useNav()
  return (
    <details className="mt-8">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-accent">Review exam content</summary>
      <List>
        {activities.map((a) => (
          <Row
            key={a.id}
            icon={a.review === 'pending' ? <PenLine size={18} /> : <Check size={18} />}
            title={a.title}
            detail={a.review === 'pending' ? 'Pending review' : 'Approved'}
            onClick={() => nav.open(a.kind === 'writing'
              ? { kind: 'writing', courseId, taskId: a.id, review: true }
              : { kind: 'exam', courseId, activityId: a.id, review: true })}
          />
        ))}
      </List>
    </details>
  )
}
