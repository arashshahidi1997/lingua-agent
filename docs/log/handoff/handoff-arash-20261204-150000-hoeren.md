---
title: "lingua: German B1 slice 3, Hören (four Goethe listening formats, Piper multi-voice audio)"
date: 2026-12-04
timestamp: 20261204-150000
tags: [handoff]
series: de-b1
branch: "claude/de-b1-hoeren-f769d1"
status: open
git_commit: "c1b88ce"
refs: [src/lingua_agent/course/listening.py, src/lingua_agent/course/exam.py, src/lingua_agent/course/data/exam/de-en-b1/hoeren.yaml, src/lingua_agent/api/listening_routes.py, src/lingua_agent/api/exam_routes.py, src/lingua_agent/course/store.py, src/lingua_agent/cli.py, web/src/views/ListeningParts.tsx, web/src/lib/listening.ts, web/src/views/ExamActivity.tsx, web/vite.config.ts, tests/test_listening.py]
---

# German B1 Hören (slice 3 of docs/plan-de-b1.md)

Built on branch `claude/de-b1-hoeren-f769d1` (worktree), rebased onto main `c1b88ce`. Not pushed, not deployed, no
live restart. lingua-manager merges it after GB3 (Schreiben).

## What Arash gets
- **Hören · full practice set 1** (`hoeren-1`, kind `listening`, 30 items): Teil 1 five short texts heard
  twice (true/false + a/b/c each), Teil 2 a guided tour heard once (5 × a/b/c), Teil 3 a bus conversation heard
  once (7 × richtig/falsch), Teil 4 a radio discussion heard twice (8 statements → Moderator / Frau Hartmann /
  Herr Kowalski).
- **Hören · short check** (`hoeren-probe`, 4 items, 2 clips): the listening probe for placement.
- **Hören · who says what** (`hoeren-speakers`, 5 attributions): a short Homeoffice discussion.
- All scripts, questions and English explanations are original (CC BY 4.0), `review: pending`. Arash approves
  them per activity with "Review content" (which now shows the transcripts and plays the audio).

## How it works
- **Content** lives in `course/data/exam/de-en-b1/hoeren.yaml`, merged into the course by `store._load_file`
  (`exam/<course-file-stem>/*.yaml`; the cache key includes those files' mtimes). Kept out of
  `de-en-b1.yaml` to avoid conflicts with GB3.
- **Model** (`exam.py`): `Clip` (speakers with a voice profile, lines), sections with `clips` + `plays` (1 or 2)
  and formats `hoeren-short|info|conversation|discussion`; questions carry `clip`. Empty `choices` mean
  Richtig/Falsch, or the clip's speakers in `hoeren-discussion`. Evidence must quote a transcript line.
  `Submission.plays`/`Attempt.plays` record plays per clip; the server rejects counts over the limit.
- **Skills**: the single `listening` placeholder is replaced by `listening-detail`, `listening-gist` (drill:
  `hoeren-probe`) and `listening-attribution` (drill: `hoeren-speakers`). They show in the skill profile and
  drive Today's recommendation like the Lesen skills (tested: a missed probe item → Today recommends the probe).
- **Audio** (`course/listening.py`): each line is synthesised with Piper, resampled for the profile's pitch and
  speed, joined with pauses, encoded to Opus (ffmpeg; WAV fallback) and cached in
  `${shared_data_dir}/listening_cache/<hash>` with line start times. The URL carries the hash
  (`/api/courses/de-en-b1/exam/<activity>/audio/<clip>?v=…`), so edits re-render. All 11 clips: ~2.5 MB,
  ~90 s to render on the XPS. **Pre-render before Arash uses it:** `lingua-agent voices render-listening`
  (add `--check` to transcribe each clip with faster-whisper and list mismatches).
- **Player** (`ListeningParts.tsx`): questions are visible before playing; plays from the start only, no
  seeking; pause/resume allowed; a play counts when sound starts (a failed start isn't counted). Clips are
  downloaded whole before "Begin" (through a new service-worker CacheFirst rule, `lingua-exam-audio`), so a
  dropped connection can't cut a play short and replays work offline. Answers, section and play counts are kept
  in localStorage per activity version, so a reload neither loses answers nor gives extra plays; cleared on
  submit.
- **After submission**: transcripts (`GET …/transcripts`, only after an attempt or for the owner), free replay
  with a 0.8× option, tap a line to hear it, the current line highlighted; each clip next to its questions.

## Voices: proposal for Arash
Now every speaker uses `de_DE-thorsten-medium` (CC0) with six profiles (m1–m3, f1–f3) that vary pitch
(0.9–1.3×) and speed. faster-whisper (small) transcribes the pitched voices almost word for word; the remaining
mismatches are mostly numbers written as digits.
- **Proposed: `de_DE-kerstin-low`** (CC0, real female voice, 16 kHz). Profiles f1–f3 use it automatically
  when installed:
  `lingua-agent voices download de --extra --voice de/de_DE/kerstin/low/de_DE-kerstin-low`
  (goes to `voices/de/extra/`, so the default German voice stays thorsten). Tested in a scratch dir only:
  works, slightly less clear than pitched thorsten by the whisper check (e.g. Teil 2 3% → 7% word mismatch),
  but sounds like a woman. Then re-run `render-listening`.
- Later option: `de_DE-mls-medium` (CC BY 4.0, 236 speakers, needs attribution and picking speaker IDs by ear;
  profiles support `speaker_id`).
- Not proposed: pavoque (CC BY-NC-SA), ramona / eva_k / karlsson (M-AILABS dataset, licence "see URL").

## Checks
pytest (190 passed after the rebase on main c1b88ce, 6 new in `tests/test_listening.py`), ruff clean, `tsc -b`, eslint and `vite build` clean.
Dev server on :8002 with scratch data, at Tab S7 landscape (1204×585) and portrait (753×1036): audio
preloads, play counted and persisted, pause/resume not counted, reload resumes with the remaining plays,
submit → score, transcripts, tap-to-seek. **Not checked on the tablet itself**, and audio wasn't listened to
by a person.

## For the merge (lingua-manager)
- Rebased onto main `c1b88ce` (GB3 Schreiben, GGL grammar, STYLE). Conflicts were three one-line unions
  (`api/main.py` routers, `api/exam_routes.py` import, `ActivitySummary.kind` in `course-api.ts`). Listening
  attempts are ordinary exam attempts, so GB3's module alternation (Schreiben after an exam activity) and
  STYLE's `sessions_done` include them; the Today test now expects that alternation. The listening views use
  only theme tokens and render in Berliner Blau (checked in dark mode at 1204×585).
- The course description in `de-en-b1.yaml` still says "Train for the Lesen module"; worth updating at merge.
- Placement: the listening probe is a separate drill recommended on Today while listening is unassessed; it
  isn't inside the `placement` activity (that would bump its version and collide with GB3).

## Next
1. Arash: listen to a few clips and approve or correct them (Review content); decide on kerstin.
2. After the merge: run `lingua-agent voices render-listening` on the XPS live data dir before he starts.
3. Tablet check of one- and two-play behaviour and the offline cache.
4. More packs (`hoeren-2`, …) follow the same YAML shape; the `--check` flag catches TTS misreadings
   (write "Doktor", ordinals and years in words: Piper reads "Dr." as letters and "23." as a cardinal).

## Update (2026-12-04, after the merge as 405badf)
Arash approved `de_DE-kerstin-low` (CC0) for the female roles. Profiles f1–f3 use it (male m1–m3 stay on
thorsten); `listening.EXTRA_VOICES` names it, `lingua-agent voices download de --listening` fetches it into
`voices/de/extra/`, `voices list` shows whether it is installed and `voices render-listening` warns when it is
missing. Live data dir on the XPS: `~/dev/learn/lingua-agent/.lingua-agent` (the service's working directory).
