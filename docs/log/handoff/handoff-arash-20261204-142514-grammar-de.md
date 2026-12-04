---
title: "lingua: German topics in the Grammar Lab + one-place highlights (GLDE)"
date: 2026-12-04
timestamp: 20261204-142514
tags: [handoff]
series: de-b1
branch: main
status: open
refs: [src/lingua_agent/course/grammar.py, src/lingua_agent/api/course_routes.py, src/lingua_agent/course/data/grammar/de-en-b1.yaml, src/lingua_agent/course/data/grammar/fa-en-a1.yaml, web/src/views/GrammarTopic.tsx, web/src/lib/course-api.ts, tests/test_course.py]
---

# German topics in the Grammar Lab (GLDE)

Committed on main in the shared checkout. Not pushed, no web build into web/dist, no live restart: the live app
shows this after the usual rebuild + restart (lingua-manager).

## What Arash gets
- **Library → Grammar** with the EN → DE pair lists the 12 German B1 topics (2f83669) as drafts for review; open one
  and it reads left to right, examples and answers in Literata, highlights and buttons in the Berliner Blau
  tokens (no Persian title, no RTL, no transliteration line, no stray "·" before the gloss). The answer box says
  "in German".
- **Approve for everyone / Back to draft** works for German topics exactly as for Persian (checked in the app on a
  scratch data dir, and in a test).
- **German answer checking** (server side, `grammar.check_answer`): exact match first; otherwise it is accepted
  with a gentle note when only the capitals differ ("Mind the capitals"), when ae/oe/ue/ss stand for ä/ö/ü/ß
  ("Accepted: … In the exam, write ä, ö, ü, ß"), or when the final full stop is missing. A different word
  (konnten for Könnten, hatte for hätte) stays wrong. Quotes, spaces and space-before-punctuation are normalised.
  Choose tasks stay exact. Persian checking is unchanged.
- **Highlight bug fixed for both languages (GRF item 1)**: highlights are resolved on the server into `marks`
  (UTF-16 offsets), one place per `hl` entry: a whole-word match wins, `هست|م` anchors with context before the bar,
  `|ab|.` with context after; the same entry listed twice marks two places. «من خسته هستم» now marks only the
  ending of «هستم». A test checks that every `hl` entry in both YAMLs means exactly one place.

## Content edits
- fa-en-a1: `g-endings` «من خسته هستم» → `هست|م`; `g-past` lists the stem twice (`رفت`, `رفت` …) so it stays
  marked in both the infinitive and the past form, as before.
- de-en-b1: `ab.`, `an.`, `teil.` → `|ab|.`, `|an|.`, `|teil|.` (the particle without the full stop).
- Also: the practice prompt wrapper is a `<div>` now (React warned about `<p>` inside `<p>` for both languages).

## Decisions for Arash
- Capitals: accepted with a note rather than marked wrong. Goethe Schreiben does count noun capitals; if you want
  them strict, it is one line in `_check_latin` (`_LENIENCY`).
- German topics have no `unit`, so they show in Library → Grammar, not on the Path. Linking them to Path units is
  a content decision for later.

## Checks
pytest (all) + ruff green; tsc, vite build into a temp outDir, eslint green; in the app (dev server :8001 on
.scratch/dev-data + vite): Persian endings topic, German Konjunktiv II discover → rule → practice with "koennten",
approve and back to draft.

## Left for GRF
GRF items 2–4 (no transliteration answers, word chooser / hint toggles, «را» bidi in the list) are untouched.

## Follow-up (same day): Arash's answers
- **Capitals count as wrong** for German, with the note kept ("Only the capitals are off: Könnten"); the note now
  shows on a wrong answer too. ae/oe/ue/ss and a missing final full stop stay accepted with a note.
- **German topics on the Path**: the German course has no units, so the Path (ExamPath) gets a **Grammatik**
  section after the activities, listing every topic (draft / done / best score), opening the Grammar Lab.
- **Mistakes link to the rule behind them**:
  - Exam questions may name `grammar: <topic-id>`; otherwise their skill gives it (`exam.GRAMMAR_OF_SKILL`,
    today only `connectors → g-connectors`, which covers the placement V2/Nebensatz items and the connectors
    drill). Results carry it (`ItemResult.grammar`, `Key.grammar`), and a missed item shows
    "Rule card · <topic>" under its explanation (opens on top of the results; Back returns to them).
  - Signals that need practice carry the topic behind their latest misses; the overview lists them
    (`Overview.grammar`, only topics this learner may open: drafts for the owner only), and **Today** shows
    "The rule behind your latest mistakes" with up to two rows.
  - A test checks every `grammar` link names a real topic.
- Not linked yet: reading/listening skills (no matching topic) and Schreiben feedback (the grammar criterion has
  no topic ids); tag more questions with `grammar:` as topics and items grow.
- Checked in the app (scratch data): Path Grammatik section, connectors drill with one miss → rule-card link →
  topic, Today row. pytest 198 passed, ruff, eslint, tsc, vite build into a temp outDir (memory was at 5.6 GB
  available during the build, just under the 6 GB line).
