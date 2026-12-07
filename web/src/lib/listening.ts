// German B1 Hören: draft state that survives a reload, and clip audio downloaded before the start.
import { useCallback, useEffect, useState } from 'react'
import type { ExamClip } from './course-api'
import { errorMessage } from './hooks'
import { apiUrl } from './net'

/** State kept in localStorage under `key` (null = plain state). Survives a reload mid-activity. */
export function useStored<T>(key: string | null, initial: T) {
  const [value, setValue] = useState<T>(() => {
    if (!key) return initial
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  useEffect(() => {
    if (!key) return
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* private mode or full: keep in memory */ }
  }, [key, value])
  return [value, setValue] as const
}

export function clearStored(...keys: (string | null)[]) {
  for (const key of keys) {
    if (key) try { localStorage.removeItem(key) } catch { /* ignore */ }
  }
}

/**
 * Download every clip before the activity starts, so a dropped connection can't cut a play short.
 * Goes through the service worker, which keeps exam audio for offline use.
 */
export function useClipAudio(clips: ExamClip[], enabled: boolean) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [error, setError] = useState<string>()
  const [nonce, setNonce] = useState(0)
  const key = clips.map((clip) => clip.audio_url ?? clip.id).join('|')
  useEffect(() => {
    if (!enabled || !key) return
    let alive = true
    const made: string[] = []
    void (async () => {
      for (const clip of clips) {
        if (!alive) return
        if (!clip.audio_url) {
          setError('This server has no German voice yet, so the recordings can’t play.')
          return
        }
        try {
          const res = await fetch(apiUrl(clip.audio_url))
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
          const url = URL.createObjectURL(await res.blob())
          made.push(url)
          if (alive) setUrls((current) => ({ ...current, [clip.id]: url }))
        } catch (e) {
          if (alive) setError(`Audio didn’t load (${errorMessage(e)}).`)
          return
        }
      }
    })()
    return () => {
      alive = false
      made.forEach((url) => URL.revokeObjectURL(url))
      setUrls({})
    }
    // `key` stands for `clips`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, nonce])
  const retry = useCallback(() => {
    setError(undefined)
    setNonce((n) => n + 1)
  }, [])
  const loaded = clips.filter((clip) => urls[clip.id]).length
  return { urls, loaded, total: clips.length, ready: loaded === clips.length, error, retry }
}
