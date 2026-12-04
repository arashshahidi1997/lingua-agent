---
title: "lingua: German look (Berliner Blau, Blaudruck border, German souvenirs on the Path)"
date: 2026-12-04
timestamp: 20261204-131500
tags: [handoff]
series: style
branch: "claude/de-style-872c6c"
status: open
git_commit: "2e09bbb"
refs: [web/src/lib/look.ts, web/src/index.css, web/src/components/CourseBorder.tsx, web/src/components/Blaudruck.tsx, web/src/components/GermanTreats.tsx, web/src/components/SouvenirShelf.tsx, web/src/lib/treats.ts, src/lingua_agent/api/exam_routes.py]
---

# German course look

Done on branch `claude/de-style-872c6c` (worktree), not merged, not pushed, live app untouched.

## What changed
- **Per-course look** (`web/src/lib/look.ts`): `useApplyCourseLook()` in the app shell sets
  `data-course="de"|"fa"` on `<html>` from the selected pair's target and updates the `theme-color` metas.
  Every language other than German keeps the Persian look; Persian renders exactly as before (checked:
  canvas `#c9ece6`, carpet, chai milestone).
- **Berliner Blau tokens** (`index.css`, `:root[data-course="de"]`, light and dark, same token names):
  canvas `#d6e2ec`, accent `#003153` (dark: canvas `#071a29`, accent `#8fc1ea`). Beer gold is the new
  `--road` token (walked Path road and the progress bars; in Persian `--road` = `--accent`, so unchanged).
  All text/background pairs ≥ 4.5:1, white on the accent button 13.4:1.
- **Blaudruck border** (`components/Blaudruck.tsx`): original cream-on-indigo tile, four-petal flowers,
  dot edges, gold thread; same 48 × 72 tile as the carpet. `components/CourseBorder.tsx` now holds the
  margin/band wrappers and picks the tile (`Carpet.tsx` only keeps the carpet tile).
- **German treats** (`components/GermanTreats.tsx`, original SVGs): Brezel, Bierkrug, Bratwurst,
  Lebkuchenherz, Kuckucksuhr, Gartenzwerg, Schwarzwälder Kirschtorte, Glühwein mug. No flags, no
  Ampelmännchen, no brands. On a German unit course they would close units like the Persian treats
  (`treatFor(i, look)`); the B1 course has no units, so the Path shows a **souvenir shelf** under the exam
  activities: one souvenir at 1, 3, 6, 10, 15, 21, 28, 36 finished sessions.
- **Backend**: exam overview gains `sessions_done` (exam attempts plus submitted Schreiben attempts; a
  resubmitted attempt counts once), with tests in `tests/test_exam.py` and `tests/test_writing.py`.
- **Fonts and copy**: German course headings (h1/h2) in Literata; Today shows the German greeting
  ("Guten Morgen/Tag/Abend") in italics under the English one. English UI copy unchanged.
- `docs/web-dev.md` updated.

## Palette options shown (decision for Arash)
Contact sheets (Path, souvenirs, Lesen exam screen; light top, dark bottom; 1204×585) in
`~/.config/Claude/side-session-notes/local_b7ccc8a1-3a44-4994-8bce-d417045781f2/style-palettes/`:
- **A Berliner Blau (default, committed)**: blue canvas, Prussian-blue buttons, gold road/progress.
- **B Brezel & Gold**: cream canvas `#efe3cf`, blue buttons; dark mode warm brown with gold buttons.
- **C Blau & Brezelbraun**: blue canvas like A, pretzel-brown buttons `#7a4a1e` (dark: gold `#e3b04b`).
Switching to B or C is a token swap in the `:root[data-course="de"]` blocks. All three passed the AA check.
- B light: canvas `#efe3cf`, surface `#fffdf8`, surface-2 `#f6ecdc`, ink `#1f160e`/`#4a3a2a`/`#5e4d3c`,
  line `#dcc9a8`/`#c4a97e`, accent as A, accent-soft `#e2eaf1`, hover `#e4d4b9`, road `#8b5a2b`.
  B dark: canvas `#1d140c`, surface `#2a1e13`, surface-2 `#33251a`, ink `#f5ede2`/`#d8c8b2`/`#b5a28a`,
  line `#4a3826`/`#614a33`, accent `#e3b04b`/`#f0c870`, accent-ink `#1d140c`, accent-soft `#4a3519`,
  hover `#3a2a1b`, road `#e3b04b`.
- C light: as A but accent `#7a4a1e`/`#5e3a19`, accent-soft `#f3e9dc`, focus `#7a4a1e`, road `#003153`.
  C dark: as A but accent `#e3b04b`/`#f0c870`, accent-ink `#071a29`, accent-soft `#3a2e12`, road `#8fc1ea`.

## Rebased onto GB3 (main 5adacee)
Conflicts in `exam_routes.py` and `course-api.ts` resolved keeping GB3's writing recommendation (`kind`) and
adding `sessions_done`. The new Schreiben view (`WritingTask.tsx`) uses only theme tokens, so it is Berliner
Blau in light and dark without changes (checked at 1204×585).

## Checks
pytest (all pass), ruff clean, `npm run build` (worktree `web/dist`, gitignored) and lint clean.
Dev server on :8003 with scratch data in the worktree's `.scratch/dev-data` (6 exam sessions submitted there).

## Open / not verified
- Not checked on the Tab S7 itself, only at its landscape viewport in Playwright.
- Merge: rebased on GB3; may still meet HOR edits in `views/Path.tsx`, `views/Today.tsx`, `App.tsx`,
  `components/ui.tsx`, `lib/course-api.ts`, `exam_routes.py` (all small).
- The PWA manifest `theme_color` stays turquoise (one manifest for all courses); the in-page meta updates.
