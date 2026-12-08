import { useState, useSyncExternalStore } from 'react'
import { CloudOff, RefreshCw, Wifi } from 'lucide-react'
import { courseApi, type CourseSummary } from '../lib/course-api'
import {
  cancelDownload, downloadCourse, downloadInfo, formatBytes, removeAllOffline, removeDownload, storageUse,
  useDownloadProgress, type Downloaded,
} from '../lib/download'
import { useAsync } from '../lib/hooks'
import { DEFAULT_HOST_LABEL, setSyncHost, syncHost, useOnline } from '../lib/net'
import {
  clearRefused, describe, flush, kindOf, lastSynced, refusedChanges, subscribeQueue, usePending, type OpKind,
} from '../lib/offline'
import { useSettings } from '../state/settings'
import { Button, ErrorNote, Field, ProgressLine, inputCls } from './ui'

const KIND_LABEL: Record<OpKind, [string, string]> = {
  review: ['review', 'reviews'], lesson: ['lesson', 'lessons'], lab: ['Lab set', 'Lab sets'],
  exam: ['exam answer', 'exam answers'], writing: ['Schreiben text', 'Schreiben texts'], card: ['new card', 'new cards'],
  activity: ['time log', 'time logs'], settings: ['setting', 'settings'], other: ['change', 'changes'],
}

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Settings → Offline: what waits to sync, the course downloads, storage, and the sync host. */
export function OfflineSettings() {
  return (
    <div className="space-y-6">
      <SyncStatus />
      <Downloads />
      <SyncHost />
    </div>
  )
}

function SyncStatus() {
  const online = useOnline()
  const pending = usePending()
  const refused = useSyncExternalStore(subscribeQueue, refusedChanges)
  const [syncing, setSyncing] = useState(false)
  const counts = new Map<OpKind, number>()
  for (const e of pending) counts.set(kindOf(e.op), (counts.get(kindOf(e.op)) ?? 0) + 1)
  const last = lastSynced()
  const sync = async () => { setSyncing(true); try { await flush() } finally { setSyncing(false) } }

  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="flex items-center gap-2 text-[15px] font-medium text-ink">
        {online ? <Wifi size={17} className="text-accent" aria-hidden /> : <CloudOff size={17} className="text-ink-3" aria-hidden />}
        {online ? 'Connected' : 'Offline'}
        <span className="font-normal text-ink-2">
          · {pending.length === 0 ? 'everything is synced' : `${pending.length} ${pending.length === 1 ? 'change' : 'changes'} waiting to sync`}
        </span>
      </p>
      {pending.length > 0 && (
        <p className="mt-1 text-[13.5px] text-ink-2">
          {[...counts].map(([k, n]) => `${n} ${KIND_LABEL[k][n === 1 ? 0 : 1]}`).join(' · ')} · oldest {when(pending[0].at)}
        </p>
      )}
      {last && <p className="mt-1 text-[13px] text-ink-3">Last sync {when(last.at)}: {last.sent} sent.</p>}
      {pending.length > 0 && (
        <Button className="mt-3" variant="secondary" disabled={syncing || !online} onClick={() => void sync()}>
          <RefreshCw size={15} aria-hidden className={syncing ? 'animate-spin' : ''} /> {online ? 'Sync now' : 'Syncs when you’re back online'}
        </Button>
      )}
      {pending.length > 0 && (
        <details className="mt-2 text-[13.5px] text-ink-2">
          <summary className="min-h-9 cursor-pointer py-1">Show the list</summary>
          <ul className="mt-1 space-y-0.5">
            {pending.slice(0, 50).map((e, i) => <li key={e.seq ?? i}>{when(e.at)} · {describe(e.op)}</li>)}
            {pending.length > 50 && <li>… and {pending.length - 50} more</li>}
          </ul>
        </details>
      )}
      {refused.length > 0 && (
        <div className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-[13.5px]">
          <p className="font-medium">The server didn’t accept {refused.length === 1 ? 'one change' : `${refused.length} changes`}:</p>
          <ul className="mt-1 space-y-0.5">{refused.map((r, i) => (
            <li key={i}>
              {when(r.at)} · {r.label}: {r.detail}
              {r.text && (
                <details>
                  <summary className="cursor-pointer text-accent">Your text</summary>
                  <p lang="de" className="mt-1 whitespace-pre-wrap rounded-lg bg-surface p-2 text-ink">{r.text}</p>
                </details>
              )}
            </li>
          ))}</ul>
          <button type="button" className="mt-1 text-accent underline" onClick={() => void clearRefused()}>Dismiss</button>
        </div>
      )}
    </div>
  )
}

function Downloads() {
  const { pair } = useSettings()
  const online = useOnline()
  const progress = useDownloadProgress()
  const [version, setVersion] = useState(0)
  const courses = useAsync(`offline-courses|${pair.target}|${pair.support}`, () => courseApi.courses(pair.target, pair.support))
  const usage = useAsync(`storage|${version}|${progress.phase}`, () => storageUse())
  const running = ['reading', 'answers', 'dictionary', 'audio'].includes(progress.phase)

  return (
    <div className="space-y-3">
      <p className="text-[14px] text-ink-2">
        Download a course to study on the train: lessons, Review, the Lab, phrases, Wortfamilien, stories, exam
        practice and tap-for-meaning for its words. Your answers are kept on this device and sync when you’re back.
        Talk, Explain, Tell me the story, the DW drill and model feedback need a connection.
      </p>
      {courses.error && <ErrorNote error={courses.error} onRetry={courses.reload} />}
      {(courses.data ?? []).map((c) => (
        <CourseDownload key={`${c.id}|${version}`} course={c} online={online} running={running}
          onChange={() => setVersion((v) => v + 1)} />
      ))}
      {running && (
        <div className="rounded-xl bg-surface-2 p-3" role="status" aria-live="polite">
          <p className="text-[14px] text-ink">{progress.message} {progress.total > 0 && `${progress.done} of ${progress.total}`}</p>
          <ProgressLine className="mt-2" value={progress.total ? progress.done / progress.total : 0} label="Download progress" />
          <p className="mt-1 text-[13px] text-ink-3">{formatBytes(progress.bytes)} so far</p>
          <Button className="mt-2" variant="secondary" onClick={cancelDownload}>Stop</Button>
        </div>
      )}
      {(progress.phase === 'error' || progress.phase === 'cancelled') && (
        <p className={`text-[13.5px] ${progress.phase === 'error' ? 'text-danger' : 'text-ink-2'}`}>{progress.message}</p>
      )}
      {usage.data && (
        <p className="text-[13px] text-ink-3">
          This device keeps {formatBytes(usage.data.usage)} for lingua{usage.data.quota ? ` (room for ${formatBytes(usage.data.quota)})` : ''}.
          {!usage.data.persisted && ' The browser may clear it if the tablet runs out of space: sync before deleting other apps’ data.'}
        </p>
      )}
      <button type="button" className="text-[13.5px] text-accent underline disabled:opacity-50" disabled={running}
        onClick={() => { if (window.confirm('Remove all offline copies (courses, dictionary, speech)? Changes waiting to sync are kept.')) void removeAllOffline().then(() => setVersion((v) => v + 1)) }}>
        Remove all offline copies
      </button>
    </div>
  )
}

function CourseDownload({ course, online, running, onChange }: {
  course: CourseSummary; online: boolean; running: boolean; onChange: () => void
}) {
  const info = useAsync<Downloaded | undefined>(`download|${course.id}`, () => downloadInfo(course.id))
  const d = info.data
  const go = async (withAudio: boolean) => { await downloadCourse(course.id, withAudio); onChange() }
  const textBytes = d ? d.readBytes + d.dictBytes : 0

  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <p className="text-[15px] font-medium text-ink">{course.title}</p>
      {d ? (
        <p className="mt-1 text-[13.5px] text-ink-2">
          Downloaded {when(d.at)} · {formatBytes(textBytes)} of lessons, exercises and answers
          {d.dictWords ? ` · ${d.dictWords.toLocaleString()} dictionary words` : ''}
          {d.withAudio ? ` · speech ${d.audio.toLocaleString()} clips, ${formatBytes(d.audioBytes)}` : ''}
        </p>
      ) : <p className="mt-1 text-[13.5px] text-ink-2">Not downloaded.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={running || !online} onClick={() => void go(!!d?.withAudio)}>
          {d ? 'Update offline copy' : 'Download for offline'}
        </Button>
        {d && !d.withAudio && d.audioPlanned > 0 && (
          <Button variant="secondary" disabled={running || !online} onClick={() => void go(true)}>
            Add speech · about {formatBytes(d.audioEstimate)}
          </Button>
        )}
        {d && (
          <Button variant="secondary" disabled={running} onClick={() => void removeDownload(course.id).then(onChange)}>Remove</Button>
        )}
      </div>
      {d && !d.withAudio && d.audioPlanned > 0 && (
        <p className="mt-2 text-[13px] text-ink-3">
          Without speech, words are read by the tablet’s own voice when offline. Speech is {d.audioPlanned.toLocaleString()} recordings.
        </p>
      )}
      {!online && <p className="mt-2 text-[13px] text-ink-3">Downloading needs a connection.</p>}
    </div>
  )
}

function SyncHost() {
  const [value, setValue] = useState(() => syncHost())
  const [saved, setSaved] = useState(false)
  let valid = true
  try { if (value.trim()) new URL(value.trim()) } catch { valid = false }
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2 text-[14px] text-ink-2">Sync server</summary>
      <Field label="Server address" hint={<>Empty: the address this app was opened from ({DEFAULT_HOST_LABEL}). Lessons, sync and AI all use it.</>}>
        <input className={inputCls} value={value} placeholder={window.location.origin} inputMode="url" autoCapitalize="off" spellCheck={false}
          onChange={(e) => { setValue(e.target.value); setSaved(false) }} />
      </Field>
      {!valid && <p className="text-[13px] text-danger">Enter a full address, like https://host.tailnet.ts.net</p>}
      <Button className="mt-2" variant="secondary" disabled={!valid} onClick={() => { setSyncHost(value); setSaved(true) }}>Save</Button>
      {saved && <span role="status" className="ms-3 text-[13px] text-ink-2">Saved. Reopen the app to use it.</span>}
    </details>
  )
}
