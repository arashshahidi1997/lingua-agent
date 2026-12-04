"""Runtime configuration loaded from environment variables.

Kept deliberately small: the working tree owns its data dir, AI provider
selection is a single env var, and each provider reads its own keys lazily.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    content_dir: Path
    ai_provider: str
    openai_api_key: str | None
    openai_base_url: str
    openai_model: str
    openai_timeout: float  # seconds per request; local CPU models need several minutes
    anthropic_api_key: str | None
    anthropic_model: str
    ollama_base_url: str
    # Talk (AI role-play) is off until a model writes good enough Persian: LINGUA_TALK=on to enable.
    talk_enabled: bool = False
    # Data every user shares (voices, the speech cache, extra courses). None = data_dir, i.e. the owner's.
    shared_dir: Path | None = None
    # Writing feedback (docs/providers.md): "codex" = ChatGPT through the signed-in Codex CLI, owner only,
    # falling back to the AI provider above when it is a real model. Independent of LINGUA_AI_PROVIDER.
    feedback_provider: str = ""
    codex_bin: str | None = None
    codex_model: str | None = None  # None = Codex's default model
    codex_effort: str = "low"
    codex_timeout: float = 120.0
    # Talk with ChatGPT (docs/providers.md): "codex" = owner's Talk turns go through the Codex CLI, even
    # with LINGUA_TALK off (that switch is for the local model, for everyone). The app's Settings toggle
    # turns it on per device. Guests keep the copyable chatbot prompt.
    talk_provider: str = ""
    talk_effort: str = "low"  # Codex reasoning effort for Talk turns (latency matters more than for feedback)
    talk_context_turns: int = 8  # messages sent verbatim each turn; older ones live in the running memo
    stt_model: str = "small"  # faster-whisper model for voice turns

    @property
    def shared_data_dir(self) -> Path:
        return self.shared_dir or self.data_dir

    @classmethod
    def load(cls, *, cwd: Path | None = None) -> "Settings":
        cwd = cwd or Path.cwd()
        data_dir_env = os.environ.get("LINGUA_DATA_DIR", "").strip()
        data_dir = Path(data_dir_env) if data_dir_env else cwd / ".lingua-agent"
        return cls(
            data_dir=data_dir,
            content_dir=cwd / "content",
            ai_provider=os.environ.get("LINGUA_AI_PROVIDER", "mock").strip().lower(),
            openai_api_key=os.environ.get("OPENAI_API_KEY") or None,
            openai_base_url=os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1"),
            openai_model=os.environ.get("OPENAI_MODEL", "gpt-4o-mini"),
            openai_timeout=float(os.environ.get("OPENAI_TIMEOUT", "120")),
            anthropic_api_key=os.environ.get("ANTHROPIC_API_KEY") or None,
            anthropic_model=os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-4-6"),
            ollama_base_url=os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434"),
            talk_enabled=_bool("LINGUA_TALK", False),
            feedback_provider=os.environ.get("LINGUA_FEEDBACK_PROVIDER", "").strip().lower(),
            codex_bin=os.environ.get("LINGUA_CODEX_BIN") or None,
            codex_model=os.environ.get("LINGUA_CODEX_MODEL") or None,
            codex_effort=os.environ.get("LINGUA_CODEX_EFFORT", "low").strip() or "low",
            codex_timeout=float(os.environ.get("LINGUA_CODEX_TIMEOUT", "120")),
            talk_provider=os.environ.get("LINGUA_TALK_PROVIDER", "").strip().lower(),
            talk_effort=os.environ.get("LINGUA_TALK_EFFORT", "low").strip() or "low",
            talk_context_turns=int(os.environ.get("LINGUA_TALK_CONTEXT_TURNS", "8")),
            stt_model=os.environ.get("LINGUA_STT_MODEL", "small").strip() or "small",
        )

    def ensure_dirs(self) -> None:
        for sub in ("documents", "lessons", "vocabulary", "grammar",
                    "flashcards", "exercises", "attempts", "reviews", "sessions"):
            (self.data_dir / sub).mkdir(parents=True, exist_ok=True)
        for sub in ("inbox", "units", "cards", "exports"):
            (self.content_dir / sub).mkdir(parents=True, exist_ok=True)
