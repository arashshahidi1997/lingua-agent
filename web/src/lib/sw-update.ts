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
