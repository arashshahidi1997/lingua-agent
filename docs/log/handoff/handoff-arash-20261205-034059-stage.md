---
title: "lingua: vocabulary stages (STAGE): exposed → passive → semi-active → active"
date: 2026-12-05
timestamp: 20261205-034059
tags: [handoff]
series: de-b1
branch: "claude/stage-25c8c1"
status: open
git_commit: "7e85f8e"
refs: [src/lingua_agent/srs/stages.py, src/lingua_agent/srs/use_it.py, src/lingua_agent/api/stage_routes.py, src/lingua_agent/course/data/stage/de.yaml, src/lingua_agent/api/routes.py, src/lingua_agent/models/srs.py, web/src/views/Review.tsx, web/src/views/UseIt.tsx, web/src/views/Today.tsx, web/src/lib/stages-api.ts, tests/test_stages.py, docs/decisions.md]
---

# Vocabulary stages (STAGE)

Arash asked (2026-12-05) for cards that climb from passive exposure to active use, with his four labels.
Built on branch `claude/stage-25c8c1` (worktree), rebased on main 611c4f4 (after COURSEDE).
Not pushed, not deployed, no live restart, live data untouched.

## How the five steps map onto the four stages
| Stage (UI label) | Step on the card | Shown by | Review asks next |
| --- | --- | --- | --- |
| Exposed | seen | met in reading/listening (LOOK, NEWS) | recognise: German → English |
| Passive | recognised | Good/Easy on recognise | recall: English → German |
| Semi-active | recalled | Good/Easy on recall | cloze in a fresh sentence (type the form) |
| Semi-active | used | Good/Easy on the cloze | "Use it" on Today: write (or say) a sentence |
| Active | produced | sentence accepted (ChatGPT or own checklist) | maintenance: cloze and recall in turn |

- Rules: Good/Easy on the next drill → one step up. Hard → no change. Again on a drill the card had
  already passed → one step down (never below seen). Again on the next drill only reschedules.
  "Use it" not accepted → no change (it is the hard one).
- **Scheduling (D14 in docs/decisions.md): one SM-2 schedule per card, not per stage.** A stage is one
  memory of one word; per-stage schedules would multiply reviews up to 4× a month before the exam. On a
  promotion the interval is capped at 3 days so the harder drill comes back soon. (The app runs SM-2,
  not FSRS; D6's FSRS swap would keep this rule.)
- Migration: no data rewrite needed. Cards without a step derive it when read: reading-help cards seen
  (recognised once answered); course, Talk and own-text cards recognised (recalled after 2 correct recalls
  in a row). So Persian cards keep their recall drill; without a sentence bank for Persian they stay at
  recall until ChatGPT writes fresh sentences. `lingua-agent review stages --target de --migrate` writes
  the step into the files (optional).
- Fresh cloze sentences: 40 B1 words × 2 original sentences in `course/data/stage/de.yaml` (CC BY 4.0,
  `review: pending`), matched by lemma (articles/"sich" stripped). For other words, on promotion to
  semi-active the owner's server asks ChatGPT (Codex) for 3 sentences in the background, cached on the card
  (`source: model`, `review: pending`, labelled in the UI). The sentence the word was read in never counts as
  fresh. No sentence → recall instead. `review stages --target de --sentences` fills them in bulk.
- "Use it": owner + `LINGUA_FEEDBACK_PROVIDER=codex` → ChatGPT judges good / almost / not yet with a
  minimal correction (only "good" promotes). Otherwise (guests, Codex down) a checklist (meaning, form,
  verb position, true for me) and an original example; every line ticked → "I used it well" counts,
  marked self-checked. A mic button dictates (browser speech-to-text, as in Talk) for "say it".

## API (also in the shared notes folder, STAGE-api.md)
- `stages.add_word_card(settings, lang, support, text, meaning, sentence, stage="exposed", source="news", kind)`
  / `POST /api/cards` → one card per word (LOOK's `card_look_<hash>` id, so a word from NEWS and from
  reading help is one card; the stage never goes down; tag `src:<source>`). LOOK's `/api/look/cards` now
  goes through it.
- `stages.stage_counts(settings, target, course_id=None)` / `GET /api/cards/stages?target=de[&course=]` →
  total and due per stage, plus `by_source` (`course:<id>`, `reading`, `src:news`, `talk`, `own`). With a
  course: that course's cards plus the language's course-less cards.
- `GET /api/cards/due?stage=` (per-stage Review); `CardOut` gains stage, step, drill, target, meaning, cloze;
  `POST /api/cards/{id}/review` takes `drill` (offline queue carries it; old queue entries infer it) and
  returns stage_before/after; ReviewEvent records drill and step_before/after (for STATS).
- `GET /api/stages/use-it?target=de`, `POST /api/stages/use-it/{id}` (model, 503 → checklist),
  `POST /api/stages/use-it/{id}/self`.

## UI
- Review: a stage row (All · Exposed · Passive · Semi-active · Active, with due counts) above the cards;
  a badge "Passive · recall" on each card; the cloze card (type the gap, Enter checks; exact = Good
  suggested, capitals/umlaut spelling off = Hard suggested, wrong = Again); "word: Passive → Semi-active"
  after a move. NEWS cards now show their sentence too (example shown for every recognition card).
- Today: the review row shows the due mix ("2 exposed · 1 passive · 2 semi-active · 1 active") and a
  "Use it · <word>" row (one a day; "done for today" afterwards), on exam and lesson courses.

## Checks
- pytest all passed (11 new in `tests/test_stages.py`, LOOK tests unchanged), ruff clean, `tsc -b`, eslint,
  `vite build` (scratch outDir) clean, after the rebase.
- Scratch server :8012 (`.scratch/stage-data`, mock provider) at Tab S7 landscape 1204×585 and portrait
  753×1036: Today rows; Review exposed → Good → "Exposed → Passive" with counts updating; Semi-active tab
  cloze (wrong answer, translation, Again suggested); Use it self-check → Semi-active → Active, Today shows
  "done for today"; no console errors. **Not checked:** a real ChatGPT "use it" call or sentence
  generation (fakes in tests), the tablet itself (touch keyboard in the inline gap), dictation.

## For lingua-manager
- Touches shared files: `Today.tsx` (rows; conflict with COURSEDE resolved), `Review.tsx` (rewritten
  around a session component), `api/routes.py` (`_card_out`, due, review), `schemas.py`, `models/srs.py`
  (new optional fields: old JSON loads unchanged), `look_routes.py`, `cli.py`, `App.tsx`, `nav.ts`.
- Merge, build in place, restart (Arash's go). No data migration is required.

## Decisions for Arash
- One schedule per card (D14) and the promotion/demotion rules above. Say if a step should need two
  correct answers on different days instead of one (slower, sturdier).
- Self-check counts as "active" (marked self-checked in the review log). Say if only ChatGPT-checked
  sentences should make a word active.
- The 80 cloze sentences need a fluent reviewer (`review: pending`).

## Follow-ups (not done)
- STATS can read `stage_counts` and ReviewEvent.drill/step_*; NEWS should call `add_word_card(stage="exposed", source="news")`.
- Speaking "use it" with a recording and pronunciation feedback (now dictation → text only).
- Persian sentence bank; a cloze for phrases with separated parts (two gaps).
