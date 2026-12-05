import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt': a new build waits until the learner taps Reload (lib/sw-update.ts), never mid-exam or mid-draft.
      registerType: 'prompt',
      includeAssets: [
        'favicon.svg',
        'apple-touch-icon.png',
      ],
      manifest: {
        name: 'lingua',
        short_name: 'lingua',
        description: 'Learn languages your way',
        theme_color: '#c9ece6',
        background_color: '#c9ece6',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        orientation: 'any',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Don't precache the API responses; they're handled at runtime below.
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2}'],
        // Navigations to /api/ (the Anki export link) must reach the server, not get the app shell.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Audio (TTS, recordings, imported tracks) streams with range
            // requests; keep it out of the cache.
            urlPattern: ({ request }) => request.destination === 'audio' || request.destination === 'video',
            handler: 'NetworkOnly',
          },
          {
            // Hören clips: fetched whole (not streamed) before an activity starts. The URL carries a
            // content hash (?v=), so a cached clip never goes stale; keep them for offline listening.
            urlPattern: /\/api\/courses\/[^/]+\/exam\/[^/]+\/audio\//i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'lingua-exam-audio',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Exam details may contain owner-only drafts or review keys.
            urlPattern: /\/api\/courses\/[^/]+\/exam\//i,
            handler: 'NetworkOnly',
          },
          {
            // Network-first for API: always prefer fresh data, fall back to
            // cached responses when offline so SRS review keeps working
            // on the train.
            urlPattern: /\/api\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'lingua-api',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 14 },
            },
          },
        ],
      },
      devOptions: {
        // Generate the SW in dev too, so we can test install/update flows
        // without doing a full production build every time.
        enabled: true,
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // The XPS dev server (.claude/launch.json) runs on :8001; the live app is on the ASUS.
        target: process.env.LINGUA_API_URL || 'http://127.0.0.1:8001',
        changeOrigin: true,
      },
    },
  },
})
