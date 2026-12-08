import { courseApi, sayOf } from '../lib/course-api'
import { useAsync } from '../lib/hooks'
import { Markdown } from '../lib/markdown'
import { dirOf } from '../lib/rtl'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Button, ErrorNote, Loading, Sheet } from '../components/ui'
import { Target } from '../components/Text'
import { PlayButton } from '../components/PlayButton'

export default function LessonSheet({ courseId, lessonId, locked }: { courseId: string; lessonId: string; locked: boolean }) {
  const nav = useNav()
  const { pair, settings } = useSettings()
  // Fast track opens every lesson and runs it as a quiz.
  const fast = settings.fastTrack
  locked = locked && !fast
  const { data, error, reload } = useAsync(`${courseId}/${lessonId}`, () => courseApi.lesson(courseId, lessonId))

  const start = () => nav.replace({
    kind: 'player',
    source: { type: 'lesson', courseId, lessonId, title: data?.title, fast },
  })

  return (
    <Sheet
      onClose={nav.close}
      label={data?.title ?? 'Lesson'}
      className="md:landscape:max-w-3xl"
      footer={
        <div className="flex items-center gap-3">
          {locked && <p className="min-w-0 flex-1 text-[13px] text-ink-3">Finish the lessons before this one to unlock it.</p>}
          {fast && <p className="min-w-0 flex-1 text-[13px] text-ink-3">Fast track: straight to the questions.</p>}
          <Button size="lg" block={!locked && !fast} disabled={locked || !data} onClick={start}>
            Start
          </Button>
        </div>
      }
    >
      {!data && !error && <Loading />}
      <ErrorNote error={error} onRetry={reload} />
      {data && (
        <div>
          <p className="text-[13px] uppercase tracking-[0.08em] text-ink-3">{data.kind}</p>
          <h2 className="mt-0.5 text-[1.4rem] font-semibold tracking-tight">{data.title}</h2>
          {data.note && <Markdown text={data.note} rtlLang={dirOf(pair.target) === 'rtl' ? pair.target : 'fa'} className="mt-3 text-[15px] leading-relaxed text-ink-2" />}

          <ul dir={dirOf(pair.target)} className="mt-6 grid border-t border-line md:landscape:grid-cols-2 md:landscape:gap-x-6">
            {data.items.map((it) => (
              <li key={it.id} className="flex items-center gap-2 border-b border-line py-2">
                <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-x-3">
                  <Target text={it.text} tr={it.tr} lang={pair.target} stack className="text-lg leading-snug" />
                  <span lang={pair.support} dir={dirOf(pair.support)} className="text-sm text-ink-2">{it.gloss}</span>
                </div>
                <PlayButton text={sayOf(it)} lang={pair.target} size="sm" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  )
}
