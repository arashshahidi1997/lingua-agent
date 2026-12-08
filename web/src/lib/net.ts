// Every API call goes through apiFetch (OFF, docs/adr/0001-offline-first.md):
//
// - The sync host: '' (default) is the origin the app was loaded from, the XPS through Tailscale Serve.
//   Another origin can be set in Settings → Offline (the server must allow it: see the ADR on CORS).
// - Reads: a JSON GET that succeeds is kept in IndexedDB; when the network is down (or the host doesn't
//   answer in time) the kept copy is served instead, marked with an `X-Lingua-Offline` header. A read
//   that was never kept fails with OfflineError ("not downloaded for offline").
// - Connection state for the UI: online / offline, from the browser and from how the last call went.

import { useSyncExternalStore } from 'react'
import { idb } from './idb'

// ---- sync host ---------------------------------------------------------------------

const HOST_KEY = 'lingua.syncHost'
export const DEFAULT_HOST_LABEL = 'https://arash-xps-13-9310.tail58953c.ts.net/'

/** '' = same origin. Otherwise an origin like https://host:port (no trailing slash). */
export function syncHost(): string {
  try {
    const raw = (localStorage.getItem(HOST_KEY) ?? '').trim().replace(/\/+$/, '')
    if (!raw) return ''
    const u = new URL(raw)
    return u.origin === window.location.origin ? '' : u.origin
  } catch {
    return ''
  }
}

export function setSyncHost(value: string) {
  const v = value.trim()
  try {
    if (!v) localStorage.removeItem(HOST_KEY)
    else localStorage.setItem(HOST_KEY, new URL(v).origin)
  } catch { /* an invalid URL is refused by the form before it gets here */ }
}

/** A path under /api (with or without the /api prefix) on the sync host. */
export function apiUrl(path: string): string {
  const p = path.startsWith('/api') ? path : `/api${path}`
  return `${syncHost()}${p}`
}

// ---- connection state ------------------------------------------------------------------

let reachable = typeof navigator === 'undefined' ? true : navigator.onLine
const netListeners = new Set<() => void>()
const emitNet = () => netListeners.forEach((fn) => fn())

function setReachable(v: boolean) {
  if (reachable === v) return
  reachable = v
  emitNet()
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => setReachable(true))
  window.addEventListener('offline', () => setReachable(false))
}

export const isOnline = () => reachable && (typeof navigator === 'undefined' || navigator.onLine)

export function subscribeNet(fn: () => void): () => void {
  netListeners.add(fn)
  return () => { netListeners.delete(fn) }
}

/** True while the app can reach its server. AI features and syncing need this. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeNet, isOnline, () => true)
}

// ---- errors ------------------------------------------------------------------------------

/** A read with no connection and no kept copy. */
export class OfflineError extends Error {
  constructor(what = 'This') {
    super(`${what} isn’t downloaded for offline use. Connect, or download the course in Settings → Offline.`)
    this.name = 'OfflineError'
  }
}

/** True when an error means "no network" rather than "the server said no". */
export function isNetworkError(e: unknown): boolean {
  if (e instanceof OfflineError) return true
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (e instanceof DOMException && (e.name === 'AbortError' || e.name === 'TimeoutError')) return true
  return e instanceof TypeError
}

// ---- the read cache ------------------------------------------------------------------------

interface Kept { data: unknown; at: number; bytes: number }

/**
 * The cache key of a GET: path + sorted query, so the same read made with its parameters in another
 * order (the app vs a download) finds one copy. Dictionary lookups drop `context` (it only refines).
 */
export function readKey(url: string): string {
  const u = new URL(url, 'http://x')
  const params = [...u.searchParams.entries()]
    .filter(([k]) => !(u.pathname === '/api/look/word' && k === 'context'))
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)))
  const q = new URLSearchParams(params).toString()
  return q ? `${u.pathname}?${q}` : u.pathname
}

const NEVER_KEEP = [/^\/api\/tts/, /\/file$/, /^\/api\/export\//, /\/audio\/[^/]+$/]

export async function keptRead<T = unknown>(path: string): Promise<T | undefined> {
  const k = await idb.get<Kept>('reads', readKey(path)).catch(() => undefined)
  return k?.data as T | undefined
}

export async function keepRead(path: string, data: unknown, bytes?: number) {
  const key = readKey(path)
  if (NEVER_KEEP.some((re) => re.test(key))) return
  const size = bytes ?? JSON.stringify(data).length
  await idb.put('reads', { data, at: Date.now(), bytes: size } satisfies Kept, key).catch(() => undefined)
}

// ---- fetch -----------------------------------------------------------------------------------

const READ_TIMEOUT_MS = 8000

function offlineResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'X-Lingua-Offline': '1' },
  })
}

/**
 * fetch() for the lingua API. `path` starts with /api. GETs fall back to the kept copy when the network
 * is down; writes go straight to the network (queueing them is lib/offline.ts's job).
 */
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase()
  const url = apiUrl(path)
  if (method !== 'GET') {
    try {
      const res = await fetch(url, init)
      setReachable(true)
      return res
    } catch (e) {
      if (isNetworkError(e)) setReachable(false)
      throw e
    }
  }
  const keepable = !NEVER_KEEP.some((re) => re.test(readKey(path)))
  if (keepable && typeof navigator !== 'undefined' && navigator.onLine === false) {
    const kept = await keptRead(path)
    if (kept !== undefined) return offlineResponse(kept)
    throw new OfflineError()
  }
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), READ_TIMEOUT_MS)
  if (init?.signal) init.signal.addEventListener('abort', () => ctrl.abort(), { once: true })
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    setReachable(true)
    if (keepable && res.ok && (res.headers.get('content-type') ?? '').includes('application/json')) {
      // Keep a copy for offline use; the caller reads the original.
      res.clone().text().then((t) => {
        try { void keepRead(path, JSON.parse(t), t.length) } catch { /* not JSON after all */ }
      }, () => undefined)
    }
    return res
  } catch (e) {
    if (init?.signal?.aborted) throw e
    if (!isNetworkError(e)) throw e
    setReachable(false)
    if (keepable) {
      const kept = await keptRead(path)
      if (kept !== undefined) return offlineResponse(kept)
      throw new OfflineError()
    }
    throw e
  } finally {
    window.clearTimeout(timer)
  }
}

/** Mark the server reachable again (a successful sync or ping). */
export const markReachable = () => setReachable(true)
