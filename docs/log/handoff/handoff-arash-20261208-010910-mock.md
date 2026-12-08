---
title: "lingua: official mock exam results in Stats (MOCK)"
date: 2026-12-08
timestamp: 20261208-010910
tags: [handoff]
series: de-b1
branch: "claude/mock-cbf520"
status: open
git_commit: "a52a285"
refs: [src/lingua_agent/stats/mocks.py, src/lingua_agent/api/stats_routes.py, tests/test_mocks.py, web/src/lib/mock-verdict.ts, web/src/lib/stats-api.ts, web/src/views/StatsMocks.tsx, web/src/views/Stats.tsx, web/src/lib/download.ts, tools/mock_verdict_parity.py]
---

# MOCK: official mock exam results in Stats

Arash will take the free official B1 mock sets on paper (Goethe Modellsatz and Übungssatz for adults, telc
Übungstest 1) and decide from the results whether to book. This adds a way to log those scores in Stats.
Branch `claude/mock-cbf520`, two commits on main e0ac607 (rebased after OFF landed): 924dd3e the feature,
a52a285 offline through OFF's outbox. Not pushed, not built into web/dist, no live restart.

**Only scores are stored, never exam content.** The note field says "Your own words only: no exam texts or
questions".

## What Arash gets (Stats, German course only; Persian Stats unchanged)
- **Log a mock result** (button in a new "Official mock exams" section below Skills). The form has:
  - which mock (the three named sets, or Other with a name and a format, Goethe or telc)
  - the date, Timed (on by default), and a note
  - points and maximum per module. Goethe: Lesen, Hören, Schreiben, Sprechen, each out of 100. telc:
    Leseverstehen 75, Sprachbausteine 30, Hörverstehen 75, Schriftlicher Ausdruck 45, Mündliche Prüfung 75.
    Leave a module empty if you didn't take it. A comma works as the decimal mark. The share shows as you
    type, and points above the maximum are flagged.
- **On the skill bars**: a black diamond at the latest official mock score per module, with "Official mock:
  73% · at or above the 60% mark" and the set and date underneath. telc Sprachbausteine counts toward
  Grammatik.
- **History**: newest first, each with a verdict chip. The newest is open: verdict box, points table with
  share bars and the 60% line, pass rule, note, Edit, and Delete (asks first).
- **Verdict** (over the modules logged, the rule from the brief): 70%+ in every module → "Ready to book";
  60–70% in any → "Book 4–6 weeks out, train the weak modules" (names them); under 60% in any → "Two weeks on
  X, then another mock". A missing module is named ("Not logged: Sprechen, so this covers only the modules
  you entered").
- **Pass rule line**: Goethe is modular, each module passes on its own at 60% and can be booked or retaken
  separately ("On this mock you would have passed …"). telc passes as a whole on 60% of written (225) and 60%
  of oral (75), shown with the figures, e.g. "written 153/225 (68%, pass)".

## Offline (OFF was on main at rebase, so it writes through the outbox)
- The app makes the id (`mock_<16 hex>`). Save: `PUT /api/stats/mocks/{id}?target=de` (idempotent upsert).
  Delete: `POST /api/stats/mocks/{id}/delete?target=de` (idempotent; POST because the outbox's `http` ops are
  POST/PUT). Both go through `orQueue` with `ref: mock:<id>` and `stamp: 'at'`.
- Conflict rules (ADR §5 style): a replayed save older than the stored version → 409 "A newer edit … is
  already saved"; a save made before the result's deletion → 409 "… was deleted after this change was made"
  (tombstones, last 200). A 409 lands in Settings → Offline's refused list. Live calls use the server's now.
- Offline the list is the kept read (apiFetch) with waiting saves and deletes laid over it. Waiting results
  show "Saved on this device, waiting to sync" and their verdict, worked out on the tablet by
  `web/src/lib/mock-verdict.ts`, a mirror of `stats/mocks.py`. **Run
  `PYTHONPATH=src python tools/mock_verdict_parity.py` after touching either** (642 cases, 0 mismatches).
- Download for offline now also keeps the mock list (one more step in `download.ts`).

## Checks
- pytest 297 passed (11 in `tests/test_mocks.py`: CRUD, verdict rules, telc rule, Other, validation,
  replays and conflicts, guest separation). ruff clean. Both parity tools: 0 mismatches. `tsc -b`,
  `eslint src`, `vite build` into a scratch outDir.
- Scratch API :8020 (`.scratch/mock-data`, a copy of STATS' seeded data) and Vite :5190. In the in-app
  browser: Tab S7 portrait 753×1036 dark (skill marks, history, form, validation) and landscape 1204×585
  light (form, edit, delete). Persian Stats has no mock section. In Playwright at 753×1036: offline log of a
  telc result showed "Book later" and "1 change waiting to sync". Then an offline delete of a synced result.
  Back online, both synced and the server's verdict matched the local one. Console: only the known 403s on
  fonts from the symlinked node_modules in Vite dev.
- **Not checked**: the tablet itself (touch, the date picker on Android), a production build served by the
  app.

## For lingua-manager
- Shared files touched: `Stats.tsx` (skill row/bar get an optional mock mark, section added), `stats-api.ts`
  (mock types and API; `call` now shows FastAPI validation messages instead of "[object Object]"),
  `download.ts` (one step). New: `stats/mocks.py`, `StatsMocks.tsx`, `mock-verdict.ts`, the parity tool.
- Data: `<data>/stats/mocks-<lang>.json` (`{results, deleted}`), per learner; guests get their own. No migration.
- Merge, build, restart: Arash's go.

## Decisions for Arash
1. The verdict covers only the modules you logged. Logging Lesen and Hören alone can say "Ready to book Lesen
   and Hören". That fits Goethe's modular booking. For telc the verdict still goes module by module, and the
   pass rule line gives the written/oral result.
2. telc Sprachbausteine shows on the Grammatik bar. Say if you'd rather keep it out of the skill bars.
3. You mark Schreiben and Sprechen yourself, and the section says to use the official criteria strictly. An
   examiner-style check (e.g. Codex on a typed Schreiben answer) would be a separate feature.

## Follow-ups (not done)
- A combined readiness view that weighs the mocks against the app's exam-task figures (STATS follow-up).
