"""Who writes Talk replies: ChatGPT through the Codex CLI for the owner, or the configured AI provider.

- `LINGUA_TALK_PROVIDER=codex` (and `codex login` done): the **owner's** Talk turns go through
  `CodexProvider` (docs/providers.md), at `LINGUA_TALK_EFFORT` (default low). This works even with
  `LINGUA_TALK` off; the app's Settings toggle decides whether the owner sees it on a device.
- `LINGUA_TALK=on`: everyone else (and the owner without Codex) uses `LINGUA_AI_PROVIDER`, as before.
- Neither: Talk is off; the app offers the copyable prompt for the learner's own chatbot.

Guests never reach Codex: it is the owner's ChatGPT account.
"""

from __future__ import annotations

from ..ai import get_provider
from ..config import Settings


def chatgpt_available(settings: Settings, owner: bool) -> bool:
    if not owner or settings.talk_provider != "codex":
        return False
    from ..ai.codex_provider import available
    return available(settings)


def talk_allowed(settings: Settings, owner: bool) -> bool:
    return settings.talk_enabled or chatgpt_available(settings, owner)


def talk_provider(settings: Settings, owner: bool):
    """The provider for this caller's Talk turns, or None when Talk is off for them."""
    if chatgpt_available(settings, owner):
        from ..ai.codex_provider import CodexProvider
        return CodexProvider(settings, effort=settings.talk_effort)
    if settings.talk_enabled:
        return get_provider(settings.ai_provider)
    return None
