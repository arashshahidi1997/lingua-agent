---
title: "lingua: German course beyond the exam (COURSEDE): German · Deutsch, units 1–3, exam work labelled"
date: 2026-12-05
timestamp: 20261205-033807
tags: [handoff]
series: de-b1
branch: claude/coursede-003087
status: open
refs: [src/lingua_agent/course/data/units/de-en-b1/, src/lingua_agent/course/store.py, src/lingua_agent/course/models.py, src/lingua_agent/api/course_routes.py, src/lingua_agent/course/data/grammar/de-en-b1.yaml, src/lingua_agent/course/data/talk/de-en-b1/sprechen.yaml, web/src/views/Path.tsx, web/src/views/ExamPath.tsx, web/src/views/Today.tsx, web/src/views/Talk.tsx, docs/plan-de-b1.md]
---

# German course beyond the exam (COURSEDE)

Committed on `claude/coursede-003087` (worktree `.claude/worktrees/coursede-003087`), based on main 0880640.
Not pushed, no build into web/dist, no live restart (lingua-manager merges and ships).

## What Arash gets
- **Course renamed** to **German · Deutsch**, shown as **A2–B2** on Path and in the course selector. The id stays
  `de-en-b1`, so progress, cards, exam reviews and the grammar/talk/exam files keep working (no migration).
  `level: B1` stays the working level that Talk pitches the tutor at; the display comes from a new
  `level_label` field (with "A2–B2" Talk would have treated it as A-level and kept turns very short).
- **Units 1–3 written** (`course/data/units/de-en-b1/u01-wohnen.yaml`, `u02-arbeit.yaml`, `u03-gesundheit.yaml`):
  Wohnen, Arbeit, Gesundheit. Each has three lessons (words with articles + two phrase lessons, 6–9 items,
  notes in English), a story or dialogue (12–14 lines with glosses), a role-play for Talk and the generated
  checkpoint quiz. All original, CC BY 4.0, `review: pending` (shown as "New unit · pending review").
  Units 4–8 (Reisen, Behörden und Termine, Medien, Freizeit, Beziehungen) are sketched in
  docs/plan-de-b1.md → *Everyday units*.
- **Audio**: Piper speaks every line on demand (`/tts`, cached). In scratch all 127 unit lines rendered with
  de_DE-thorsten-medium in 19 s, none failed. Dialogue lines use the one default German voice.
- **Path**: units on the winding road first; then **Grammatik** (topics no unit carries yet); then a
  **Goethe-Zertifikat B1** section (eyebrow "Exam practice", Exam tag, a line saying it is optional) with
  every activity card tagged **Exam**, the skill profile and the souvenir shelf. A small "Exam · Goethe-
  Zertifikat B1 practice, after the units" button under the header scrolls there.
- **Grammar on units**: g-prepositions-case + g-adjective-endings → Wohnen; g-connectors + g-zu-infinitive →
  Arbeit; g-konjunktiv-ii → Gesundheit. The other 7 stay in Grammatik. Exam "rule card" links still open
  topics directly.
- **Today**: a course with units leads with "Continue · <unit>" (next lesson); the exam recommendation sits
  below as "Exam practice · optional" with the Exam tag. Story, role-play, practice and review rows now
  show for German too. Exam-only courses keep the old layout; Persian is unchanged.
- **Talk**: unit role-plays under "Role-play"; the three Sprechen tasks under "Goethe-Zertifikat B1 ·
  Sprechen", each tagged Exam (`exam: true` in sprechen.yaml, `ScenarioSummary.exam`).
- Screen titles: exam activity "Goethe-Zertifikat B1", writing "Goethe B1 · Schreiben".

## Code
- `store._load_file` merges `units/<course>/*.yaml` (`units`, `stories`, `scenarios`) after the course file,
  like the exam/talk extras; their mtimes invalidate the cache. Keeps unit work out of `de-en-b1.yaml`,
  so parallel sessions don't collide there.
- Models: `CourseDef.level_label`; `review` on units, stories, scenarios; `ScenarioDef.exam`. API exposes
  `review` on UnitSummary/StorySummary and `exam`/`review` on ScenarioSummary.
- Talk's ChatGPT prompt says "I'm learning at level B1" instead of "I'm a beginner (B1)".
- `ExamTag` in components/ui.tsx; `GrammarSection` exported from ExamPath and rendered by Path.

## Checks
pytest 216 passed (new: German units and exam labels, unit-file loader, German course API for Path/Today/
Talk/lesson/quiz, Persian Today unaffected; the packaged-course test now loads extras), ruff, tsc, eslint,
vite build into a scratch outDir. In the app (API :8011 on `.scratch/dev-data`, Vite :5183, Tab S7 portrait
753×1036): Path shows the three units with grammar, story, role-play and test-out steps, then Grammatik,
then the Goethe section with Exam tags; the jump button scrolls to it; story *Die Besichtigung* reads and
plays (206 from /tts); Today and Talk as above. Not checked: landscape, and a full lesson run on the tablet.

## Decisions for Arash
1. Today leads with the next everyday lesson and puts the exam recommendation second. With the exam a month
   away you may prefer the exam first: it is one condition (`examOnly`) in Today.tsx.
2. Review the three units (German idiom, facts on Kaution/eAU, difficulty). Approval is by hand for now:
   set `review: approved` (no in-app approve button for units yet).
3. Dialogues use one German voice for both speakers; the Hören voices (kerstin for female roles) could be
   reused for stories later.

## For the merge
- Touches files other sessions may also change: `web/src/views/Path.tsx`, `Today.tsx`, `ExamPath.tsx`,
  `web/src/lib/course-api.ts`, `models.py`, `course_routes.py`, `grammar/de-en-b1.yaml` (5 `unit:` lines),
  `talk/de-en-b1/sprechen.yaml` (3 `exam: true` lines), `de-en-b1.yaml` header (title/level/description).
- PATHDE (later) puts the Goethe section on the road and fixes the border; anchor is
  `section[aria-labelledby="goethe-b1"]`.
