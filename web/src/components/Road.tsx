// The winding road on the Path: steps on a gentle sine wave down the column, a treat at the end of each
// stretch. Used by the units (views/Path.tsx) and the German exam parts (views/ExamPath.tsx); each stretch
// passes `startStep` (the places on the road above it: steps plus one per milestone) so the wave flows on. The road is solid as far as the learner has
// come, dotted beyond.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Lock, Play } from 'lucide-react'
import type { LessonState } from '../lib/course-api'
import { TREATS, type TreatKind } from '../lib/treats'
import { Target } from './Text'
import { Treat } from './Treats'

const ROW = 112          // vertical distance between steps
const NODE = 56          // step circle
const STEP_ANGLE = Math.PI / 2.6

export interface RoadStep {
  key: string
  state: LessonState | 'open'
  title: string
  detail?: string
  icon?: ReactNode
  onClick?: () => void
}

export interface RoadMilestone {
  treat: TreatKind
  earned: boolean
  /** Start of the accessible name, e.g. "Unit 2 milestone". */
  label: string
  /** Shown under the treat until it is earned, e.g. "after this unit". */
  pending: string
}

/** Width of an element, kept current. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(340)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setW(el.clientWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

export function Road({ steps, startStep, milestone, className = 'mt-6' }: {
  steps: RoadStep[]; startStep: number; milestone?: RoadMilestone; className?: string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()

  // Positions: a gentle wave across the column, continuing from the stretch above so the road flows on.
  const amp = Math.max(0, Math.min(width / 2 - 92, 120))
  const xAt = (i: number) => width / 2 + amp * Math.sin((startStep + i) * STEP_ANGLE)
  const points = steps.map((_, i) => ({ x: xAt(i), y: NODE / 2 + i * ROW }))
  const end = milestone ? { x: xAt(steps.length), y: NODE / 2 + steps.length * ROW + 8 } : null
  const height = end ? end.y + 96 : NODE / 2 + (steps.length - 1) * ROW + 72

  // A segment is solid when the place it leads to has been reached (done, up next, or the earned treat).
  const reached = steps.reduce((acc, st, i) => (st.state === 'done' || st.state === 'current' ? i : acc), -1)
  const all = end ? [...points, end] : points
  const lastReached = end && milestone?.earned ? all.length - 1 : reached
  const seg = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    `M${a.x} ${a.y} C${a.x} ${a.y + ROW * 0.55} ${b.x} ${b.y - ROW * 0.55} ${b.x} ${b.y}`
  const treat = milestone ? TREATS[milestone.treat] : null

  return (
    <div ref={ref} className={`relative ${className}`} style={{ height }}>
      <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden="true">
        {all.slice(1).map((b, i) => {
          const done = i + 1 <= lastReached
          return (
            <path
              key={i}
              d={seg(all[i], b)}
              fill="none"
              strokeLinecap="round"
              style={{ stroke: done ? 'var(--road)' : 'var(--line-strong, #c9c3b8)' }}
              strokeWidth={done ? 6 : 3}
              strokeDasharray={done ? undefined : '1 9'}
              opacity={done ? 0.45 : 1}
            />
          )
        })}
      </svg>

      <ol className="absolute inset-0">
        {steps.map((st, i) => (
          <RoadNode key={st.key} step={st} x={points[i].x} y={points[i].y} />
        ))}
      </ol>

      {end && milestone && treat && (
        <figure
          className="absolute flex w-40 -translate-x-1/2 flex-col items-center text-center"
          style={{ left: end.x, top: end.y - 34 }}
          role="img"
          aria-label={`${milestone.label}: ${treat.gloss}${milestone.earned ? ', reached' : ', not reached yet'}`}
        >
          <Treat kind={milestone.treat} earned={milestone.earned} size={68} />
          <figcaption className={`mt-0.5 rounded-lg bg-canvas/90 px-2 py-0.5 leading-tight ${milestone.earned ? 'text-ink' : 'text-ink-3'}`}>
            <Target text={treat.text} tr={treat.tr} lang={treat.lang} stack className="text-[15px]" />
            <span className="block text-[12px] text-ink-3">{milestone.earned ? treat.gloss : `${treat.gloss} · ${milestone.pending}`}</span>
          </figcaption>
        </figure>
      )}
    </div>
  )
}

function RoadNode({ step, x, y }: { step: RoadStep; x: number; y: number }) {
  const { state, title, detail, icon, onClick } = step
  const circle = {
    done: 'bg-accent-soft text-accent',
    current: 'bg-accent text-accent-ink ring-[6px] ring-accent-soft',
    open: 'border-2 border-line-strong bg-surface text-ink-2',
    locked: 'border border-line bg-surface-2 text-ink-3',
  }[state]
  const glyph =
    state === 'done' && !icon ? <Check size={22} strokeWidth={2.25} /> :
    state === 'current' && !icon ? <Play size={20} fill="currentColor" className="ms-0.5" /> :
    state === 'locked' && !icon ? <Lock size={18} /> :
    icon ?? <Play size={20} />
  const muted = state === 'locked'
  const stateLabel = { done: 'done', current: 'up next', open: 'available', locked: 'locked' }[state]

  return (
    <li className="absolute w-44 -translate-x-1/2" style={{ left: x, top: y - NODE / 2 }}>
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick}
        aria-label={`${title}, ${stateLabel}`}
        className="group flex w-full flex-col items-center gap-1.5 rounded-2xl text-center disabled:cursor-default"
      >
        <span
          className={`flex shrink-0 items-center justify-center rounded-full transition-transform group-enabled:group-hover:scale-105 ${circle}`}
          style={{ width: NODE, height: NODE }}
        >
          {glyph}
        </span>
        <span className="block max-w-full rounded-lg bg-canvas/90 px-2 py-0.5">
          <span className={`line-clamp-2 block text-[14px] leading-tight ${muted ? 'text-ink-3' : state === 'current' ? 'font-medium text-ink' : 'text-ink'}`}>{title}</span>
          {detail && <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-ink-3">{detail}</span>}
        </span>
      </button>
    </li>
  )
}
