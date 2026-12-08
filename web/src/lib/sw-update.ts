/// <reference types="vite-plugin-pwa/client" />
// Service worker updates. The plugin's bare registerSW.js only registered the worker; the installed PWA
// (kept alive in the background on the tablet) then went on showing the old cached build after a deploy,
// e.g. the Persian carpet in the German course after STYLE. Now we look for a new build when the app opens
// and whenever it comes back to the foreground. With registerType 'prompt' the new build waits: the app
// shows "New version · Reload" (components/UpdateBanner.tsx) and only reloads when the learner taps it,
// so an exam, a lesson, a Schreiben draft or a Talk conversation is never cut off.

import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

let waiting = false
let apply: ((reload?: boolean) => Promise<void>) | null = null
let reg: ServiceWorkerRegistration | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  apply = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true
      notify()
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      reg = registration
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => {})
      })
    },
  })
}

/** True once a new build is installed and waiting for the learner's go. */
export function useUpdateWaiting(): boolean {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => waiting)
}

/** Activate the waiting build and reload. Only call it from the learner's tap. */
export function reloadToUpdate() {
  void apply?.(true)
}

export type UpdateCheck = 'waiting' | 'current' | 'offline' | 'unavailable'

/** Settings → App "Check for updates": ask the server for a newer build now. 'waiting' means the Reload banner
 * is (or is about to be) up; the reload itself still waits for the learner's tap. */
export async function checkForUpdate(): Promise<UpdateCheck> {
  if (waiting) return 'waiting'
  if (!navigator.onLine) return 'offline'
  if (!reg) return 'unavailable'
  try {
    await reg.update()
  } catch {
    return navigator.onLine ? 'unavailable' : 'offline'
  }
  if (waiting || reg.waiting) return 'waiting'
  const installing = reg.installing
  if (installing) {
    // A new build is downloading: wait for it to finish installing (onNeedRefresh then raises the banner).
    await new Promise<void>((done) => {
      const t = setTimeout(done, 15000)
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' || installing.state === 'redundant') { clearTimeout(t); done() }
      })
    })
    return waiting || reg.waiting ? 'waiting' : 'current'
  }
  return 'current'
}
