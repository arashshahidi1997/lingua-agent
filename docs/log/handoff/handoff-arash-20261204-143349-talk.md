---
title: "lingua: Talk with ChatGPT (Codex), German B1 Sprechen tasks, turn-based voice (TALK)"
date: 2026-12-04
timestamp: 20261204-143349
tags: [handoff]
series: de-b1
branch: "claude/de-talk-chatgpt-4e06f9"
status: open
refs: [src/lingua_agent/course/talk.py, src/lingua_agent/course/talk_provider.py, src/lingua_agent/voice/whisper_local.py, src/lingua_agent/api/course_routes.py, src/lingua_agent/course/data/talk/de-en-b1/sprechen.yaml, web/src/views/TalkChat.tsx, web/src/lib/features.ts, web/src/views/Settings.tsx, docs/providers.md, tests/test_talk_chatgpt.py]
---

# Talk with ChatGPT (TALK)

Branch `claude/de-talk-chatgpt-4e06f9` (worktree `.claude/worktrees/de-b1-hoeren-f769d1`), on main `88e81da`.
Not pushed, not deployed, no live restart. lingua-manager merges.

## What Arash gets
- **Settings → AI model → Talk with ChatGPT** (owner, off by default, per browser). Shown only when the server
  has `LINGUA_TALK_PROVIDER=codex` and a Codex sign-in. On: Talk opens the built-in chat; off (and for guests):
  the copyable prompt, as today. `LINGUA_TALK` (local model, everyone) is unchanged and stays off.
- **German B1 Sprechen** as three Talk scenarios (`course/data/talk/de-en-b1/sprechen.yaml`, original content,
  not yet reviewed; scenarios have no review flag): Teil 1 plan a farewell party with Jonas (five card points),
  Teil 2 present "Online einkaufen oder im Geschäft?" to an examiner who prompts slide by slide and asks one
  follow-up, Teil 3 feedback and a question on Jonas's Homeoffice presentation, then answer his question.
  Each has a task card shown above the chat and model-only `instructions`. Plus free conversation (now at
  the pair's course level, B1, instead of A1).
- **Tutor note** under each reply (corrected version + one-line why, with a play button); the
  graduation-cap button in the chat header hides/shows notes.
- **Voice, turn-based**: push-to-talk mic (hold and release, or tap to start / tap to send) → the server keeps
  the recording (`talk_audio/<session>/`) and transcribes it with local faster-whisper small → the transcript
  appears as the learner's message → ChatGPT reply → spoken with the server Piper voice (thorsten).
  Each spoken turn has a play button to hear the recording. Owner only. No Realtime API.

## How it works
- Conversation state is lingua's (`talk/<id>.json`): each turn is a self-contained `codex exec --ephemeral` call
  with scenario + learner brief (name, correction style, interests, ≤4 mistakes from the last 3 ended
  conversations in the language) + running memo (model-updated `TalkTurn.memo`, stored on the session,
  stripped from the client copy) + the last 8 messages. Settings: `LINGUA_TALK_EFFORT` (low),
  `LINGUA_TALK_CONTEXT_TURNS` (8), `LINGUA_STT_MODEL` (small).
- Provider choice in `course/talk_provider.py`: owner + codex available → `CodexProvider(effort=talk_effort)`;
  else `LINGUA_TALK` → `LINGUA_AI_PROVIDER`; else 404. `require_talk` is now per caller. Model errors → 502.
- Scenarios outside units: `ScenarioDef.unit: ""` is always unlocked; `store` merges `talk/<course>/*.yaml`
  into `scenarios` (mtimes in the cache key). New optional `ScenarioDef.instructions`, `card`.
- `/api/health` adds `features.talk_chatgpt` (true only for the owner when Codex is usable).

## Measured on the XPS (dev server :8002, scratch data, `gpt-6.2-sol`, effort low)
- Typed turns, Sprechen Teil 1: 8.1, 8.8, 7.5, 9.1, 7.6 s; another 7.9 s. Corrections right (verb second after
  "Als Geschenk", verb last after "weil", "am Donnerstag"); the memo kept the plan.
- Spoken turns (Piper-voiced learner sentences sent as webm/Opus): Whisper 2.1 s (first, incl. model load)
  and 1.1 s; model 7.7 / 9.0 s; Piper 0.1–0.2 s → ≈10 s end to end. Whisper adds ~0.8 GB to the server's RSS
  once loaded.
- `minimal` effort is rejected by gpt-6.2-sol (low is the floor), so ~8 s per reply is what this path gives.
- UI checked in the browser pane: toggle off → prompts; on → chat, task card, tutor notes toggle, recording
  play buttons, mic button, a typed turn end to end. No app console errors.

## Not verified
- A real microphone recording (browser pane, Tab S7, phone): the server side was tested with synthesized
  speech; MediaRecorder + push-to-talk gestures not on a device.
- The Sprechen German content has not been reviewed by Arash.
- Under the systemd unit (same PATH/HOME notes as GB3's feedback).

## For Arash (decisions)
1. To turn it on live: add `Environment=LINGUA_TALK_PROVIDER=codex` to the unit, daemon-reload, rebuild the web
  app, restart; then Settings → Talk with ChatGPT on each device.
2. ~8–10 s per turn is the floor with Codex. Faster (streaming, ~1–2 s) needs the OpenAI API/Realtime with a paid
  key: your call, separately.
3. Review the three Sprechen scenarios' German (and whether Teil 1 should use "du").
4. Recordings accumulate in `talk_audio/` (small: ~20 KB per turn); no cleanup yet.

## Next
- Device check of push-to-talk on the Tab S7 and the phone.
- Sprechen: preparation timer and a speaking-evidence signal in the skill profile (plan step 4).
- A review flag for scenarios like exam activities, so guests only see approved ones.
