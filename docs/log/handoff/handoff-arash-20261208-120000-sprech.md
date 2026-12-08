---
title: "lingua: Sprechen (SPRECH): finished Talk tasks assessed, timed rehearsals of all three Teile"
date: 2026-12-08
timestamp: 20261208-120000
tags: [handoff]
series: de-b1
branch: "claude/sprech-df59ae"
status: open
refs: [src/lingua_agent/course/sprechen.py, src/lingua_agent/api/sprechen_routes.py, src/lingua_agent/course/data/sprechen/de-en-b1.yaml, src/lingua_agent/api/course_routes.py, src/lingua_agent/stats/skills.py, web/src/views/SprechenRehearsal.tsx, web/src/components/SprechenAssessment.tsx, web/src/views/ExamPath.tsx, web/src/views/TalkChat.tsx, tests/test_sprechen.py]
---

# SPRECH

Branch `claude/sprech-df59ae`, one feature commit rebased on main 94e3e69 (MOCK/OFF; one conflict in
`api/main.py`, both routers kept). Not pushed, not built into web/dist, no live restart.

## What Arash gets
- **Talk completion**: ending a Goethe Sprechen task after at least 4 own turns makes it *finished*: the
  summary call also returns an assessment (task, coherence, vocabulary, accuracy, 0–4 each; pronunciation
  only when turns were spoken, guessed from the transcript) and up to 5 Redemittel that would have helped
  (picked from PHRASE sets for that Teil; unknown ids dropped). The sheet says "Task finished"; too early →
  "not assessed". The Talk list shows "Finished n× · last %".
- **Timed rehearsal** (Talk → Goethe section row, and a Path step): 6 original sets, `review: pending`
  (owner sees them, "Approve for everyone" on the set): 15/5/0 min preparation with all three task sheets,
  slides and phrase lists and a notes box; Teil 1 (3 min), Teil 2 (3 min, slide deck, text per slide),
  Teil 3 (2 min, the partner's short talk with TTS and English, then questions). Clocks run into overtime
  in red instead of cutting off. Owner with Talk's model: partner/examiner replies (typed or tap-mic →
  local Whisper), then an assessment per Teil + overall + times vs target. Guests/no AI: timer, prompts,
  questions one by one, phrase lists. Online only: "Needs a connection" panel.
- **Stats**: Sprechen in exam courses = these assessments (Talk tasks "speaking", rehearsal parts
  "rehearsal"; rehearsals are the exam-format figure, compared with 60% from 6 parts). The
  turns-without-a-correction proxy remains only for non-exam courses (Persian).
- **Path**: Sprechen Teil steps done once a task in that Teil is finished or a rehearsal counted; new
  "Timed rehearsal" step; Glühwein earnable. A timer-only run counts after ≥240 s of speaking.

## Checks
pytest all pass (~301, 4 new in tests/test_sprechen.py, test_stats updated for the new source), ruff,
tsc -b, eslint, vite build into a scratch outDir. Browser (API :8021 scratch data, mock model, Vite :5191,
753×1036): list, prep, Teil 1–3 with the AI, review, Path souvenir, Talk "Task finished" sheet, offline
panel, timer-only run. Not checked: real Codex output quality/latency (assessment = one extra-long call,
expect ~15–30 s), real microphone, tablet, guest UI (API-tested).

## Decisions for Arash
1. Review the 6 rehearsal sets' German (YAML) and approve in the app.
2. One finished rehearsal marks all three Teil steps and earns the Glühwein; say if each Teil should need
   its own finished Talk task instead.
3. MIN_TURNS = 4 for a Talk task to count; a timer run counts after 4 min of speaking.
4. Run state lives only in the open screen: reloading mid-rehearsal loses the client side (the server run
   stays unfinished). Resume is a follow-up if wanted.
