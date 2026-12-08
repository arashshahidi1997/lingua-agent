import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { apiFetch } from '../lib/net'
import { sendOrQueue } from '../lib/offline'
import { SYNCED_KEYS, canon, mergeOnLoad, type Prefs } from '../lib/prefs-merge'
import { configureSpeech } from '../lib/speech'
import {
  DEFAULT_PAIR, DEFAULT_SETTINGS, SettingsContext, loadJson, samePair, saveJson,
  type Pair, type Settings,
} from './settings'

// Settings follow the learner to every device they sign in on (PREFS, docs/adr/0002-synced-settings.md).
// The server keeps them per learner; localStorage keeps this device's copy, so the app starts with them and
// works offline. A change is stamped with its time per setting and sent through the offline outbox; on start
// and whenever the app comes back to the foreground the server's copy is merged in, last write wins per key.

const K_SETTINGS = 'lingua.settings'
const K_PAIR = 'lingua.pair'
const K_RECENT = 'lingua.recentPairs'
const K_STAMPS = 'lingua.prefStamps'

type All = Settings & { pair: Pair; recentPairs: Pair[] }
type Values = Record<string, unknown>

const DEFAULTS: All = { ...DEFAULT_SETTINGS, pair: DEFAULT_PAIR, recentPairs: [] }

function loadLocal(): All {
  const recent = loadJson<Pair[]>(K_RECENT, [])
  return {
    ...loadJson(K_SETTINGS, DEFAULT_SETTINGS),
    pair: loadJson(K_PAIR, DEFAULT_PAIR),
    recentPairs: Array.isArray(recent) ? recent : [],
  }
}

function saveLocal(all: All) {
  const { pair, recentPairs, ...settings } = all
  saveJson(K_SETTINGS, settings)
  saveJson(K_PAIR, pair)
  saveJson(K_RECENT, recentPairs)
}

const speechFrom = (s: Settings) => configureSpeech({ mode: s.voice, rate: s.rate })

/** Send changed settings; when offline they wait in the outbox. Resolves with the server's copy, if any. */
async function push(changes: Prefs): Promise<Prefs | null> {
  try {
    const sent = await sendOrQueue<{ prefs: Prefs }>({
      type: 'http', method: 'PUT', path: '/prefs', body: { changes }, kind: 'settings',
      label: Object.keys(changes).length === 1 ? 'Setting changed' : 'Settings changed', clock: 'sent_at',
    })
    return sent.queued ? null : sent.data.prefs
  } catch {
    return null  // refused or a server error: this device keeps its value and tries again on the next load
  }
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [all, setAll] = useState<All>(() => {
    const loaded = loadLocal()
    speechFrom(loaded)
    return loaded
  })
  const current = useRef(all)
  const stamps = useRef<Record<string, number>>(loadJson<Record<string, number>>(K_STAMPS, {}))

  const commit = (next: All) => {
    current.current = next
    saveLocal(next)
    saveJson(K_STAMPS, stamps.current)
    speechFrom(next)
    setAll(next)
  }

  /** Merge the server's copy in. `mayPush`: send back what this device has newer (only after a load). */
  const merge = useRef((server: Prefs, mayPush: boolean) => {
    const r = mergeOnLoad(current.current as unknown as Values, stamps.current, server, DEFAULTS as unknown as Values)
    stamps.current = r.stamps
    const next = r.values as unknown as All
    const changed = SYNCED_KEYS.some((k) => canon(next[k]) !== canon(current.current[k]))
    if (changed) commit(next)
    else saveJson(K_STAMPS, stamps.current)
    if (mayPush && Object.keys(r.push).length) {
      void push(r.push).then((srv) => { if (srv) merge.current(srv, false) })
    }
  })

  const change = (patch: Partial<All>) => {
    const prev = current.current
    const now = Date.now()
    const changes: Prefs = {}
    for (const [k, v] of Object.entries(patch)) {
      if (canon(v) === canon((prev as unknown as Values)[k])) continue
      changes[k] = { value: v, at: now }
      stamps.current = { ...stamps.current, [k]: now }
    }
    if (!Object.keys(changes).length) return
    commit({ ...prev, ...patch })
    void push(changes).then((srv) => { if (srv) merge.current(srv, false) })
  }

  // Load the server's copy at start, when the app returns to the foreground, and when back online.
  useEffect(() => {
    let alive = true
    const pull = async () => {
      try {
        const res = await apiFetch('/api/prefs', { cache: 'no-store' })
        if (!alive || !res.ok || res.headers.get('X-Lingua-Offline')) return
        const body = (await res.json()) as { prefs?: Prefs }
        if (alive) merge.current(body.prefs ?? {}, true)
      } catch { /* offline: this device's copy stands */ }
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void pull() }
    void pull()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', pull)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', pull)
    }
  }, [])

  const value = useMemo(() => {
    const { pair, recentPairs, ...settings } = all
    return {
      settings: settings as Settings,
      update: (patch: Partial<Settings>) => change(patch),
      pair,
      setPair: (p: Pair) => {
        if (samePair(pair, p)) return
        change({
          pair: p,
          recentPairs: [pair, ...recentPairs.filter((x) => !samePair(x, pair) && !samePair(x, p))].slice(0, 4),
        })
      },
      recentPairs,
    }
    // `change` reads refs only; `all` is what the context shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all])

  return <SettingsContext value={value}>{children}</SettingsContext>
}
