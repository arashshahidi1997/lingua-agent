import { BookText, Flag, MessageCircle, Lightbulb } from 'lucide-react'
import { courseApi, type Course, type GrammarTopicSummary, type UnitSummary } from '../lib/course-api'
import { useAsync } from '../lib/hooks'
import { languageName } from '../lib/rtl'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Button, Empty, ErrorNote, ExamTag, Loading, Page, ProgressLine, Toggle } from '../components/ui'
import ExamPath, { GrammarRoad, GrammarSection } from './ExamPath'
import { PhraseSetsSection } from './PhraseSet'
import { WordFamiliesSection } from './WordFamily'
import { treatFor } from '../lib/treats'
import { useCourseLook } from '../lib/look'
import { Road, type RoadStep } from '../components/Road'
import { DwNews } from '../components/DwNews'

export default function PathView() {
  const { pair, settings, update, setPair } = useSettings()
  const nav = useNav()
  const courses = useAsync(`courses|${nav.dataVersion}`, () => courseApi.courses())
  const selectable = courses.data?.filter((entry, index, entries) =>
    entries.findIndex((other) => other.target === entry.target && other.support === entry.support) === index,
  )
  const courseId = selectable?.find((c) => c.target === pair.target && c.support === pair.support)?.id ?? null
  const course = useAsync(courseId ? `${courseId}|${nav.dataVersion}` : null, () => courseApi.course(courseId!))
  // Grammar topics belong to a unit; the rest (no unit, or one not written yet) go in a Grammatik section.
  // 404 (no grammar lab for this course) just means none.
  const grammar = useAsync(course.data?.units.length || course.data?.exam ? `grammar|${courseId}|${nav.dataVersion}` : null, () => courseApi.grammarTopics(courseId!).catch(() => []))

  const c = course.data
  const unitIds = new Set(c?.units.map((u) => u.id) ?? [])
  const looseGrammar = (grammar.data ?? []).filter((g) => !g.unit || !unitIds.has(g.unit))
  return (
    <Page>
      {(selectable?.length ?? 0) > 1 && (
        <label className="mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          Course
          <select
            value={courseId ?? ''}
            onChange={(event) => {
              const selected = selectable?.find((entry) => entry.id === event.target.value)
              if (selected) setPair({ source: selected.support, support: selected.support, target: selected.target })
            }}
            className="min-h-11 max-w-full rounded-xl border border-line-strong bg-surface px-3 text-ink"
          >
            {!courseId && <option value="" disabled>Choose a course</option>}
            {selectable?.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
          </select>
        </label>
      )}
      {courses.error && <ErrorNote error={courses.error} onRetry={courses.reload} />}
      {courses.data && !courseId && <NoCourse />}
      {course.error && <ErrorNote error={course.error} onRetry={course.reload} />}
      {((!courses.data && !courses.error) || (courseId && !c && !course.error)) && <Loading />}
      {c && (
        <>
          <div className="mb-10 pt-4">
            <p className="text-[13px] uppercase tracking-[0.08em] text-ink-3">{c.level} · {languageName(c.target)}</p>
            <h1 className="mt-1 text-[1.75rem] font-semibold leading-tight tracking-tight">{c.title}</h1>
            {c.description && <p className="mt-2 text-[15px] text-ink-2">{c.description}</p>}
            {c.units.length > 0 && (
              <>
                <div className="mt-5 flex items-center gap-3">
                  <ProgressLine value={c.progress} label="Course progress" />
                  <span className="shrink-0 text-[13px] tabular-nums text-ink-3">{c.lessons_done}/{c.lessons_total}</span>
                </div>
                <div className="mt-4 max-w-md">
                  <Toggle
                    label="Fast track"
                    description="Every lesson open, straight to the questions: no introductions, no transliteration help."
                    checked={settings.fastTrack}
                    onChange={(v) => update({ fastTrack: v })}
                  />
                </div>
              </>
            )}
            {c.exam && c.units.length > 0 && (
              <button
                type="button"
                onClick={() => document.getElementById('goethe-b1')?.closest('section')?.scrollIntoView({ block: 'start' })}
                className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-accent underline underline-offset-4"
              >
                <ExamTag /> Goethe-Zertifikat B1 practice, after the units
              </button>
            )}
          </div>
          {/* Hören & Lesen for every German learner, not only exam candidates: DW's slow news. */}
          {c.target === 'de' && <div className="-mt-4 mb-10"><DwNews /></div>}
          {/* One winding road: everyday units, then grammar no unit carries yet, then the optional exam parts. */}
          <div className="space-y-6">
            {c.units.map((u, i) => (
              <UnitSection key={u.id} course={c} unit={u} index={i} startStep={stepsBefore(c, i, grammar.data ?? [])}
                grammar={(grammar.data ?? []).filter((g) => g.unit === u.id)} />
            ))}
            {looseGrammar.length > 0 && c.units.length > 0 && (
              <GrammarRoad courseId={c.id} topics={looseGrammar} startStep={stepsBefore(c, c.units.length, grammar.data ?? [])}
                milestone={c.units.length} />
            )}
          </div>
          {looseGrammar.length > 0 && c.units.length === 0 && <GrammarSection courseId={c.id} topics={looseGrammar} />}
          <div className="mt-12"><PhraseSetsSection courseId={c.id} /></div>
          <div className="mt-12"><WordFamiliesSection courseId={c.id} /></div>
          {c.exam && (
            <div className="mt-12 border-t border-line pt-8">
              <ExamPath
                key={c.id}
                courseId={c.id}
                exam={c.exam}
                startStep={stepsBefore(c, c.units.length, grammar.data ?? []) + (c.units.length && looseGrammar.length ? looseGrammar.length + 1 : 0)}
                firstTreat={c.units.length + (c.units.length && looseGrammar.length ? 1 : 0)}
              />
            </div>
          )}
        </>
      )}
    </Page>
  )
}

/** Steps on the road before unit i (lessons, story, role-play, quiz and the milestone), so the wave flows on. */
function stepsBefore(c: Course, i: number, grammar: GrammarTopicSummary[]): number {
  return c.units.slice(0, i).reduce((n, u) => n + u.lessons.length + (u.story_id ? 1 : 0) + (u.scenario_id ? 1 : 0) + 2
    + grammar.filter((g) => g.unit === u.id).length, 0)
}

function NoCourse() {
  const { pair } = useSettings()
  const nav = useNav()
  return (
    <div className="pt-6">
      <Empty
        title={`No course for ${languageName(pair.target)} yet`}
        action={<Button variant="secondary" onClick={() => { nav.setLibrarySection('add'); nav.setTab('library') }}>Add your own text</Button>}
      >
        There’s no ready-made course for this language yet. Meanwhile, any text you add in Library becomes a lesson.
      </Empty>
    </div>
  )
}

// ---- the units on the winding road (components/Road.tsx) ---------------------------------

function UnitSection({ course, unit, index, startStep, grammar }: {
  course: Course; unit: UnitSummary; index: number; startStep: number; grammar: GrammarTopicSummary[]
}) {
  const nav = useNav()
  const { settings } = useSettings()
  const look = useCourseLook()
  const fast = settings.fastTrack
  // The quiz opens as soon as the unit is reached; before its lessons are done it is a test-out.
  const testOut = unit.quiz_state === 'current' && !unit.done

  const steps: RoadStep[] = [
    ...unit.lessons.map((l): RoadStep => ({
      key: l.id,
      state: fast && l.state === 'locked' ? 'open' : l.state,
      title: l.title,
      detail: l.state === 'done' && l.best_score !== null ? `Best ${Math.round(l.best_score * 100)}%` : `${l.item_count} items`,
      onClick: () => nav.open({ kind: 'lesson-sheet', courseId: course.id, lessonId: l.id, locked: l.state === 'locked' && !fast }),
    })),
    // Grammar lab topics of this unit: open once the unit is reached.
    ...grammar.map((g): RoadStep => ({
      key: `grammar-${g.id}`,
      state: g.done ? 'done' : unit.story_unlocked || fast ? 'open' : 'locked',
      icon: g.done ? undefined : <Lightbulb size={20} />,
      title: g.title,
      detail: g.done ? 'Grammar · rule card' : 'Grammar · find the pattern',
      onClick: unit.story_unlocked || fast || g.done ? () => nav.open({ kind: 'grammar', courseId: course.id, topicId: g.id }) : undefined,
    })),
    ...(unit.story_id ? [{
      key: 'story',
      state: unit.story_unlocked ? 'open' : 'locked',
      icon: <BookText size={20} />,
      title: 'Story',
      detail: 'Read and listen',
      onClick: unit.story_unlocked ? () => nav.open({ kind: 'story', id: unit.story_id! }) : undefined,
    } as RoadStep] : []),
    ...(unit.scenario_id ? [{
      key: 'role-play',
      state: unit.scenario_unlocked ? 'open' : 'locked',
      icon: <MessageCircle size={20} />,
      title: 'Role-play',
      detail: 'Practise a conversation',
      onClick: unit.scenario_unlocked ? () => nav.open({ kind: 'talk', scenarioId: unit.scenario_id }) : undefined,
    } as RoadStep] : []),
    {
      key: 'quiz',
      state: testOut ? 'open' : unit.quiz_state,
      icon: <Flag size={20} />,
      title: testOut ? 'Test out' : 'Checkpoint quiz',
      detail:
        unit.quiz_state === 'locked' ? 'Opens when you reach this unit' :
        unit.quiz_state === 'done' ? 'Passed' :
        testOut ? 'Already know it? Passing marks the lessons done.' :
        'Pass it to finish the unit.',
      onClick: unit.quiz_state === 'locked' ? undefined : () => nav.open({
        kind: 'player',
        source: { type: 'quiz', courseId: course.id, unitId: unit.id, title: `${unit.title} · checkpoint`, testOut },
      }),
    },
  ]

  return (
    <section aria-labelledby={`unit-${unit.id}`}>
      <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-ink-3">Unit {index + 1}</p>
      <h2 id={`unit-${unit.id}`} className="mt-0.5 text-xl font-semibold tracking-tight">{unit.title}</h2>
      {unit.goal && <p className="mt-1 text-sm text-ink-2">{unit.goal}</p>}
      {unit.review === 'pending' && <p className="mt-0.5 text-[13px] text-ink-3">New unit · pending review</p>}
      <Road
        steps={steps}
        startStep={startStep}
        milestone={{
          treat: treatFor(index, look),
          earned: unit.done || unit.quiz_state === 'done',
          label: `Unit ${index + 1} milestone`,
          pending: 'after this unit',
        }}
      />
    </section>
  )
}
