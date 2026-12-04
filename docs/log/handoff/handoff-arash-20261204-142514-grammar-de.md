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
