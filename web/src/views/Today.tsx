import { BarChart3, BookText, Flag, Layers, Lightbulb, MessageCircle, PenLine, Play, Plus, Sparkles } from 'lucide-react'
import { courseApi } from '../lib/course-api'
import { STAGES, STAGE_INFO, stagesApi } from '../lib/stages-api'
import { useAsync } from '../lib/hooks'
import { languageName } from '../lib/rtl'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Button, Empty, ErrorNote, ExamTag, List, Loading, Page, ProgressLine, Row } from '../components/ui'
import { Target } from '../components/Text'
import { CourseBand } from '../components/CourseBorder'
import { useCourseLook } from '../lib/look'

function greeting(d: Date): string {
  const h = d.getHours()
  if (h < 5) return 'Good evening'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

/** The same greeting in German, under the English one, on the German course. */
function germanGreeting(d: Date): string {
  const h = d.getHours()
  if (h < 5) return 'Gute Nacht'
  if (h < 11) return 'Guten Morgen'
  if (h < 18) return 'Guten Tag'
  return 'Guten Abend'
}

export default function Today() {
  const { pair, settings } = useSettings()
  const nav = useNav()
  const { data, error, loading, reload } = useAsync(
    `${pair.target}|${pair.support}|${nav.dataVersion}`,
    () => courseApi.today(pair.target, pair.support),
  )

  // Stages: the due mix for the review row, and today's one "use it" word. Neither blocks Today.
  const stageData = useAsync(`today-stages|${pair.target}|${nav.dataVersion}`, async () => {
    const [counts, useIt] = await Promise.all([stagesApi.counts(pair.target), stagesApi.useIt(pair.target)])
    return { counts, useIt }
  })
  const dueMix = stageData.data
    ? STAGES.filter((st) => stageData.data!.counts.due[st] > 0)
      .map((st) => `${stageData.data!.counts.due[st]} ${STAGE_INFO[st].label.toLowerCase()}`).join(' · ')
    : ''
  const useIt = stageData.data?.useIt
  const useItRow = useIt && (useIt.card || useIt.done) ? (
    <Row
      icon={<PenLine size={18} />}
      title={useIt.card
        ? <>Use it · <span lang={useIt.card.target_language}>{useIt.card.target ?? useIt.card.back}</span></>
        : 'Use it · done for today'}
      detail={useIt.card ? `Write a sentence with “${useIt.card.meaning ?? useIt.card.front}” to make it active` : 'A new word tomorrow'}
      onClick={useIt.card ? () => nav.open({ kind: 'use-it' }) : undefined}
      disabled={!useIt.card}
    />
  ) : null

  const look = useCourseLook()
  const recommendation = data?.exam?.recommendation
  // A course with units leads with its next lesson; exam practice (Goethe B1) then sits in a labelled row.
  const examOnly = !!data?.exam && (data?.course?.lessons_total ?? 0) === 0
  const openRecommendation = () => recommendation && nav.open(recommendation.kind === 'writing'
    ? { kind: 'writing', courseId: data!.course!.id, taskId: recommendation.activity_id }
    : { kind: 'exam', courseId: data!.course!.id, activityId: recommendation.activity_id })
  const now = new Date()
  const day = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <Page>
      <CourseBand className="lg:hidden" />
      <div className="mb-8 pt-4">
        <p className="text-sm text-ink-3">{day}</p>
        <h1 className="mt-1 text-[1.75rem] font-semibold tracking-tight">{greeting(now)}</h1>
        {look === 'de' && <p lang="de" className="mt-0.5 font-serif text-[15px] italic text-ink-3">{germanGreeting(now)}</p>}
      </div>

      {loading && !data && <Loading />}
      {error && !data && (
        error.startsWith('404') ? <NoCourse /> : <ErrorNote error={error} onRetry={reload} />
      )}

      {data && !data.course && <NoCourse />}

      {data?.course && (
        <div className="space-y-8">
          {examOnly ? (
            recommendation ? (
              <button
                type="button"
                onClick={openRecommendation}
                className="flex w-full items-center gap-4 rounded-3xl bg-accent p-5 text-start text-accent-ink hover:bg-accent-strong sm:p-6"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] opacity-80">Continue · Goethe-Zertifikat B1</span>
                  <span className="mt-1 block text-xl font-semibold">{recommendation.title}</span>
                  <span className="mt-2 block text-sm opacity-90">{recommendation.reason}</span>
                </span>
                <Play size={22} fill="currentColor" aria-hidden />
              </button>
            ) : <p className="text-sm text-ink-2">Exam activities are awaiting review.</p>
          ) : data.next_lesson ? (
            <button
              type="button"
              // Through the lesson sheet: its note (grammar, culture) comes before the exercises.
              onClick={() => nav.open({
                kind: 'lesson-sheet', courseId: data.course!.id, lessonId: data.next_lesson!.lesson_id, locked: false,
              })}
              className="group flex w-full items-center gap-4 rounded-3xl bg-accent p-5 text-start text-accent-ink transition-colors hover:bg-accent-strong sm:p-6"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] opacity-80">Continue · {data.next_lesson.unit_title}</span>
                <span className="mt-1 block text-xl font-semibold leading-snug">{data.next_lesson.title}</span>
                <span className="mt-2 block text-[13px] opacity-80">{data.course.title}</span>
              </span>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-ink/15">
                <Play size={22} fill="currentColor" className="ms-0.5" aria-hidden />
              </span>
            </button>
          ) : (
            <div className="rounded-3xl border border-line bg-surface p-6">
              <p className="text-[13px] text-ink-3">{data.course.title}</p>
              <p className="mt-1 text-lg font-medium">You’ve finished every lesson in this course.</p>
              <p className="mt-1 text-sm text-ink-2">A little practice keeps it fresh.</p>
              <Button className="mt-4" onClick={() => nav.open({ kind: 'player', source: { type: 'practice', courseId: data.course!.id } })}>
                Practice
              </Button>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-baseline justify-between text-[13px] text-ink-3">
              <span>Daily goal</span>
              <span>
                {Math.min(Math.round(data.minutes_today), settings.dailyGoal)} of {settings.dailyGoal} min
                {settings.showStreak && data.streak_days > 0 && (
                  <> · {data.streak_days} day{data.streak_days === 1 ? '' : 's'} in a row</>
                )}
              </span>
            </div>
            <ProgressLine value={data.minutes_today / settings.dailyGoal} label="Daily goal" />
          </div>

          {data.exam?.grammar && data.exam.grammar.length > 0 && (
            <div>
              <p className="mb-1 text-[13px] text-ink-3">The rule behind your latest mistakes</p>
              <List>
                {data.exam.grammar.slice(0, 2).map((g) => (
                  <Row key={g.id} icon={<Lightbulb size={18} />} title={g.title} detail="Grammar lab · rule card and practice"
                    onClick={() => nav.open({ kind: 'grammar', courseId: data.course!.id, topicId: g.id })} />
                ))}
              </List>
            </div>
          )}

          {!examOnly && recommendation && (
            <div>
              <p className="mb-1 text-[13px] text-ink-3">Exam practice · optional</p>
              <List>
                <Row
                  icon={<Flag size={18} />}
                  title={<><ExamTag className="me-1.5" />{recommendation.title}</>}
                  detail={recommendation.reason}
                  onClick={openRecommendation}
                />
              </List>
            </div>
          )}

          {/* Exam-only courses have no lesson list; cards (e.g. words looked up while reading) still need a way in. */}
          {examOnly && (data.due_count > 0 || useItRow) && (
            <List>
              {data.due_count > 0 && <Row
                icon={<Layers size={18} />}
                title={`${data.due_count} word${data.due_count === 1 ? '' : 's'} to review`}
                detail={dueMix || 'Words and phrases you looked up while reading'}
                onClick={() => nav.open({ kind: 'review' })}
              />}
              {useItRow}
            </List>
          )}

          {!examOnly && <List>
            {data.checkpoint && (
              <Row
                icon={<Flag size={18} />}
                title={`Checkpoint · ${data.checkpoint.unit_title}`}
                detail="The lessons are done. Pass the quiz to finish the unit."
                onClick={() => nav.open({
                  kind: 'player',
                  source: { type: 'quiz', courseId: data.course!.id, unitId: data.checkpoint!.unit_id, title: data.checkpoint!.unit_title },
                })}
              />
            )}
            {data.due_count > 0 ? (
              <Row
                icon={<Layers size={18} />}
                title={`${data.due_count} word${data.due_count === 1 ? '' : 's'} to review`}
                detail={dueMix || 'Flashcards, a few minutes'}
                onClick={() => nav.open({ kind: 'review' })}
              />
            ) : (
              <Row icon={<Layers size={18} />} title="No words due" detail={`${data.learned_count} learned so far`} />
            )}
            {useItRow}
            <Row
              icon={<Sparkles size={18} />}
              title="Practice"
              detail={data.learned_count === 0 ? 'After your first lesson' : 'Mixed exercises from what you’ve learned'}
              onClick={() => nav.open({ kind: 'player', source: { type: 'practice', courseId: data.course!.id } })}
              disabled={data.learned_count === 0}
            />
            {data.story && (
              <Row
                icon={<BookText size={18} />}
                title={<>Story · <Target text={data.story.title} lang={pair.target} /></>}
                detail={data.story.title_gloss}
                onClick={() => nav.open({ kind: 'story', id: data.story!.id })}
              />
            )}
            {data.scenario && (
              <Row
                icon={<MessageCircle size={18} />}
                title={`Talk · ${data.scenario.title}`}
                detail={data.scenario.goal}
                onClick={() => nav.open({ kind: 'talk', scenarioId: data.scenario!.id })}
              />
            )}
          </List>}

          <List>
            <Row
              icon={<BarChart3 size={18} />}
              title="Stats · where you stand"
              detail={data.exam ? 'Words by stage, vocabulary estimate, skills against the B1 pass mark' : 'Words by stage and skills'}
              onClick={() => nav.open({ kind: 'stats' })}
            />
          </List>
        </div>
      )}
    </Page>
  )
}

function NoCourse() {
  const { pair } = useSettings()
  const nav = useNav()
  return (
    <Empty
      title={`There’s no course for ${languageName(pair.source)} → ${languageName(pair.target)} yet`}
      action={
        <Button variant="secondary" onClick={() => { nav.setLibrarySection('add'); nav.setTab('library') }}>
          <Plus size={18} aria-hidden /> Add your own text
        </Button>
      }
    >
      You can still learn from your own material: paste a text in Library and it becomes a lesson.
    </Empty>
  )
}
