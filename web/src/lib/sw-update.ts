/// <reference types="vite-plugin-pwa/client" />
// Service worker: register it so a new build takes over. The plain registerSW.js the plugin injects
// otherwise only registers; the installed PWA (kept alive in the background on the tablet) then went on
// showing the old cached build after a deploy, e.g. the Persian carpet in the German course after STYLE.
// With registerType 'autoUpdate' the new worker activates at once and this reloads the page. We look for
// a new build when the app opens and whenever it comes back to the foreground, not in the middle of use.

import { registerSW } from 'virtual:pwa-register'

export function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      if (!registration) return
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => {})
      })
    },
  })
}
