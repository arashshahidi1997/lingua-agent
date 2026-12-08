---
title: "lingua: settings synced across devices (PREFS)"
date: 2026-12-08
timestamp: 20261208-021702
tags: [handoff]
branch: "claude/prefs-68f8ed"
status: open
refs: [docs/adr/0002-synced-settings.md, src/lingua_agent/prefs.py, src/lingua_agent/api/prefs_routes.py, web/src/lib/prefs-merge.ts, web/src/state/SettingsProvider.tsx, tests/test_prefs.py, tools/prefs_parity.py]
---

# PREFS: settings follow the learner across devices

Branch `claude/prefs-68f8ed` on main 2f672bc (main had not moved; no rebase needed): 970ea2c code, 674b128
ADR 0002 + D16, plus this handoff. Not pushed, not built into web/dist, no live restart.

## What Arash gets
- Course/pair, recent pairs, script display, translations, tap-for-meaning, Explain, auto-add, Talk with
  ChatGPT, tutor notes, word tiles, transliteration hints, voice and rate, daily goal, streak, fast track:
  stored per learner on the XPS (`prefs.json` in the owner's data dir, each guest's in their own). Every
  device he signs in on picks them up at start / return to the app.
- Device-only (and why) in ADR 0002 §1: offline downloads and sizes, outbox, sync server, open tab, Review
  cache, drafts, deBorder design switch. No theme setting exists: dark mode follows the device; the course
  look follows the synced pair.
- Settings → Your data now says settings follow you; offline changes show as "n settings waiting to sync".

## Code
- Server: `prefs.py` (SYNCED keys + value checks, `resolve`, `apply_changes` with clock-offset shift via
  `sent_at` and clamp to now, `merge_on_load` as reference of the device rule, locked file write),
  `api/prefs_routes.py` (GET/PUT /api/prefs).
- App: `lib/prefs-merge.ts` (pure mirror), `SettingsProvider.tsx` (localStorage stays the cache, plus
  `lingua.prefStamps`; changes via `sendOrQueue` PUT kind `settings`; pull on start/foreground/online).
  `offline.ts`: http ops take `clock: 'sent_at'` (device clock at send, live or replay); OpKind `settings`.
- Rule: last write wins per key; tie keeps the server's; same value keeps the server's time; pre-sync local
  values count as time 1 (never beat a server value; sent only where the server has none; defaults never sent).

## Checks
pytest (all, exit 0; 21 new in tests/test_prefs.py incl. the parity run), ruff, `tools/prefs_parity.py`
(3,032 cases, 0 mismatches; a deliberate tie-rule mutation gives 778), `tools/offline_check_parity.py`
(1,432/0), `tsc -b`, `eslint .`, vite build to a scratch outDir. Playwright, two browser contexts on my
scratch server :8024: old-device migration (A's pre-sync settings went up at time 1, fresh B got them);
B turns word tiles on in Settings → A reload shows it; A offline toggles "Show translations" ("Offline · 1
change waiting to sync") while B turns tiles off → A online → both devices and the server agree on both.

## Not verified
- On the real devices through Tailscale Serve (identity header); the guest/owner split is covered by pytest.
- No live push between open devices: another device's change shows on its next start or foregrounding.

## Decisions for Arash
1. The first device to sync after the update uploads its non-default settings; others take the server's
   where both differ. Fine, or should he pick which device's settings win once?
2. Voice choice is synced (Automatic / this device's voice / off). If he wants e.g. "device voice" only on
   the phone, voice and rate move to device-only.
