# Design decisions

Rationale for the architectural choices made before any code was written. Update this file when a decision is reversed; do not silently change direction.

## D1 — Clean repo, not a fork of OpenLingo
OpenLingo is the closest existing project but its stack (TypeScript / Next.js / Drizzle / Postgres / R2 / Better Auth) is the wrong shape for a **local-first, hackable, Python** library. Borrowing patterns (agent + tools, SM-2, markdown-unit DSL, memory-tool trio) is high-value; vendoring its code is not. New repo, MIT license, attribution in `docs/references.md`.

## D2 — Project name: `lingua-agent`
Short, descriptive, neutral about which language pairs are supported. Avoids locking in "polyglot" / "trilingual" framings that age badly.

## D3 — Python 3.11+, Pydantic v2, JSON-on-disk for MVP (SQLite via Protocol later)
The bootstrap brief allows "SQLite or local JSON" for MVP. Reasons to start with JSON:
- Inspectable by hand and by `git diff`. Matches the local-first / hackable goal.
- Avoids Pydantic-v2 / SQLModel version friction during the scaffolding sprint.
- Storage is hidden behind a `Repository` Protocol per entity, so SQLite/SQLModel can be swapped in without touching call sites.

We will introduce SQLite once we hit one of the natural triggers: an HTTP API, multi-process review queues, or learner datasets that exceed comfortable JSON size (~10 MB).

## D4 — "Any A → any B" is the core abstraction; English is not privileged
Every entity that has a language carries `source_language` and `target_language`. A separate `support_language` field exists for explanations (typically English, but optional). The CLI requires `--source` and `--target`; defaults are taken from learner profile, never hard-coded to English.

## D5 — Persian/Farsi gets first-class RTL handling
- `Language` carries `direction: "ltr" | "rtl"` and `script` fields.
- Lesson markdown export wraps RTL blocks in `<div dir="rtl">…</div>` so they render correctly in any markdown viewer.
- Transliteration is an **optional scaffold field** on vocabulary items, never a replacement for the original script. The Persian, Russian, and Arabic-script languages all have `transliteration_supported: true`; transliteration is generated only when explicitly requested.

## D6 — SM-2 first, FSRS later, Scheduler Protocol from day one
SM-2 is implemented in pure Python (~80 LOC) and matches the upstream `open-spaced-repetition/sm-2` semantics including the `q==3` same-day re-review branch. The `Scheduler` Protocol exposes one method: `update(card, rating, reviewed_at) -> Card`. py-fsrs will be a drop-in implementation.

We add an explicit `lapses` counter on `Flashcard` (not present in upstream SM-2) so the future FSRS migration has the data it needs.

## D7 — Tutor is an agent with typed tools, not a chat loop
Even before a real LLM is wired up, the tutor module defines its **tool surface as Pydantic-typed call objects** in `tutor/tools.py`. Every tool execution is logged to `TutorSession.tool_calls` with arguments, return value, and timestamp. This makes traces inspectable, gradeable, and replayable. Phase 6 wires an actual provider to the tool surface; the tools themselves are usable now via the mock provider.

## D8 — AI provider is a Protocol; mock is the default
`AIProvider` Protocol exposes `generate_structured(prompt, schema) -> dict` and `chat(messages, tools=None) -> ChatResponse`. The mock provider returns deterministic, schema-valid synthetic content (looked up by language pair + input length) so the entire pipeline runs in tests without a network call. Real providers (`openai_compatible`, `anthropic`) are optional install extras.

This is not a fall-through: the mock provider is the **primary** provider for tests and local development. Real providers are an orthogonal concern.

## D9 — Lesson units are Markdown + YAML frontmatter, written under `content/units/`
Lessons are inspectable, diff-friendly, and human-editable. We don't invent a binary format. The frontmatter schema is the canonical lesson schema; the rendered markdown body is for humans.

## D10 — Voice mode uses Discute's 3-function seam, but only as Protocols for MVP
`voice/stt.py` and `voice/tts.py` define `STTProvider` and `TTSProvider` Protocols. No implementations ship in MVP. Phase N will pick faster-whisper (STT) and Piper (TTS, better Persian/Russian coverage than Kokoro) behind those Protocols.

## D11 — No frontend in MVP
The CLI is the proving ground. A FastAPI + minimal UI is scaffolded under `api/` but commented as Phase 8.

## D12 — Conservative content policy (hallucination control)
- The original source text is never overwritten. Translations live in adjacent fields with a `generated: true` and `provenance` marker.
- Vocabulary items always cite the sentence they were extracted from.
- Etymology and morphology fields default to empty; the model must mark `confidence: "uncertain"` when filling them in or omit them.
- Transliteration is labelled `approximate: true`.

## D13 — Reversed: ~~SQLModel for MVP~~
The bootstrap brief listed SQLModel as a suggested option. Reversed by D3 above. May be reversed back when we add the HTTP API.

## D14 — Vocabulary stages on one schedule per card (STAGE, 2026-12-05)
Arash's four stages — **exposed, passive, semi-active, active** — sit on five steps stored on the card
(`Flashcard.step`): seen (met in reading/listening) → recognised (German → English) → recalled
(English → German) → used (cloze in a fresh sentence) → produced (own sentence, checked by ChatGPT via Codex
or by the learner's checklist). seen = exposed, recognised = passive, recalled and used = semi-active,
produced = active. Review asks the drill that would show the next step; Good/Easy on it moves one step up,
Hard changes nothing, Again on a drill the card had already passed moves one step down (never below seen).

**One SM-2 schedule per card, not per stage.** A stage is one memory of one word: separate schedules per
stage would multiply reviews by up to four for every word with a month to the exam, and the steps are
ordered (recall implies recognition). On a promotion the interval is capped at 3 days so the harder drill
comes back soon. (The app still runs SM-2; D6's FSRS swap would keep the same rule.) Cards made before
stages derive their step (reading-help cards seen/recognised by reviews; course, Talk and own-text cards
recognised, or recalled after two correct recalls in a row), so Persian cards keep their recall drill.
Code: `srs/stages.py`, `srs/use_it.py`, `api/stage_routes.py`.

## D15 — Offline-first on the tablet: kept reads, an outbox, answers checked on the device (OFF, 2026-12-08)
For B1 study on the train (infra ADRs 0088/0089). The selected course is downloaded on demand (Settings →
Offline: reads in IndexedDB, an answer pack, the dictionary entries of its words, optional speech with a
size estimate); progress and answers wait in an IndexedDB outbox with idempotency keys and the time they
happened, and sync to the XPS when it can be reached ("n changes waiting to sync"). Lab, phrase, family and
exam answers are checked on the device with a port of the server checkers, kept in step by
`tools/offline_check_parity.py`. AI stays online-only with a "needs a connection" state; the sync host is a
setting, same origin by default. Design, conflict rules and what stays online: [ADR 0001](adr/0001-offline-first.md).

## D16 — Settings follow the learner across devices (PREFS, 2026-12-09)
How the learner studies (course and language pair, reading help, Explain, auto-add, Talk with ChatGPT,
word tiles, transliteration, voice and rate, daily goal …) is kept on the server per learner (owner and each
guest in their own data dir, `prefs.json`), so every device they sign in on shares it. localStorage stays
the device's copy, so the app starts and works offline. Changes go through OFF's outbox, stamped per setting;
last write wins per key; on first run a device's older settings never replace the server's. What belongs to
one device (offline downloads, the sync server, the open tab, drafts) stays on it. Split, rules and parity
check: [ADR 0002](adr/0002-synced-settings.md).
