---
title: "lingua: offline-first PWA on the Tab S7 (OFF)"
date: 2026-12-08
timestamp: 20261208-005931
tags: [handoff]
series: de-b1
branch: "claude/nifty-wescoff-13898e"
status: open
refs: [docs/adr/0001-offline-first.md, web/src/lib/net.ts, web/src/lib/idb.ts, web/src/lib/offline.ts, web/src/lib/offline-check.ts, web/src/lib/offline-dict.ts, web/src/lib/download.ts, web/src/components/OfflineSettings.tsx, web/src/components/NeedsConnection.tsx, web/vite.config.ts, src/lingua_agent/api/offline_routes.py, tests/test_offline.py, tools/offline_check_parity.py]
---

# OFF: offline-first PWA on the Tab S7

Branch `claude/nifty-wescoff-13898e`, three commits on main 5f38776 (main had not moved; no rebase needed):
51e5d9c server side, e8e874b client side, 9e7936f ADR and docs (plus this handoff). Not pushed, not built
into web/dist, no live restart. The design and the conflict rules are in **docs/adr/0001-offline-first.md**
(new `docs/adr/` folder; D15 in decisions.md points to it).

## What Arash gets
- **Settings → Offline**: "Connected / Offline · n changes waiting to sync" (by kind, oldest time, last sync,
  Sync now, the list), **Download for offline** per course with progress (n of m, bytes) and the size kept,
  **Add speech · about N MB** (estimated before downloading), Update / Remove / Remove all, storage used,
  and **Sync server** (empty = the address the app was opened from, the XPS).
- Header chip: *Offline*, *n changes waiting to sync*; tap opens Settings.
- Offline after one download: Today, Path, lessons, quizzes, practice, Review with stages (plus a 300-card
  reserve), Grammar Lab, Redemittel, Wortfamilien (checked on the tablet), Library stories, exam practice
  (marked on the tablet: "Marked on this tablet … sent when you're back online"), Schreiben (a text submitted
  offline shows "Submitted with no connection …" until it syncs), tap-for-meaning for the course's words.
- Needs a connection, said so: Talk (screen), Explain (hidden), Tell me the story, DW drill, Use-it model
  check (falls back to the self-check, which queues), Schreiben model feedback.

## Code
- `lib/net.ts` `apiFetch`: every API module now calls it (sync host prefix, JSON GETs kept in IndexedDB and
  served offline, 8 s read timeout, `useOnline()`). `lib/idb.ts`: the `lingua` DB (reads, outbox, meta, dict).
- `lib/offline.ts`: outbox in IndexedDB (the old localStorage queue moves in on first start), generic `http`
  ops, `orQueue` / `orLocal`, replays stamped with `at` / `reviewed_at`, 4xx set aside ("refused" list, a
  refused Schreiben keeps its text), retries on online / foreground / 45 s.
- `lib/offline-check.ts`: port of `grammar.check_answer`, `phrases.check`, `families.check`, `exam.grade`.
  **`PYTHONPATH=src python tools/offline_check_parity.py`** runs both on 1,423 German and Persian cases:
  0 mismatches (verdict and note). Run it after touching a checker.
- `lib/download.ts`: the crawl (same calls as the screens), answer pack, dictionary subset, speech.
- Server: `api/offline_routes.py` (`GET /api/offline/keys/{course}`, `POST /api/offline/dictionary`),
  `reviewed_at` on reviews (schedule from then; an older review doesn't undo a newer one), `at` on
  completions and `/api/activity` (minutes go to that day; `store.log_activity` inserts past days in order),
  `event_id`/`at` on Use-it self-checks. Tests: `tests/test_offline.py` (9).
- Service worker: `/api/tts` CacheFirst `lingua-audio` with range requests; `/api/` JSON now NetworkOnly (the
  app keeps reads itself).

## Checks
pytest (286, exit 0), `ruff check src tests tools/offline_check_parity.py`, parity tool, `tsc -b`, `eslint .`,
`vite build` into a scratch outDir (2.5–4.4 GB free). Playwright against a production build on my own :8019
(scratch data dir, a 10-word test dictionary), Tab S7 landscape 1204×585 and portrait 753×1036: download
German; `setOffline(true)`; reload (app shell from SW); Path; Grammar Lab topic checked offline ("Right")
and finished → queued; exam drill marked offline; Schreiben submitted offline → waiting
screen; Talk → needs-connection screen; header "Offline · 3 changes waiting to sync"; back online → synced
in seconds ("Last sync … 3 sent"), server files show the grammar record (0.4, same as the local marking), the
exam attempt and the Schreiben text. Persian: Farsi A1 downloaded, Path offline (RTL) fine. Tap-for-meaning
offline in a German story ("Wohnung · flat" from the subset).

## Not verified
- **Speech offline**: the scratch data dir has no Piper voice, so "Add speech" and playing from
  `lingua-audio` were not exercised; the SW route is in the build (RangeRequestsPlugin present). Check on the
  XPS after the ship: Settings → Offline → Add speech, then airplane mode, play a lesson word.
- A full lesson run offline (the match exercise defeated my script); the lesson path itself is the old queue
  code with only its storage moved. Review offline with real cards (fresh scratch profile had none).
- On the real tablet: PWA update to this build (prompt mode → Reload), storage persistence, quota.
- A Persian Lab check through the UI (topics locked on a fresh profile); covered by the parity tool's 428
  Persian cases instead.

## For lingua-manager / inf-xps
- No new service or port; the server changes ship with the normal deploy. The first download of a course runs
  ~100 GETs and a few dictionary POSTs; "Add speech" synthesises every course line once with Piper on the
  XPS (CPU for some minutes; cached afterwards).
- CORS is `allow_origins=["*"]` with credentials today; fine for same-origin. If another sync origin is ever
  used, restrict it to the app's origins (ADR §7).
- A MOCK session writing mock-exam results: use `sendOrQueue` / `orQueue` with an `event_id` or submission
  id and `stamp: 'at'`, and make the server endpoint dedupe it (see ADR §4).

## Decisions for Arash
1. Speech is opt-in per course (Piper WAV is large: hundreds of MB for the German course). OK, or download it
   with the course by default?
2. Exam answers marked on the tablet show at once (from the answer pack in IndexedDB). Fine for practice; if
   he'd rather answers never sit on the tablet, exams can instead be "marked when you're back online".
