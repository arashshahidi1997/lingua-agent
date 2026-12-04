# AI providers

`lingua-agent` ships **four** providers (plus the Codex writing-feedback provider, below), all behind the same `AIProvider` Protocol so the rest of the code doesn't change when you switch.

| Provider | `LINGUA_AI_PROVIDER` | Use when… | Cost model |
|---|---|---|---|
| Mock | `mock` | Tests, no network, default | Free |
| OpenAI-compatible | `openai` | OpenAI / Gemma (Google AI Studio or Ollama) / Qwen (DashScope or Ollama) / OpenRouter / vLLM / llama.cpp / LM Studio | API tokens (or free if local) |
| **Anthropic API** | `anthropic` | Real Claude with **prompt caching** (~90% off cached tokens) | API tokens |
| **Claude Max** | `claude-max` | You have a **Claude Pro / Max subscription** and don't want to pay for API tokens | **Subscription quota** (no API billing) |

## Mock (default)
Deterministic, schema-valid output, no network call. The whole pipeline runs against it.

```bash
LINGUA_AI_PROVIDER=mock
```

## OpenAI-compatible — covers OpenAI, Gemma, Qwen, ...

| Backend | `OPENAI_BASE_URL` | `OPENAI_MODEL` | API key needed? |
|---|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | yes |
| Google AI Studio (Gemma) | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemma-3-27b-it` | yes |
| Ollama (local Gemma) | `http://localhost:11434/v1` | `gemma3:12b` | **no** |
| Ollama (local Qwen) | `http://localhost:11434/v1` | `qwen3:14b` | **no** |
| DashScope (Qwen cloud) | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `qwen3-max` | yes |
| OpenRouter | `https://openrouter.ai/api/v1` | e.g. `google/gemma-3-27b-it` | yes |
| vLLM / llama.cpp / LM Studio | `http://localhost:<port>/v1` | (your model name) | usually no |

JSON-mode by default with transparent fallback when the backend rejects it. Schema-validation repair loop (default 2 retries). Fence stripping + first-`{...}`-block prose salvage. Backend errors are surfaced verbatim.

## Anthropic API — Claude with prompt caching

```bash
pip install -e ".[anthropic]"

LINGUA_AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-4-6   # or claude-opus-4-7, claude-haiku-4-5
```

Implementation notes:
- **Prompt caching** — the system prompt (and any reusable context we pass as a system block) is marked `cache_control: {"type": "ephemeral"}`. After the first turn within ~5 minutes, cached input tokens are billed at ~10% of normal — material savings for chat-heavy tutor sessions where the system prompt + learner state easily reaches 2–4k tokens.
- **Structured output** uses **forced tool-use**: a tool whose `input_schema` is the target Pydantic schema, with `tool_choice={"type": "tool", "name": "..."}`. The model returns a `tool_use` block whose `input` is already the parsed schema. No JSON parsing of free text needed; rare validation failures fall back to a single repair attempt.
- Fallback to text-JSON parsing if the model somehow returns text instead of calling the tool.

You can disable caching with `AnthropicProvider(cache_system_prompt=False)` if you're seeing weird behaviour from the cache (e.g. testing prompt changes mid-session).

## Claude Max — use your Claude Pro/Max subscription, no API key

```bash
# 1. Install Claude Code (provides the `claude` CLI + OAuth)
npm install -g @anthropic-ai/claude-code
claude login

# 2. Install our optional extra
pip install -e ".[claude-max]"

# 3. Configure
LINGUA_AI_PROVIDER=claude-max
ANTHROPIC_MODEL=claude-sonnet-4-6   # picked up here too
```

This wraps **`claude-agent-sdk`**, which authenticates via the existing Claude Code CLI session. For Claude Pro / Max subscribers, programmatic calls are **billed against your subscription quota**, not against API token usage. Effective marginal cost: **zero** (within quota).

**Caveats**:
- The SDK shells out to the `claude` CLI under the hood — if `claude` isn't on `PATH`, instantiation raises a clear error pointing you at `npm install -g @anthropic-ai/claude-code` and `claude login`.
- Subscription quotas (~225 messages / 5h on Max 5x; ~900 / 5h on Max 20x) are real and not designed for high-throughput backend workloads.
- Best fit: **interactive tutor sessions and one-off ingest from the React PWA**.
- For ingesting many documents in batch, switch to `LINGUA_AI_PROVIDER=anthropic` (or `openai`) so you don't burn through your subscription quota in five minutes.
- Currently runs the SDK via `asyncio.run` per call — calling from inside an existing event loop raises a clear `GenerationError` pointing you at the API provider for async contexts.

## Writing feedback — ChatGPT through the Codex CLI (`LINGUA_FEEDBACK_PROVIDER=codex`)

German B1 Schreiben feedback has its own setting, independent of `LINGUA_AI_PROVIDER` / `OPENAI_*` (which on
the XPS point at the local Ollama). It uses the ChatGPT plan the Codex CLI is signed in with: no API key.

```bash
codex login                       # once, on the machine that serves the app (the XPS)
LINGUA_FEEDBACK_PROVIDER=codex    # in the systemd unit
# optional: LINGUA_CODEX_BIN (default: codex on PATH, then ~/.local/bin/codex), LINGUA_CODEX_MODEL (default:
# Codex's own default), LINGUA_CODEX_EFFORT=low, LINGUA_CODEX_TIMEOUT=120 (seconds)
```

Who gets model feedback (`src/lingua_agent/course/writing_feedback.py`):

1. **Codex**, owner only, when the setting is `codex` and the CLI and `~/.codex/auth.json` exist. Guests
   (Anya) never go through Arash's ChatGPT account. Codex is deliberately not registered in `get_provider`, so
   `LINGUA_AI_PROVIDER` or `guest_ai_provider` can't select it either.
2. **Otherwise, or when Codex fails**: no model. The app says so and the learner uses the self-review rubric
   and the model answer. Guests always get the rubric. The local qwen2.5:7b is **not** a fallback (Arash,
   2026-12-04, after the measurement below).

Guards (`src/lingua_agent/ai/codex_provider.py`, the same as persolog's `scripts/codex-run`):
`codex exec --ignore-user-config --ignore-rules --ephemeral`, read-only sandbox in an empty temporary folder,
`approval_policy="never"`, web search off, features `apps`, `plugins`, `remote_plugin`, browser and computer
use, image generation, `tool_suggest`, `skill_mcp_dependency_install` disabled, prompt on stdin, one call at a
time (a process-wide lock), a timeout that kills the process group. `OPENAI_API_KEY`, `OPENAI_BASE_URL`,
`OPENAI_MODEL`, `OPENAI_TIMEOUT` and `CODEX_API_KEY` are removed from Codex's environment so it can't be
pointed at Ollama. The answer is constrained with `--output-schema` (a strict JSON schema made from the
Pydantic model) and validated; one repair attempt on invalid JSON.

Grounding: every correction must quote the learner's text; corrections whose quote is not found
(whitespace- and quote-mark-insensitive) are dropped and counted, and the UI shows how many. Feedback is
advice; the skill profile uses the learner's own rubric ratings (marked self-assessed).

Measured on the XPS, 2026-12-04, on a seeded 34-word formal email (verb position after *weil*, *du* to a
landlady, casual apology, informal closing):

| Provider | Latency | Result |
|---|---|---|
| Codex (`gpt-6.2-sol`, effort low) | 17.0 s and 18.1 s | Caught *weil* verb position, *du*→*Sie*, the casual apology; register and grammar "partly". All quotes grounded. Missed the informal closing *Viele Grüße* as a correction (mentioned under register in the second run). |
| qwen2.5:7b (Ollama, CPU) | 404 s | Missed the *weil* error and rated grammar and register "met"; one false correction (*ich bin ab 14 Uhr da* → "verb position"). Not reliable for feedback, so it was dropped as a fallback. |

## Talk with ChatGPT (`LINGUA_TALK_PROVIDER=codex`)

Talk (role-plays, the German B1 Sprechen tasks, free conversation) can run on the same Codex provider, for the
**owner only**. `LINGUA_TALK` stays the switch for Talk with `LINGUA_AI_PROVIDER` for everyone (off on the XPS:
the local model's Persian is not good enough); with neither, Talk shows the copyable prompt for the learner's
own chatbot (`ChatbotPrompt`), as guests always get when Talk is off.

```bash
LINGUA_TALK_PROVIDER=codex        # in the systemd unit; needs `codex login` as for feedback
# optional: LINGUA_TALK_EFFORT=low (Codex reasoning effort; gpt-6.2-sol accepts low|medium|high|xhigh|max,
# not minimal), LINGUA_TALK_CONTEXT_TURNS=8, LINGUA_STT_MODEL=small (faster-whisper, voice turns)
```

The server then reports `features.talk_chatgpt` to the owner (`GET /api/health`); the app shows **Settings → AI
model → Talk with ChatGPT** (off by default, stored per browser). Turned on, Talk opens the built-in chat.

- **The thread lives in lingua** (`talk/<session>.json` in the data dir), not in Codex: every call is
  `codex exec --ephemeral` with a compact prompt: scenario (setting, persona, goal, task `instructions`), a
  short learner profile (name, correction style, interests, up to four mistakes from the last three ended
  conversations in that language), a running memo the model rewrites each turn (`TalkTurn.memo`, stored on
  the session, never sent to the client) and the last `LINGUA_TALK_CONTEXT_TURNS` messages verbatim.
- **Tutor note**: `correction`/`better` show under each reply as a "Tutor note"; the graduation-cap button in
  the chat header hides or shows them (per browser).
- **Voice, turn-based** (owner, where faster-whisper is installed): push-to-talk (hold and release, or tap to
  start and tap to send) → `POST /api/talk/sessions/{id}/transcribe` keeps the recording in
  `talk_audio/<session>/` and transcribes it with local faster-whisper (model loaded once per process,
  ≈0.5 GB) → the text is sent as a normal message carrying `audio` → the reply is spoken with the server's
  Piper voice (`/api/tts`). The learner can replay each recording from the transcript. No OpenAI Realtime API.
- Model errors (timeout, sign-in expired) return 502 with Codex's message; nothing is half-saved.

Measured on the XPS, 2026-12-04 (`gpt-6.2-sol`, effort low, dev server):

| Turn | Latency |
|---|---|
| Typed, Sprechen Teil 1, five turns | 8.1, 8.8, 7.5, 9.1, 7.6 s (model); one more at 7.9 s |
| Spoken (Piper-voiced learner sentence as webm/Opus) | Whisper small 2.1 s (first, incl. load) and 1.1 s; model 7.7 and 9.0 s; Piper 0.1–0.2 s; ≈10 s end to end |

Corrections were right (verb second after a fronted phrase, verb last after *weil*, *am Donnerstag*); the memo
kept the agreed plan across turns.

## Picking a model for the four target languages

Rough quality estimates (your mileage will vary per task; this is the deciding factor for **Persian** especially).

| Backend / model | English | Italian | Russian | Persian | German | Dutch | Notes |
|---|---|---|---|---|---|---|---|
| `gpt-4o-mini` (OpenAI) | A | A | A− | B+ | A | A− | Solid all-rounder. |
| `gpt-4.1-mini` / `gpt-4o` | A | A | A | A− | A | A | Worth it for Persian. |
| **`claude-sonnet-4-6` (anthropic / claude-max)** | A | A | A | A | A | A | Strongest single recommendation across all six. Prompt caching tilts cost in your favour. |
| `claude-opus-4-7` | A+ | A | A | A | A | A | When you want max quality for a big lesson generation; otherwise Sonnet. |
| `gemma-3-27b-it` (Google AI Studio) | A | A− | B+ | B | A− | A− | Free tier, good Italian/German/Dutch. |
| `gemma3:12b` (Ollama local) | A− | B+ | B | B− | B+ | B+ | Best local default with 16GB+ VRAM. |
| `qwen3:14b` (Ollama local) | A− | B+ | B+ | B+ | B+ | B | Strongest open-weights for Persian. |
| `qwen3-max` (DashScope) | A | A | A | A− | A | A− | Cheapest "frontier-ish" for Persian. |

For **Persian** specifically: Sonnet 4.6, Opus 4.7, GPT-4o, Qwen3 Max, or Qwen3 ≥14B. Avoid the small Gemmas — they occasionally drop ZWNJ characters or transliterate when they shouldn't.

## When the repair loop matters
Big cloud models (GPT-4o, Claude Sonnet/Opus, Qwen3-Max, Gemma 3 27B) almost always emit valid JSON on the first try. Small local models (Gemma 3 4B, Qwen3 1.5B/4B) frequently need the second attempt. The provider treats both identically — only the latency cost changes.

## What's deferred
- **Streaming**: not needed for structured-generation; will be added when the tutor agent grows token-by-token output in the chat UI.
- **Embeddings** (for retrieval over previously-ingested material): planned but not in MVP.
- **Tool dispatch**: the chat method already returns `tool_calls`; wiring those into the tutor agent loop is Phase 6.
