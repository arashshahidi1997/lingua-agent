---
title: "lingua: German Library (8 public-domain stories with Piper audio) and more B1 Sprechen prompts (LIBDE)"
date: 2026-12-05
timestamp: 20261205-034754
tags: [handoff]
series: de-b1
branch: "claude/libde-00496c"
status: open
refs: [src/lingua_agent/course/data/library/de-en-b1/, src/lingua_agent/course/data/talk/de-en-b1/sprechen.yaml, src/lingua_agent/course/models.py, src/lingua_agent/course/store.py, src/lingua_agent/course/cloze.py, src/lingua_agent/course/talk.py, src/lingua_agent/course/listening.py, src/lingua_agent/voice/piper.py, src/lingua_agent/api/course_routes.py, src/lingua_agent/cli.py, web/src/views/Library.tsx, web/src/views/StoryReader.tsx, web/src/views/ClozeReader.tsx, web/src/views/ChatbotPrompt.tsx, web/src/components/ui.tsx, web/src/components/PlayButton.tsx, web/src/lib/speech.ts, web/src/lib/course-api.ts, tests/test_library_de.py]
---

# German Library + Talk for B1 (LIBDE)

Branch `claude/libde-00496c` (worktree `.claude/worktrees/libde-00496c`). Not pushed, not deployed, no live restart.
lingua-manager merges and builds.

## What Arash gets
- **Library → Stories (German)**: COURSEDE's unit stories first (they unlock with their unit), then a
  **Classic stories** section: eight short public-domain texts, easiest first, always open. Each row shows the level, the English
  title and a one-line intro. The reader shows the intro, a difficulty note, English line by line (toggle), audio
  per line and Play all, shadowing, and at the bottom the source, the licence and exactly what was changed.

  | # | Text | Author, edition | Level | Lines | Narrator |
  |---|---|---|---|---|---|
  | 1 | Der süße Brei | Grimm, KHM 1857, no. 103 | A2 | 10 | kerstin |
  | 2 | Die Sterntaler | Grimm, KHM 1857, no. 153 | A2 | 14 | kerstin |
  | 3 | Der alte Großvater und der Enkel | Grimm, KHM 1857, no. 78 | A2 | 11 | kerstin |
  | 4 | Die Wichtelmänner (first tale only) | Grimm, KHM 1857, no. 39 | A2–B1 | 23 | kerstin |
  | 5 | Das Hirtenbüblein | Grimm, KHM 1857, no. 152 | A2–B1 | 14 | thorsten |
  | 6 | Der kluge Richter | Hebel, Schatzkästlein 1811 | B1 | 24 | thorsten |
  | 7 | Kannitverstan | Hebel, Schatzkästlein 1811 | B1+ | 31 | thorsten |
  | 8 | Vor dem Gesetz | Kafka, Selbstwehr 1915 | B1+ | 32 | thorsten |

  All public domain: the authors died in 1826–1924 and every text was first published before 1925 (so also PD in
  the US). Text from the German Wikisource transcriptions (PD originals). Spelling modernised to the 1996 rules,
  punctuation around speech modernised, numbers and "Thlr." written out for the audio, two transcription slips
  corrected in Der kluge Richter; wording otherwise unchanged. Every change is listed in the story's `source.changes`.
  English glosses, intros and difficulty notes are mine (CC BY 4.0), `review: pending`.
- **Fill the gaps works for German** (before: no gaps at all for German). Rule-based German word lists: verbs
  (sein/haben/werden, modals, frequent narrative verbs), prepositions with contractions (a preposition that ends the
  clause is a separable particle and is skipped), and "Articles & connectors" (der/ein…, dass, weil, als, ob, …).
  Answers ignore case and accept ae/oe/ue/ss. German text uses Literata there instead of the Persian face.
- **Audio**: `/api/tts` takes `voice=female`, which uses the installed female extra voice (kerstin, CC0, the one
  HOR installed for Hören) and falls back to thorsten. Stories with a female narrator send it; Persian is unchanged.
  `lingua-agent voices render-stories [course]` pre-renders every line into the TTS cache.
- **Talk (copyable prompts; Talk stays off by default)**: six more Goethe B1 Sprechen scenarios added to TALK's
  `sprechen.yaml` (no duplicates; `exam: true` so COURSEDE's Exam tag shows, `review: pending`): Teil 1 plan a course outing (Lena), visit a colleague in hospital (Sophie);
  Teil 2 present "Sport: im Verein oder allein?", "Brauchen Kinder ein Smartphone?", "Wohnen: in der Stadt oder auf
  dem Land?"; Teil 3 feedback and a question on Lena's city/countryside talk, then answer her question about sport.
  TALK's three got clearer list titles ("Plan a farewell party", "Present: shopping online or in a shop?",
  "Feedback on working from home"). Nine in all, ordered Teil 1 → 3.
- **The copyable prompt was Persian-shaped** and is now right for German: it called a B1 learner "a beginner",
  asked for a transliteration line, and dropped the exam task rules and the card. Now: "intermediate learner (B1)",
  German only with English for hard words, the task rules and the task card included, exam-style feedback on "end"
  (task, interaction, range, mistakes, phrases to use). The screen shows the task card and a format line from the
  server. Persian prompts are unchanged (three-line format, words list).
- **Course selector**: checked in the browser that switching Path → Course to German switches Library (Stories,
  Grammar, Audio, Your lessons), Talk, Today and the pair chip. All views read the pair; no change was needed beyond
  the cloze fonts and the Persian-only hint line in Fill the gaps.

## How it works
- Stories live one per file in `course/data/library/<course>/*.yaml` (loaded like `exam/` and `talk/`, mtimes in
  the cache key), so COURSEDE's edits to `de-en-b1.yaml` don't conflict. `unit: ""` = always open.
- New optional `StoryDef` fields: `level`, `intro`, `difficulty`, `source` (author, work, year, url, licence,
  changes), `review`. `StorySummary`/`StoryOut` carry them; `Row` got an optional wrapping `note` line.
- `piper.synthesize/is_cached` take an optional `model`; `listening.female_voice()` finds the extra voice.

## Rebase onto main b8de1e6 (COURSEDE, STAGE, NEWS, PHRASE merged)
- Conflicts resolved, keeping both sides: `store.py` loads `units/` and `library/`; `cli.py` has `render-phrases`
  and `render-stories`; `StoryDef.review` uses COURSEDE's `Review` type; `ui.tsx` keeps `ExamTag` and adds
  `Row.note`; `chatbot_prompt` keeps my level-aware opening line instead of COURSEDE's "I'm learning at level B1".
- COURSEDE's tests pinned three Sprechen scenarios and "every story has a unit"; updated for nine and for
  Library stories (`unit: ""` with a `source`).

## Checks
- After the rebase: `ruff` clean; full pytest 252 passed (5 new in `tests/test_library_de.py`); tsc, eslint, vite build clean.
- `tsc -b`, `eslint src`, `vite build` (worktree `web/dist`, node_modules symlinked from the main checkout) clean.
- Scratch server :8013 (`.scratch/dev-data`, voices copied from the live data dir, read only): Library list and
  reader at desktop and Tab S7 portrait (753×1036), TTS request carries `voice=female` and returns kerstin audio,
  source footer, Fill the gaps (German focus labels), Talk list and a prompt screen. No console errors.
- `voices render-stories de-en-b1` in scratch: 159 lines in ~70 s. Whisper (small) word mismatch on the first six
  lines of each story: 5–16 %, Kannitverstan 22 % (old words and Dutch place names); listened to none myself.
  Piper prints "Missing phoneme from id map: ̧" for some kerstin lines (a combining cedilla from espeak); the audio
  still renders.

## For lingua-manager (merge and ship, on Arash's go)
- Merge, build in place. After the restart, warm the audio cache in the live data dir (≈70 s, little RAM):
  `lingua-agent voices render-stories de-en-b1` (kerstin is already installed there).
- Shared files touched lightly: `course_routes.py` (story fields, tts `voice`, prompt `format_note`), `store.py`
  (library loader), `cloze.py`, `talk.py` (`chatbot_prompt`), `ui.tsx` (`Row.note`), `PlayButton.tsx`, `speech.ts`,
  `course-api.ts`, `ClozeReader.tsx`, `ChatbotPrompt.tsx`, `StoryReader.tsx`, `Library.tsx`.
- Dev server for this branch: port 8013 with `LINGUA_DATA_DIR=.scratch/dev-data PYTHONPATH=src` (no launch.json change committed).

## Decisions for Arash
1. Review the eight stories' English glosses and notes (and whether Kannitverstan, the longest, should be cut).
2. Review the six new Sprechen scenarios' German (du/Sie choices as in TALK's).
3. Today suggests the current unit's story (COURSEDE); the classics are only in the Library. Say if Today should
   also offer the next unread classic.

## Follow-ups (not done)
- Story progress (read / not read) for the classics, and a "next classic" pick.
- Comprehension questions per story (Lesen-style true/false with evidence lines).
- More texts if wanted: Hebel "Unverhofftes Wiedersehen" (B1+), Grimm "Die Bremer Stadtmusikanten" (B1).
