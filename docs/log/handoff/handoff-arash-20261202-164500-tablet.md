---
title: "lingua: tablet check on the Galaxy Tab S7 (live app on the XPS + dev server), proposed fixes"
date: 2026-12-02
timestamp: 20261202-164500
tags: [handoff]
series: tablet
branch: "main"
status: open
git_commit: "e2cc68b"
refs: [web/src/views/Player.tsx, web/src/components/Exercises.tsx, web/src/views/LessonSheet.tsx, web/src/App.tsx, web/src/index.css, web/vite.config.ts, src/lingua_agent/voice/piper.py]
---

# lingua on the Tab S7: findings and proposed fixes

Read-only check, nothing in `web/` changed. Screenshots are in `.scratch/tab/` (gitignored), numbered 01–09.
Tablet: Chrome 158, 1600×2560 px at DPR 2.125, so the CSS viewport is **753×1036 in portrait** and
**1204×585 in landscape** (Chrome's tab strip and the Samsung taskbar take about a third of the height).
At 753 px wide, portrait gets the phone layout (bottom nav). Landscape gets the side rail (`md:` = 768).
Checked on the live app (https://arash-xps-13-9310.tail58953c.ts.net/, Farsi A1, no data written) and on the
dev server (:8001, scratch data, reached through `adb reverse`). Also checked in the desktop pane at 1280×800 and 800×1280.

**Stopped early:** while I was testing, the tablet switched to another app (lit-study), so Arash was probably
using it. I stopped controlling the tablet and set auto-rotate back on. The exercise flow, the on-screen
keyboard and audio recording were not fully tested on the device (marked "not verified" below).

## Broken (for German B1)
1. **No German course and no server German voice.** The live app has only `fa-en-a1`. `GET /api/tts?lang=de`
   returns 404 "no local voice for de", so German falls back to the tablet's own voice. Chrome there lists
   one, "German Germany | de_DE". `speech.ts` matches the `de_DE` underscore form, so German playback should
   work through it, but it is the Samsung/Google system voice, not Piper. Fix: add a Piper `de_DE` voice
   (`src/lingua_agent/voice/piper.py` settings and the voice files on the XPS). The German content itself is
   GB1's plan (`docs/plan-de-b1.md`).
   (Persian is the other way round: the tablet has no fa voice, and the live app uses the server's Piper fa
   voice, which played on the tablet. The dev server has no Piper voices at all, so it shows the toast
   "No voice for Persian on this device" (06). That is expected for the dev server.)

## Annoying
2. **Landscape exercise: the 4th answer option is hidden behind the Check bar** (07). With 585 px of height, the
   prompt, the audio button and 4 options don't fit above the fixed footer, so you have to scroll before
   answering. Fix in `web/src/components/Exercises.tsx` (choice list): `md:grid md:grid-cols-2` for the options
   in wide/short viewports, or `@media (max-height: 640px)` with tighter spacing and a smaller prompt.
   `web/src/views/Player.tsx:107` (`max-w-xl`) could go to `max-w-2xl` in landscape so a 2-column grid fits.
3. **Landscape wastes width and is short on height.** On the Today and Lesson sheet views (02, 03), the content
   column is about 620 px of 1204, and the lesson sheet (a modal) is only about half the width while its list is
   cut off at the bottom. Fix in `web/src/views/LessonSheet.tsx`: a wider sheet in landscape
   (`md:max-w-2xl`) and a two-column word list. Using the app as an installed PWA (standalone) also gets rid of
   the Chrome tab strip and address bar, about 150 CSS px back (see 6).
4. **Lesson sheet rows put everything on the right** (05, portrait): each row has the RTL word,
   transliteration and meaning stacked at the right edge and about 75% empty space on the left. Proposed
   layout: target word on the right, meaning on the left on the same line (`LessonSheet.tsx`). Cosmetic for
   Farsi, but it matters for German (LTR), where the same layout would put the word on the left.

## Cosmetic
5. **Tap targets under 44–48 px:** the language chip "EN → فا" is 82×36, Settings is 40×40, the lesson Close
   button is 40×40 (`web/src/App.tsx` header, `Player.tsx` header). Rail items (64×63), answer options and
   Continue (52 px tall) are fine.
6. **Web fonts are not loaded:** `--font-sans` "Inter" and `--font-fa` "Vazirmatn" (`web/src/index.css:78-80`)
   have no `@font-face` and nothing is bundled, so Android falls back to Roboto / Noto Naskh Arabic. Both
   rendered ä ö ü ß and Persian correctly in the screenshots, so this is a style choice, not a bug. To make
   Vazirmatn actually load, bundle woff2 under `web/public/fonts/` (the workbox `globPatterns` already
   precaches woff2).

## Works
- Touch taps on cards, the rail and the lesson sheet; TTS (live, fa) plays as media audio on the tablet.
- Secure context over the tailnet HTTPS: `isSecureContext` true, `getUserMedia` present. Mic permission
  prompt not tried (not verified).
- Service worker controls the live page (`navigator.serviceWorker.controller` set). Offline: API is
  NetworkFirst with a 14-day cache; audio is NetworkOnly, so **server TTS (fa) does not play offline**,
  while a German device voice would (`web/vite.config.ts` runtimeCaching). One WebAPK for a `*.ts.net` origin is
  installed on the tablet; I did not confirm whether it is lingua or lit-study.
  **An install made from the ASUS origin won't follow the move to the XPS: reinstall from the XPS URL.**
- Desktop pane at 1280×800 and 800×1280, light and dark: layout is consistent with the tablet (side rail at
  ≥768 px).

## Not verified
- Whether the on-screen keyboard covers inputs (Add text: title/textarea; Cloze reader sticky footer at
  `web/src/views/ClozeReader.tsx:157`). The viewport meta has no `interactive-widget`. Chrome's default
  (keyboard overlays and scrolls the focused field into view) usually works, but the sticky Cloze footer
  can sit on top of the keyboard. Re-test on the device when it is free.
- Swipes and long-press, the voice recording flow, and installing the PWA and running it offline end to end.

## Next
- Re-run the not-verified items with Arash's OK while he isn't using the tablet (about 10 minutes, `adb` steps
  in this session's transcript).
- Fixes 2–5 are small, all in `web/`. Wait until lingua-manager confirms GB1 isn't touching `web/`.
