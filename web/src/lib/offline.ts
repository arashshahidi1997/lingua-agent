// The outbox: progress and answers made with no connection, kept on the tablet until the server has them
// (OFF, docs/adr/0001-offline-first.md).
//
// Card reviews (with their stage changes), lesson / quiz / practice / Lab / phrase / Wortfamilien
// completions, exam and Schreiben submissions, Use-it self-checks, new cards and activity minutes. When a
// write fails because the network is down it is stored in IndexedDB with its idempotency key (event_id, or
// the submission's own id) and the time it happened, and replayed in order when the server can be
// reached: at app start, on `online`, when the app comes back to the foreground, every 45 s while
// something waits, and from "Sync now". The server drops a replay it has already applied; a change it
// refuses (4xx) is set aside and listed in Settings → Offline instead of blocking the rest.

import { useSyncExternalStore } from 'react'
import type { Drill } from './api'
import type { CompleteRequest } from './course-api'
import { idb } from './idb'
import { newEventId } from './ids'
import { apiFetch, isNetworkError as netError, isOnline, markReachable, subscribeNet } from './net'

export type QueuedOp =
  | { type: 'lesson'; courseId: string; lessonId: string; body: CompleteRequest }
  | { type: 'quiz'; courseId: string; unitId: string; body: CompleteRequest }
  | { type: 'practice'; courseId: string; body: CompleteRequest }
  | { type: 'review'; cardId: string; rating: number; eventId: string; seconds: number; drill?: Drill }
  | { type: 'activity'; seconds: number; kind: 'story' | 'audio' | 'review' | 'other'; eventId: string }
  /**
   * Any other idempotent write. `kind` groups it for the "waiting to sync" list; `ref` lets a view find
   * its own pending item (a Schreiben task id, an exam activity id); `stamp` names the body field that
   * gets the time it happened when it is replayed (the server counts minutes and schedules from then);
   * `clock` names a body field that gets this device's clock at sending, live or replayed (the server
   * corrects the device's clock offset with it: synced settings).
   */
  | { type: 'http'; method: 'POST' | 'PUT'; path: string; body: Record<string, unknown>; kind: OpKind; label: string;
      ref?: string; stamp?: 'at' | 'reviewed_at'; clock?: 'sent_at' }

export type OpKind = 'review' | 'lesson' | 'lab' | 'exam' | 'writing' | 'card' | 'activity' | 'settings' | 'other'

export interface Entry { seq?: number; op: QueuedOp; at: number }

/** A change the server refused (4xx). `text`: a Schreiben text, kept so it can be copied, not lost. */
export interface Refused { label: string; detail: string; at: number; text?: string }

// ---- state (memory mirror of the IndexedDB outbox) ----------------------------------------------

let entries: Entry[] = []
let loaded: Promise<void> | null = null
let refused: Refused[] = []

type Listener = () => void
const listeners = new Set<Listener>()
const syncedListeners = new Set<Listener>()
const emit = () => listeners.forEach((fn) => fn())

const LEGACY_KEY = 'lingua.offlineQueue'

/** Load the outbox, moving any queue left in localStorage by an older build into IndexedDB. */
function load(): Promise<void> {
  loaded ??= (async () => {
    const stored = await idb.all<Entry>('outbox').catch(() => [] as Entry[])
    let legacy: Entry[] = []
    try {
      const raw = localStorage.getItem(LEGACY_KEY)
      const parsed: unknown = raw ? JSON.parse(raw) : []
      if (Array.isArray(parsed)) legacy = parsed as Entry[]
    } catch { /* unreadable: nothing to move */ }
    const moved: Entry[] = []
    for (const e of legacy) {
      const seq = await idb.put('outbox', { op: e.op, at: e.at })
      moved.push({ ...e, seq: typeof seq === 'number' ? seq : undefined })
    }
    if (legacy.length && (await idb.available())) localStorage.removeItem(LEGACY_KEY)
    refused = (await idb.get<Refused[]>('meta', 'refused').catch(() => undefined)) ?? []
    entries = [...stored, ...moved].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    emit()
  })()
  return loaded
}

export function subscribeQueue(fn: Listener): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Called after queued items reached the server, so views can refetch. */
export function onSynced(fn: Listener): () => void {
  syncedListeners.add(fn)
  return () => { syncedListeners.delete(fn) }
}

export const pendingCount = () => entries.length
export const pendingEntries = (): readonly Entry[] => entries
export const refusedChanges = (): readonly Refused[] => refused

export function usePendingCount(): number {
  return useSyncExternalStore(subscribeQueue, pendingCount)
}

export function usePending(): readonly Entry[] {
  return useSyncExternalStore(subscribeQueue, pendingEntries)
}

/** Card ids with a review waiting to sync (so offline review doesn't show them again). */
export function pendingReviewIds(): Set<string> {
  return new Set(entries.flatMap((e) => (e.op.type === 'review' ? [e.op.cardId] : [])))
}

/** The kind of a queued op, for the "waiting to sync" summary. */
export function kindOf(op: QueuedOp): OpKind {
  switch (op.type) {
    case 'review': return 'review'
    case 'activity': return 'activity'
    case 'http': return op.kind
    default: return 'lesson'
  }
}

/** A queued http op with this ref (e.g. a Schreiben text waiting to be submitted), newest first. */
export function pendingRef(ref: string): Entry | undefined {
  return [...entries].reverse().find((e) => e.op.type === 'http' && e.op.ref === ref)
}

async function enqueue(op: QueuedOp) {
  await load()
  const entry: Entry = { op, at: Date.now() }
  const seq = await idb.put('outbox', entry).catch(() => undefined)
  entries = [...entries, { ...entry, seq: typeof seq === 'number' ? seq : undefined }]
  emit()
}

async function remove(entry: Entry) {
  if (entry.seq !== undefined) await idb.del('outbox', entry.seq).catch(() => undefined)
  entries = entries.filter((x) => x !== entry)
  emit()
}

async function setAside(entry: Entry, detail: string) {
  const op = entry.op
  const text = op.type === 'http' && op.kind === 'writing' ? String(op.body.text ?? '') : undefined
  refused = [{ label: describe(op), detail, at: entry.at, ...(text ? { text } : {}) }, ...refused].slice(0, 20)
  await idb.put('meta', refused, 'refused').catch(() => undefined)
}

export async function clearRefused() {
  refused = []
  await idb.del('meta', 'refused').catch(() => undefined)
  emit()
}

export const isNetworkError = netError

// ---- sending -------------------------------------------------------------------------------

const iso = (ms: number) => new Date(ms).toISOString()

async function http<T>(method: string, path: string, body: unknown): Promise<T> {
  const res = await apiFetch(`/api${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* not JSON */ }
    throw new Error(`${res.status} ${detail}`)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}

/** Send an op. `at` (a replay) is the time it happened; omitted for a live call (the server uses now). */
function send(op: QueuedOp, at?: number): Promise<unknown> {
  const when = at === undefined ? {} : { at: iso(at) }
  switch (op.type) {
    case 'lesson': return http('POST', `/courses/${op.courseId}/lessons/${op.lessonId}/complete`, { ...op.body, ...when })
    case 'quiz': return http('POST', `/courses/${op.courseId}/units/${op.unitId}/quiz/complete`, { ...op.body, ...when })
    case 'practice': return http('POST', `/courses/${op.courseId}/practice/complete`, { ...op.body, ...when })
    case 'review':
      return http('POST', `/cards/${op.cardId}/review`, {
        rating: op.rating, event_id: op.eventId, seconds: op.seconds, drill: op.drill ?? null,
        ...(at === undefined ? {} : { reviewed_at: iso(at) }),
      })
    case 'activity':
      return http('POST', '/activity', { seconds: op.seconds, kind: op.kind, event_id: op.eventId, ...when })
    case 'http': {
      let body = at !== undefined && op.stamp ? { ...op.body, [op.stamp]: iso(at) } : op.body
      if (op.clock) body = { ...body, [op.clock]: Date.now() }
      return http(op.method, op.path, body)
    }
  }
}

export type Sent<T> = { queued: false; data: T } | { queued: true }

/**
 * Send now; when the network is down, queue it and resolve `{ queued: true }`. Server errors still throw.
 * Every op must be idempotent on the server (an event_id, or a submission id).
 */
export async function sendOrQueue<T>(op: QueuedOp): Promise<Sent<T>> {
  await load()
  // Keep order: older items go first. If they can't, this one waits behind them.
  if (pendingCount() > 0) {
    await flush()
    if (pendingCount() > 0) {
      await enqueue(op)
      return { queued: true }
    }
  }
  if (!isOnline() && typeof navigator !== 'undefined' && navigator.onLine === false) {
    await enqueue(op)
    return { queued: true }
  }
  try {
    return { queued: false, data: (await send(op)) as T }
  } catch (e) {
    if (!netError(e)) throw e
    await enqueue(op)
    return { queued: true }
  }
}

export function completeOp(
  src: { type: 'lesson'; courseId: string; lessonId: string } | { type: 'quiz'; courseId: string; unitId: string } | { type: 'practice'; courseId: string },
  body: Omit<CompleteRequest, 'event_id'>,
  eventId: string,
): QueuedOp {
  const b: CompleteRequest = { ...body, event_id: eventId }
  if (src.type === 'lesson') return { type: 'lesson', courseId: src.courseId, lessonId: src.lessonId, body: b }
  if (src.type === 'quiz') return { type: 'quiz', courseId: src.courseId, unitId: src.unitId, body: b }
  return { type: 'practice', courseId: src.courseId, body: b }
}

/** Time toward the daily goal outside lessons; queued like the rest when offline. Ignores a few seconds. */
export function logActivity(seconds: number, kind: 'story' | 'audio' | 'review' | 'other') {
  const s = Math.round(seconds)
  if (s < 5) return
  void sendOrQueue({ type: 'activity', seconds: Math.min(s, 4 * 60 * 60), kind, eventId: newEventId() }).catch(() => {
    // a server error on a time log isn't worth bothering the learner with
  })
}

export function describe(op: QueuedOp): string {
  switch (op.type) {
    case 'lesson': return 'Lesson finished'
    case 'quiz': return 'Unit quiz finished'
    case 'practice': return 'Practice finished'
    case 'review': return 'Card reviewed'
    case 'activity': return `${Math.round(op.seconds / 60) || 1} min of ${op.kind === 'audio' ? 'listening' : op.kind === 'story' ? 'reading' : 'study'}`
    case 'http': return op.label
  }
}

// ---- replay ------------------------------------------------------------------------------------

let flushing: Promise<void> | null = null
let lastSync: { at: number; sent: number } | null = null
export const lastSynced = () => lastSync

/** Replay queued items in order. Stops at the first network failure or 5xx; sets aside items the server refuses. */
export function flush(): Promise<void> {
  flushing ??= (async () => {
    await load()
    let sent = 0
    try {
      while (entries.length) {
        const head = entries[0]
        try {
          await send(head.op, head.at)
          sent++
        } catch (e) {
          if (netError(e)) break
          const msg = e instanceof Error ? e.message : String(e)
          // 5xx: the server is up but unwell; try again later. 4xx: it will never succeed, set it aside.
          if (/^5\d\d /.test(msg)) break
          await setAside(head, msg.replace(/^\d{3}\s+/, ''))
        }
        await remove(head)
      }
    } finally {
      flushing = null
      if (sent) {
        lastSync = { at: Date.now(), sent }
        markReachable()
        syncedListeners.forEach((fn) => fn())
        emit()
      }
    }
  })()
  return flushing
}

/** Is the server there? Used while offline to notice it coming back (no `online` event on a flaky Wi-Fi). */
async function ping(): Promise<void> {
  try {
    const res = await apiFetch('/api/health', { cache: 'no-store' })
    if (res.ok && !res.headers.get('X-Lingua-Offline')) markReachable()
  } catch { /* still away */ }
}

let started = false

/** Load the outbox and replay it at app start, when back online, in the foreground and every 45 s. */
export function startOfflineSync() {
  if (started || typeof window === 'undefined') return
  started = true
  const tick = () => {
    if (pendingCount() > 0) void flush()
    else if (!isOnline()) void ping()
  }
  void load().then(tick)
  window.addEventListener('online', () => { void flush() })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick() })
  window.setInterval(tick, 45_000)
  subscribeNet(() => { if (isOnline() && pendingCount() > 0) void flush() })
}

// ---- helpers for the API modules ------------------------------------------------------------------

/** Send an idempotent write, or queue it; offline, resolve with what the app can work out itself. */
export async function orQueue<T>(op: QueuedOp, offline: () => T | Promise<T>): Promise<T> {
  const sent = await sendOrQueue<T>(op)
  return sent.queued ? offline() : sent.data
}

/** Ask the server; with no connection, answer locally (e.g. check against the downloaded answer pack). */
export async function orLocal<T>(online: () => Promise<T>, local: () => T | Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return local()
  try {
    return await online()
  } catch (e) {
    if (!netError(e)) throw e
    return local()
  }
}

/** Score of a finished set from its results (what the server computes), for an offline finish. */
export const scoreOf = (results: { correct: boolean }[]) =>
  results.length ? results.filter((r) => r.correct).length / results.length : 1
