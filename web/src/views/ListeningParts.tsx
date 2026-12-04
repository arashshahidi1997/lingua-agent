// German B1 Hören: clip players with enforced play counts, and transcript review after submission.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { ExamClip, ExamQuestion, ExamSection, TranscriptLine } from '../lib/course-api'
import { errorMessage, formatTime } from '../lib/hooks'
import { Button, ErrorNote, ProgressLine } from '../components/ui'

let current: HTMLAudioElement | null = null

/** Exam player: plays from the start only, no seeking; pausing is allowed. A play counts once sound starts. */
export function ClipPlayer({ clip, src, allowed, used, disabled, onCounted }: {
  clip: ExamClip; src?: string; allowed: number; used: number; disabled?: boolean; onCounted: () => void
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const fresh = useRef(false)
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [time, setTime] = useState({ at: 0, duration: 0 })
  const [error, setError] = useState<string>()
  const left = allowed - used

  useEffect(() => () => {
    audio.current?.pause()
  }, [])

  const start = () => {
    const el = audio.current
    if (!el || left <= 0) return
    if (current && current !== el) current.pause()
    current = el
    setError(undefined)
    fresh.current = true
    el.currentTime = 0
    el.play().catch((e) => {
      fresh.current = false
      setState('idle')
      setError(`Playback failed: ${errorMessage(e)}. This play wasn’t counted.`)
    })
  }

  return (
    <div className="space-y-2">
      <audio
        ref={audio}
        src={src}
        preload="auto"
        onPlaying={() => {
          setState('playing')
          if (fresh.current) {
            fresh.current = false
            onCounted()
          }
        }}
        onPause={(e) => { if (!e.currentTarget.ended) setState('paused') }}
        onEnded={() => { setState('idle'); setTime((t) => ({ ...t, at: 0 })) }}
        onTimeUpdate={(e) => setTime({ at: e.currentTarget.currentTime, duration: e.currentTarget.duration || 0 })}
        onError={() => { setState('idle'); setError('The recording could not be played. Reload to try again.') }}
      />
      <div className="flex flex-wrap items-center gap-3">
        {state === 'idle' ? (
          <Button disabled={disabled || !src || left <= 0} onClick={start}>
            <Play size={18} aria-hidden /> {used === 0 ? 'Play' : 'Play again'}
          </Button>
        ) : (
          <Button variant="secondary" disabled={disabled} onClick={() => {
            const el = audio.current
            if (!el) return
            if (state === 'playing') el.pause()
            else {
              if (current && current !== el) current.pause()
              current = el
              void el.play()
            }
          }}>
            {state === 'playing' ? <><Pause size={18} aria-hidden /> Pause</> : <><Play size={18} aria-hidden /> Resume</>}
          </Button>
        )}
        <span className="text-sm text-ink-2" role="status">
          {left > 0 ? `${left} of ${allowed} ${allowed === 1 ? 'play' : 'plays'} left` : 'No plays left'}
          {!src && !disabled && ' · loading audio…'}
        </span>
      </div>
      {state !== 'idle' && (
        <div className="flex items-center gap-3">
          <ProgressLine className="flex-1" value={time.duration ? time.at / time.duration : 0} label={`${clip.title} progress`} />
          <span className="text-sm tabular-nums text-ink-3">{formatTime(Math.round(time.at))} / {formatTime(Math.round(time.duration))}</span>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  )
}

/** One Hören part: each clip with its context and player, followed by its questions. */
export function ListeningSection({ section, urls, plays, onCounted, disabled, renderQuestion }: {
  section: ExamSection
  urls: Record<string, string>
  plays: Record<string, number>
  onCounted: (clipId: string) => void
  disabled?: boolean
  renderQuestion: (question: ExamQuestion) => ReactNode
}) {
  const clips = section.clips ?? []
  const allowed = section.plays ?? 1
  return (
    <div className="space-y-6">
      <p className="text-sm text-ink-2">
        Read the questions first. Each recording plays {allowed === 1 ? 'once' : 'twice'}, from the start, with no skipping back.
        You can pause. You can answer while listening.
      </p>
      {clips.map((clip) => (
        <section key={clip.id} aria-label={clip.title} className="space-y-4 rounded-2xl border border-line bg-surface p-4">
          <header lang="de">
            <h2 className="font-semibold">{clip.title}</h2>
            <p className="text-ink-2">{clip.context}</p>
          </header>
          <ClipPlayer
            clip={clip}
            src={urls[clip.id]}
            allowed={allowed}
            used={plays[clip.id] ?? 0}
            disabled={disabled}
            onCounted={() => onCounted(clip.id)}
          />
          <div lang="de" className="space-y-5">
            {section.questions.filter((q) => q.clip === clip.id).map(renderQuestion)}
          </div>
        </section>
      ))}
    </div>
  )
}

function Transcript({ lines, audio, at }: { lines: TranscriptLine[]; audio: React.RefObject<HTMLAudioElement | null>; at: number }) {
  const active = lines.reduce((found, line, i) => (line.start !== null && line.start <= at ? i : found), -1)
  return (
    <ol lang="de" className="space-y-1">
      {lines.map((line, i) => (
        <li key={i}>
          <button
            type="button"
            disabled={line.start === null}
            onClick={() => {
              const el = audio.current
              if (!el || line.start === null) return
              el.currentTime = line.start
              void el.play()
            }}
            className={`w-full rounded-lg px-2 py-1.5 text-start leading-relaxed disabled:cursor-default ${i === active ? 'bg-accent-soft' : 'enabled:hover:bg-surface-2'}`}
          >
            <span className="font-medium">{line.speaker}:</span> {line.text}
          </button>
        </li>
      ))}
    </ol>
  )
}

/** After submission: free replay at normal or slower speed, and the transcript (tap a line to hear it). */
export function ClipReview({ clip, src, lines }: { clip: ExamClip; src?: string | null; lines?: TranscriptLine[] }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [rate, setRate] = useState(1)
  const [at, setAt] = useState(0)
  return (
    <details className="rounded-2xl border border-line bg-surface p-3">
      <summary className="min-h-11 cursor-pointer py-2 font-medium" lang="de">{clip.title} · Transkript</summary>
      <div className="space-y-3 pt-2">
        {src && (
          <div className="flex flex-wrap items-center gap-2">
            <audio ref={audio} src={src} controls preload="none" className="min-w-0 flex-1"
              onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => { e.currentTarget.playbackRate = rate }} />
            <Button size="sm" variant="ghost" aria-pressed={rate !== 1} onClick={() => {
              const next = rate === 1 ? 0.8 : 1
              setRate(next)
              if (audio.current) audio.current.playbackRate = next
            }}>
              <RotateCcw size={16} aria-hidden /> {rate === 1 ? 'Slower (0.8×)' : 'Normal speed'}
            </Button>
          </div>
        )}
        {lines ? <Transcript lines={lines} audio={audio} at={at} /> : <p className="text-sm text-ink-2">Loading transcript…</p>}
      </div>
    </details>
  )
}
