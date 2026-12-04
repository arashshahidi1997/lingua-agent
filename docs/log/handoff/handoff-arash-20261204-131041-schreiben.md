---
title: "lingua: German B1 slice 2, Schreiben, and the Codex (ChatGPT) feedback provider (GB3)"
date: 2026-12-04
tags: [handoff]
series: de-b1
branch: "main"
status: open
refs: [src/lingua_agent/course/writing.py, src/lingua_agent/course/writing_feedback.py, src/lingua_agent/ai/codex_provider.py, src/lingua_agent/api/writing_routes.py, web/src/views/WritingTask.tsx, docs/providers.md]
---

# German B1 Schreiben (GB3)

Slice 2 of `docs/plan-de-b1.md`. Committed on main, not pushed, live unit not restarted.

## What is there
- **Six original tasks**, two per Goethe B1 writing type, in `de-en-b1.yaml` under `writing:`: informal email
  (~80 words, 20 min: *Lena / neue Stadt*, *Jonas / verpasste Feier*), forum opinion (~80 words, 25 min:
  *Supermärkte am Sonntag*, *Smartphones für Kinder*), formal email (~40 words, 15 min: *Vermieterin / Termin
  verschieben* (the placement probe), *Kursleiterin / neue Kurszeit*). Each has the German task text, points,
  useful phrases, an original model answer and English notes. All `review: pending`; Arash approves each in
  the app (Path → task → Review content), which also makes it visible to guests.
- **Writing screen** (`web/src/views/WritingTask.tsx`): task card, textarea (spell check off, as in the exam),
  live word count (green within 80–125 % of target), pacing timer that keeps counting past zero, Submit.
  The draft and its start time live in localStorage until submission, so a reload or closed tab loses
  nothing and the timer continues. After submitting: checklist (task points + type-specific items), 5-criterion
  rubric (task points, coherence/connectors, register, vocabulary, grammar; not yet / partly / met), model
  answer with notes and phrases, "Get feedback", "Revise this text" (a revision is linked to the original
  and counts as practice, not independent evidence). Earlier texts are listed on the task's start screen.
- **Skill profile**: the Schreiben signal now comes from the self-review (label "Schreiben · self-assessed"):
  any "not yet" or mostly "partly" → needs practice; good on two different tasks (first attempts) → consistent.
- **Today**: after a completed placement, part 2 is the short formal email (probe). After that, Today
  alternates: after a reading activity it offers a writing task (untried type first) until writing is
  consistent; after writing it goes back to the reading logic. A skipped placement does not trigger the probe.
- **Feedback provider `codex`** (`src/lingua_agent/ai/codex_provider.py`, `docs/providers.md`): ChatGPT via
  `codex exec` with codex-run's guards, `--ephemeral`, strict output schema, one call at a time, OPENAI_*
  stripped from its environment. Owner only. Fallback: the configured AI provider (qwen on the XPS), then the
  rubric. Corrections must quote the learner's text; ungrounded ones are dropped and counted.
- `web/index.html` viewport now has `interactive-widget=resizes-content`, so on Android Chrome the layout
  shrinks above the on-screen keyboard and fixed footers (this one, and the Cloze reader's) stay visible.

## Measured
- Codex, real calls on the dev server: 17.0 s and 18.1 s (`gpt-6.2-sol`, effort low). Correct and grounded on
  a seeded formal email (weil + verb position, du→Sie, casual apology).
- qwen2.5:7b fallback: 404 s, missed the weil error, rated grammar "met", one false correction. The UI marks
  local-model feedback as unreliable.
- Dev server (:8001, scratch `.scratch/dev-data`), tablet sizes: 753×1036 portrait and 1204×585 landscape
  (two columns, task stays visible while typing), and keyboard-shrunk layouts 753×650 and 1204×270: header,
  text and the footer with word count + Submit stay on screen. Draft + timer survive a reload. No console errors.
- pytest (184), ruff, web build and lint pass. New tests: `tests/test_writing.py`.

## Not verified
- The real on-screen keyboard on the Tab S7 (emulated by resizing). Check once on the device.
- Codex under the systemd unit (PATH and HOME there should work: `~/.local/bin` is on the user PATH and the
  provider also falls back to `~/.local/bin/codex`).

## For Arash
1. **To turn on ChatGPT feedback live**, add to `~/.config/systemd/user/lingua-agent.service`:
   `Environment=LINGUA_FEEDBACK_PROVIDER=codex`, then `systemctl --user daemon-reload`, rebuild the web app
   (`npm --prefix web run build`) and restart the unit. Optional: `LINGUA_CODEX_TIMEOUT` (default 120 s),
   `LINGUA_CODEX_MODEL`, `LINGUA_CODEX_EFFORT` (default low).
2. **qwen as fallback**: it is on (as asked), but it failed the quality check above and takes ~7 min.
   Keep it, or drop the fallback so a Codex failure goes straight to the rubric? (Small change.)
3. Review the six tasks' German (model answers, task texts) and approve them.

## Next
- Hören slice (plan step 3). Server-side draft sync (drafts are per device now). A revision diff view.
