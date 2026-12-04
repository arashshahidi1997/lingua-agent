---
title: "lingua: reading help (LOOK): tap for meaning, phrase explainer, add to Review"
date: 2026-12-04
timestamp: 20261204-143742
tags: [handoff]
series: de-b1
branch: "claude/de-lookup-6776de"
status: open
git_commit: "3344a04"
refs: [src/lingua_agent/dictionary/build.py, src/lingua_agent/dictionary/lookup.py, src/lingua_agent/dictionary/explain.py, src/lingua_agent/api/look_routes.py, src/lingua_agent/cli.py, web/src/components/ReadingHelp.tsx, web/src/components/ReadingHelpSettings.tsx, web/src/lib/look-api.ts, web/src/views/Review.tsx, web/src/views/Today.tsx, web/src/views/ExamActivity.tsx, tests/test_look.py]
---

# Reading help (LOOK)

Arash asked on 2026-12-04 for toggleable reading help. Built on branch `claude/de-lookup-6776de` (worktree).
Not pushed, not deployed, dictionary not installed in the live data dir, no live restart.

## What Arash gets (Settings → Reading, three toggles, stored per device/learner)
1. **Tap a word for its meaning** (default on). Tap (touch) or rest the mouse (~0.4 s) on a word in any German
   text (`lang="de"`): Lesen passages, stories, cloze, grammar examples, transcripts outside buttons. A popover
   shows lemma with article, part of speech, genitive/plural (nouns), principal parts with hat/ist (verbs),
   comparison (adjectives), IPA, up to three English senses with usage labels ("More": all senses with an example),
   the form explained ("Häusern = dative plural"), the Piper play button and the Wiktionary attribution.
   Separable verbs are recognised when the particle closes the clause ("fängt … morgen an." → anfangen;
   "ging nach Hause" stays gehen). A capital letter mid-sentence prefers the noun. The word is highlighted with
   the CSS Custom Highlight API, so nothing moves.
2. **Explain a selected phrase** (default on; shown only where Codex works, i.e. the owner on the XPS). Select
   words → a chip under the selection ("Explain", plus "Look up" for one word) → a side panel (landscape on
   tablet/desktop) or bottom sheet (portrait): meaning, base form to memorise (e.g. "festhalten + Akk."), literal
   translation and parts, grammar notes, register, another example with audio, source line
   ("ChatGPT (Codex) · model · 8.5 s · may contain mistakes"). The popover's Explain button does the same for one
   word in its sentence. No local-model fallback: failure shows a short message with "Try again".
3. **Add looked-up words to Review** (default off → an "Add to Review" button; on → added when a word is tapped
   or a phrase explained, with Undo). Cards are recognition cards (German front, the sentence it came from under
   it, English behind); adding the same word again adds the new sentence (max 3) instead of a second card.
   Undo deletes only reading-help cards never reviewed.
- **Exam conditions:** no reading help inside a running exam activity (`data-lookup="off"`); it is back on the
  result screen.
- **Today:** German exam courses had no way into Review at all (the lesson list is hidden for exam courses).
  Today now shows "N words to review" there when cards are due.

## How it works
- `lingua-agent download dictionaries --lang de` streams
  `kaikki.org-dictionary-German.jsonl.gz` (English Wiktionary's German entries, 99 MB download, 1.1 GB unpacked)
  through gunzip into `${shared_data_dir}/dict/de.sqlite`; the raw extract is never written. Result on the XPS:
  **84,261 entries, 665,698 forms, 43 MB, 110 s, 61 MB RAM**. Skipped: names, symbols, affixes; diminutives,
  obsolete/archaic table forms, article-including adjective forms and compound tenses. "Form of"/"alternative
  form of" pages become forms of their lemma (ranked above inflection-table forms). Schema version in `meta`;
  the lookup refuses an index with another version.
- `GET /api/look/status|word`, `POST /api/look/explain`, `POST/DELETE /api/look/cards` (`api/look_routes.py`).
  Explain uses `CodexProvider` with a strict schema (`dictionary/explain.py`), owner only and only with
  `LINGUA_FEEDBACK_PROVIDER=codex`; cached per phrase+sentence in `${data_dir}/look/explain/`.
- The web layer is one component mounted in the shell (`components/ReadingHelp.tsx`): document-level click,
  pointermove and selectionchange listeners plus `caretPositionFromPoint`, so no reader had to change.
  The sentence sent as context is the target-language text of the block around the word (glosses and
  transliterations are left out).

## Checks
- pytest (after rebase on main 3344a04) all passed (8 new in `tests/test_look.py`), ruff clean, `tsc -b`, eslint, `vite build` (temp outDir) clean.
- Scratch server :8003 + Vite :5183 with the real 43 MB index, at Tab S7 landscape (1204×585) and portrait
  (753×1036): tap "ankam" → ankommen (kommt an · kam an · ist angekommen); hover opens and closes; Add to
  Review → card with its sentence, shown in Review (front + sentence, reveal → meaning); one real Explain call
  ("ein Brett festzuhalten", gpt-6.2-sol, 8.5 s) in the side panel and the portrait sheet; placement run blocks
  lookups. **Not checked on the tablet itself** (real touch, Android's own selection menu next to the chip).

## For lingua-manager (merge and install, on Arash's go)
- Merge, then build in place as usual. Install the index into the live data dir (disk: +43 MB; check
  `free -h` first, ~60 MB RAM, ~2 min):
  `LINGUA_DATA_DIR=<live data dir> lingua-agent download dictionaries --lang de`
  (or copy `.scratch/dev-data/dict/de.sqlite` from this worktree into `<live data dir>/dict/`). Restart not
  needed for the index (opened lazily; a newer file is picked up by mtime), but the code needs the restart.
- Touches shared files lightly: `Settings.tsx` (one import + one line in the Reading group), `Today.tsx` (one
  block), `Review.tsx` (recognition direction + example), `ExamActivity.tsx` (one attribute), `App.tsx`,
  `api/main.py`, `api/routes.py`/`schemas.py` (`CardOut.example`).

## Decisions for Arash
- Defaults: tap-for-meaning on, Explain on, auto-add off. Say if auto-add should start on.
- Lookups are allowed in lesson/unit quizzes in the Player (they are practice); only exam activities block them.
- Listening transcript lines are buttons (tap = play), so words there can't be tapped for meaning.

## Follow-ups (not done)
- STAGE: passive → active stages can build on the `look` / `look:word` / `look:phrase` card tags and the
  recognition direction.
- Frequency rank (e.g. OpenSubtitles list) to rank homographs better ("die" shows der/article first, fine; rarer
  cases may not be); tutor `lookup_word` tool; other languages (`SOURCES` only has `de`).
