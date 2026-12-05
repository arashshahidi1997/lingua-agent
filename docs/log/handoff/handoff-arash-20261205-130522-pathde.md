---
title: "lingua: German Path on one winding road, DW news at the top, why the carpets stayed (PATHDE)"
date: 2026-12-05
timestamp: 20261205-130522
tags: [handoff]
series: de-b1
branch: "claude/pathde-edec72"
status: open
refs: [web/src/components/Road.tsx, web/src/views/Path.tsx, web/src/views/ExamPath.tsx, web/src/components/CourseBorder.tsx, web/src/components/GermanBorders.tsx, web/src/lib/sw-update.ts, web/index.html, web/src/index.css, src/lingua_agent/api/exam_routes.py, tests/test_exam.py, docs/web-dev.md]
---

# PATHDE: German Path road and border

Branch `claude/pathde-edec72` (worktree), two commits on main 29839fe (main had not moved, no rebase
needed). Not pushed, not built into web/dist, no live restart.

## What Arash gets
- **One winding road** for German: units 1–3, then the **Grammatik** topics no unit carries (7, as a road
  stretch, Lebkuchenherz at its end), then **Goethe-Zertifikat B1** with its parts as road stretches:
  Einstufung (placement, Skip placement button kept, no souvenir) → Lesen (3 packs + 4 drills, Kuckucksuhr)
  → Hören (2 drills + full set, Gartenzwerg) → Schreiben (6 tasks, Schwarzwälder Kirschtorte) → Sprechen
  (one step per Teil, opens the first task in Talk, Glühwein). The wave continues across all stretches; all
  eight German treats appear once. Every exam part keeps the **Exam** tag; the Goethe link sits under the
  section header; the skill profile follows the road; owner "Review content" moved into a collapsible
  "Review exam content" list.
- Road state: an exam step is **done** once it has an attempt (new `attempts` per activity in the exam
  overview), the recommended one is **up next**, the rest open. A part's souvenir is earned when every step
  in it has been done once. **Sprechen is not tracked** (Talk keeps no per-scenario completion), so its
  Glühwein stays unearned for now.
- The **souvenir shelf** (`SouvenirShelf.tsx`) is gone: the souvenirs are on the road now.
- **DW Nachrichten card** moved to the top of Path (under the course header, above unit 1), for every German
  learner; owner/guest behaviour unchanged (owner: Latest DW news + link; guest: link).
- Long road titles wrap to two lines instead of being cut (Grammatik titles are long).

## Code
- `components/Road.tsx`: the road drawing extracted from Path.tsx (sine-wave nodes, solid/dotted segments,
  milestone treat). `Road({ steps, startStep, milestone? })`. Units, `GrammarRoad` and the exam parts use it.
- `exam_routes.overview`: `ActivitySummary.attempts` (exam attempts per activity id + writing attempts per
  task id). Test in `tests/test_exam.py`.

## Carpets: what was going on
1. **No leftover carpet in the code**: `CarpetTile` is only used by `CourseBorder` for non-German looks; the
   live web/dist (built 05.12 02:55) contains Blaudruck.
2. **Service worker**: the build injected the plugin's bare `registerSW.js` (`navigator.serviceWorker.register`
   only). The installed PWA on the tablet, kept alive in the background, went on running the old cached
   build after a deploy, which for German still had the Persian carpet (pre-STYLE). Fixed: `lib/sw-update.ts`
   registers through `virtual:pwa-register` and checks for a new build when the app opens or returns to the
   foreground. At lingua-manager's request the SW is in **prompt** mode (`registerType: 'prompt'`): a new
   build waits and `components/UpdateBanner.tsx` shows "New version of lingua · Reload · Later"; nothing
   reloads until the learner taps Reload, so an exam, lesson, Schreiben draft or Talk is never cut off.
   (A fully closed app starts on the new build anyway, as before.)
3. **The page started turquoise**: `data-course` was set only after React rendered. `index.html` now sets it
   from `lingua.pair` before the first paint.
4. **Blaudruck itself reads like a carpet runner**: in landscape it is a vertical band of medallions with
   dotted guards (the carpet's layout); in portrait the 12 px band shrank it to beads, a kilim strip. The
   German band on Today is now 24 px at half scale (Persian unchanged at 12 px).

## Border choice (decision for Arash)
Screenshots at Tab S7 size (landscape 1204×585 with the margin borders; portrait 753×1036 with the Today
band), light mode, in the shared notes folder `pathde-borders/`: `sheet-landscape.png`,
`sheet-portrait-band.png` and the single shots `1-blaudruck-*`, `2-fachwerk-*`, `3-brezel-*`.
- **1 Blaudruck** (current default).
- **2 Fachwerk**: oak timbers on cream plaster, St Andrew's cross and a four-pane window, drawn at twice the
  carpet opacity (at 0.3 the oak went grey and read as scaffolding).
- **3 Brezel & Bierdeckel**: a beer mat and a salted pretzel in turn on blue, dotted edges.
All original drawings. To try one on the tablet: localStorage `lingua.deBorder` = `fachwerk` | `brezel`.
To make the pick the default: change the fallback in `germanTile()` (CourseBorder.tsx), and the unused
tiles can go.

## Checks
pytest (all 252 pass), `ruff check src tests`, `tsc -b`, `eslint src`,
`vite build` into a scratch outDir (no registerSW.js injected, workbox-window chunk present, sw.js has
skipWaiting + clientsClaim, the inline look script in index.html). In the app (API :8017 on a scratch
data dir, Vite :5197) at 753×1036 and 1204×585: German road, treats and parts as above, Skip placement
turns the placement step done; Persian Path unchanged (chai/anaar/peste, carpets, turquoise, no DW card).
The build ran with 2.5 GB free (under the ~3 GB guideline); it finished without trouble.

## Not verified
- The SW update on the real tablet PWA (deploy → reopen) needs a ship. Tested with a production build on a
  static server in Playwright: build A controlling, a changed sw.js deployed, update check → new worker
  waiting, page not reloaded (in-page marker kept), banner shown; Reload → new worker in control, banner gone.
- Dark mode of the two alternatives (tokens set, not screenshotted); landscape Path road at 1204 wide.

## For the merge
Touches `views/Path.tsx`, `views/ExamPath.tsx` (rewritten), `components/CourseBorder.tsx`, `index.css`,
`main.tsx`, `index.html`, `App.tsx` (one line), `vite.config.ts` (registerType), `exam_routes.py`, `course-api.ts`, `docs/web-dev.md`. COURSEDE's jump button
still finds `#goethe-b1`. `vite dev` writes an untracked `web/dev-dist/` (devOptions.enabled); not committed.
