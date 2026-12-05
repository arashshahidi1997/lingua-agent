---
title: "lingua: Stats (STATS): words by stage, vocabulary estimate, skills against the B1 pass mark"
date: 2026-12-05
timestamp: 20261205-130840
tags: [handoff]
series: de-b1
branch: "claude/stats-d26e59"
status: open
git_commit: "5915365"
refs: [src/lingua_agent/stats/vocab.py, src/lingua_agent/stats/skills.py, src/lingua_agent/api/stats_routes.py, src/lingua_agent/course/data/freq/, tools/build_freq.py, web/src/views/Stats.tsx, web/src/lib/stats-api.ts, web/src/views/Today.tsx, src/lingua_agent/course/models.py, src/lingua_agent/course/store.py, src/lingua_agent/srs/stages.py, tests/test_stats.py]
---

# Stats (STATS)

Arash asked (2026-12-05) for a Stats section to see where he stands before the Goethe B1 exam.
Built on branch `claude/stats-d26e59` (worktree), based on main 29839fe (no rebase needed: main unchanged).
Not pushed, not built into web/dist, no live restart, live data untouched.

## Where it lives
A **Stats** screen (overlay, like Review), opened from a new last row on Today, "Stats · where you stand".
Not a fifth tab: Stats is a weekly look rather than daily practice, and the tab bar and App shell stay as
they are while PATHDE and ETYM edit nearby files. If Arash wants a tab, add one line to the tab list in
`App.tsx`.

## What it shows (per course: the course for the current language pair)
1. **Words by stage**: total and due per stage from `stage_counts` (a stacked bar plus a table), and a
   table of where they came from: Course, Reading help, News, Redemittel, Talk, your own texts.
2. **Vocabulary estimate**: "About N of the 10,000 most common words, likely L–H (90% range)", with a
   per-band chart (1–1k, 1–2k, 2–3k, 3–4k, 4–6k, 6–8k, 8–10k) split into "on your cards" and "from the
   check", plus a note on what the figure means.
   - Known from cards: list lemmas that match a card at passive or higher (articles, "sich" and a trailing
     preposition are stripped).
   - **Quick check** (optional, about 3 min): 8 words per band that no card covers, plus 12 made-up words,
     answered yes/no (buttons or Y/N/arrow keys, Undo, "Finish early" after 20). Per band, the yes-rate h
     is corrected with the made-up yes-rate f: p = (h − f)/(1 − f). Estimate = cards + p × the rest of the
     band. The 90% range comes from the binomial error of every band's h and of the shared f. If f ≥ 50%,
     the check isn't scored and the screen says why. Without a check the figure is a floor ("at least").
   - The note says what the figure means: passive recognition of the 10,000 most frequent subtitle words.
     It is not active use, rarer words aren't counted (so the real total is higher), and subtitles are
     everyday spoken German.
3. **Skills**: Lesen, Hören, Schreiben, Sprechen, Grammatik, Wortschatz (German label, English beside it).
   Each has a bar with the 60% mark dashed, a weekly sparkline (8 weeks) and an "Exam tasks only" figure.
   "At or above / below the 60% mark" is said only for that exam figure, and only from 10 answers up.
   A collapsible "From" list shows each source's score and amount of evidence.
   - Sources: exam activities by item skill tag (drills kept apart from exam-format tasks); writing
     self-review (met 2, partly 1, not yet 0); Talk, the share of your turns without a correction (exam
     Sprechen scenarios included); Grammar Lab; lessons, checkpoints and Redemittel; card reviews (Good or
     better).
   - Weighting: last 4 weeks (otherwise everything, labelled as older). Each source's evidence is divided by
     what counts as "enough" for it (10 answers, 2 writing tasks, 10 Talk turns, 30 reviews). Under 1 in
     total the screen says "Too little data for a reliable figure yet". An empty skill says what to do.
   - The footer says plainly that these are practice scores. Drills, the Lab and reviews run higher than
     exam tasks. Schreiben is his own rating and Sprechen counts Talk's corrections: neither is an
     examiner's mark.
- **Persian** works: stages and sources as above; "No frequency list for this language yet"; skills
  without a pass mark (the course has no exam).

## Data and licence
- `src/lingua_agent/course/data/freq/de.tsv`: 10,000 lemmas (rank, lemma, POS, count). Built from **Hermit
  Dave's FrequencyWords, OpenSubtitles 2018 de_50k (content CC BY-SA 4.0, code MIT)**, with forms mapped to
  lemmas through the app's Wiktionary index (kaikki.org, CC BY-SA 4.0). The file is therefore **CC BY-SA
  4.0**, and the header and `freq/README.md` say so.
- The mapping covered 95.2% of the corpus tokens. A lower-case form that is also a rare noun goes to the
  more frequent lemma ("habe" → haben, not *Habe*). Subtitle quirks remain (*Untertitel*, *County*).
- `freq/de-pseudo.yaml`: 46 original made-up words (CC BY 4.0), checked against the dictionary and the 50k
  forms.
- Not used: DeReWo (IDS) and SUBTLEX-DE (licences not open). Leipzig was not needed and not checked.
- Rebuild with `tools/build_freq.py de_50k.txt <data>/dict/de.sqlite`. I built it from a scratch copy of
  the dictionary and only read the live `de.sqlite`.

## Code
- `stats/vocab.py` (list, check, estimate), `stats/skills.py` (points, weighting, trend),
  `api/stats_routes.py`: `GET /api/stats?target&support`, `GET`/`POST /api/stats/vocab-check`.
  Checks are stored per learner in `<data>/stats/vocab-checks-<lang>.json` (last 20). Guests get their own
  data directory, as elsewhere.
- `LessonRecord.history` (new, optional): every completion's score and answer count, for the trend.
  `store.record(..., n)` appends it. Lessons, quizzes, the Lab and Redemittel pass the count. Old records
  load unchanged and count once, at their first completion with their best score.
- `stages.source_of`: Talk's words (tag `course:talk-de`) now count as `talk`, Redemittel cards (tag
  `phrase`) as `phrases`. Before, `stage_counts(course=…)` dropped Talk cards from a course's counts and
  Redemittel showed as "own".
- Web: `views/Stats.tsx`, `lib/stats-api.ts`. Overlay `stats` in `nav.ts`/`App.tsx`, and the row on Today.
  Charts are plain SVG/divs in the course accent (one hue, light → full for stages), so they follow light,
  dark and both course palettes. Every figure is also written out as text or in a table, and the
  sparklines have aria-labels.

## Checks
- pytest 265 passed (13 new in `tests/test_stats.py`), ruff clean, `tsc -b`, eslint, `vite build` into a
  scratch outDir, all clean.
- Scratch server :8018 (`.scratch/stats-data`, mock provider, seeded with 420 cards from all sources, 6
  weeks of exam attempts, Lab, Talk and reviews) plus Vite :5188. Checked at Tab S7 portrait 753×1036 in
  dark and landscape 1204×585 in light: Persian and German Stats, the quick check (68 words, keys and
  buttons, result "About 6,600, likely 5,350–7,850", corrected for 1 made-up yes), and back to Stats with
  the bands updated. No app console errors. The 403s on fonts came from the symlinked node_modules in
  Vite dev only.
- **Not checked**: the tablet itself (touch), real data. Lesson history starts now, so trends for lessons
  and the Lab fill up from here.

## For lingua-manager
- Touches shared files: `Today.tsx` (one List with one Row, at the end), `App.tsx`, `nav.ts` (one line
  each), `course_routes.py`/`phrase_routes.py` (`store.record` gets the answer count), `course/models.py`,
  `course/store.py`, `srs/stages.py` (`source_of`), `api/main.py`.
- Merge, build in place, restart (Arash's go). No data migration.

## Decisions for Arash
1. Stats as a screen from Today, not a tab. Say if you'd rather have a tab.
2. "Known" counts cards at **passive or higher**. Exposed words (met once) don't count.
3. The check: 8 words per band, 68 in all. The 90% range is wide (about ±1,200 at 6,000). Doubling to 16
   per band would roughly halve the width (√2 narrower per band) and take about 6 minutes. Taking the check
   twice a few days apart gives the same benefit.
4. Sprechen counts Talk turns without a correction. This is a proxy, not a speaking score, and the screen
   says so.

## Follow-ups (not done)
- Keep score history for exam `rules-drill`-style practice outside exam attempts, for the cloze reader
  (story fill-the-gaps) and for listening drills: they record no scores yet, so they don't show.
- Persian frequency list (an openly licensed one would be needed).
- A combined "B1 readiness" view per module once enough exam-format attempts exist.
