"""Model feedback on a Schreiben attempt: provider choice, prompt, validation and grounding.

Order: ChatGPT through Codex (owner only, `LINGUA_FEEDBACK_PROVIDER=codex`), then the configured AI
provider when it is a real model (the local qwen2.5:7b on the XPS), then nothing: the learner still has the
self-review rubric and the model answer. Feedback is grounded: every correction must quote the learner's
own words, and corrections whose quote is not in the text are dropped (and counted).
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable

from ..ai.base import GenerationError
from ..config import Settings
from .writing import CRITERIA, TASK_TYPES, Feedback, FeedbackDraft, WritingTask, count_words

MAX_CORRECTIONS = 8


class FeedbackUnavailable(RuntimeError):
    pass


def _codex(settings: Settings):
    from ..ai.codex_provider import CodexProvider
    return CodexProvider(settings)


def _configured(settings: Settings):
    from ..ai import get_provider
    return get_provider(settings.ai_provider)


def chain(settings: Settings, owner: bool) -> list[tuple[str, Callable[[], object]]]:
    """Providers to try, in order. Guests never reach Codex (it is the owner's ChatGPT account)."""
    out: list[tuple[str, Callable[[], object]]] = []
    if owner and settings.feedback_provider == "codex":
        from ..ai.codex_provider import available
        if available(settings):
            out.append(("codex", lambda: _codex(settings)))
    if settings.ai_provider not in ("", "mock"):
        out.append((settings.ai_provider, lambda: _configured(settings)))
    return out


def prompt(task: WritingTask, text: str) -> str:
    kind = TASK_TYPES[task.type]["label"]
    points = "\n".join(f"- {p}" for p in task.points)
    rubric = "\n".join(f"- {key}: {label}. {desc}" for key, (label, desc) in CRITERIA.items())
    return f"""Give feedback on a German text written for the Goethe-Zertifikat B1, Schreiben {kind}.
The learner is an adult whose support language is English. Judge at B1 level: reward clear, appropriate
communication; do not demand C1 style.

Task (as shown to the learner):
{task.situation}
Points to cover:
{points}
Target length: about {task.words} words. The learner wrote {count_words(text)} words.

<learner_text>
{text}
</learner_text>

Rubric criteria (rate each "not yet", "partly" or "met"; comment in one or two English sentences):
{rubric}

Return:
- summary: two or three English sentences on what works and the single most useful thing to improve.
- points: one entry per task point above, in order (point = the German point text as given), with
  covered yes/partly/no and quote = the learner's
  words that address it, copied exactly (empty string if not covered).
- criteria: exactly one entry per rubric criterion: task, coherence, register, vocabulary, grammar.
- corrections: at most {MAX_CORRECTIONS}, most important first (errors that hurt understanding, register
  or the grade). quote = the learner's words containing the error, copied character for character from
  the learner text (a clause or short sentence, not a single letter). suggestion = the corrected German.
  issue and explanation in short plain English. Do not "correct" acceptable variants or style choices.
  If the text has no real errors, return an empty list."""


_QUOTES = str.maketrans({"„": '"', "“": '"', "”": '"', "‚": "'", "‘": "'", "’": "'", "«": '"', "»": '"'})


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.translate(_QUOTES)).strip().strip(".,;:!? ").casefold()


def ground(draft: FeedbackDraft, task: WritingTask, text: str) -> tuple[FeedbackDraft, int]:
    """Validate shape and keep only corrections that quote the learner's text."""
    if sorted(c.criterion for c in draft.criteria) != sorted(CRITERIA):
        raise GenerationError("feedback must rate each rubric criterion exactly once")
    body = _norm(text)
    kept = [c for c in draft.corrections
            if len(_norm(c.quote)) >= 3 and _norm(c.quote) in body and _norm(c.suggestion) != _norm(c.quote)]
    points = []
    for p in draft.points:
        if p.quote and _norm(p.quote) not in body:
            p = p.model_copy(update={"quote": ""})
        points.append(p)
    order = list(CRITERIA)
    criteria = sorted(draft.criteria, key=lambda c: order.index(c.criterion))
    dropped = len(draft.corrections) - len(kept)
    return draft.model_copy(update={"corrections": kept[:MAX_CORRECTIONS], "points": points,
                                    "criteria": criteria}), dropped


def request(settings: Settings, owner: bool, task: WritingTask, text: str) -> Feedback:
    providers = chain(settings, owner)
    if not providers:
        raise FeedbackUnavailable("No feedback model is set up here. Use the self-review below.")
    errors = []
    for name, make in providers:
        started = time.monotonic()
        try:
            provider = make()
            draft = provider.generate_structured(prompt(task, text), FeedbackDraft)  # type: ignore[attr-defined]
            grounded, dropped = ground(draft, task, text)
        except Exception as exc:  # noqa: BLE001 - any provider failure means: try the next one
            errors.append(f"{name}: {str(exc)[:200]}")
            continue
        model = getattr(provider, "last_model", None) or getattr(provider, "model", None)
        if model is None and name == "openai":
            model = settings.openai_model
        return Feedback(**grounded.model_dump(), provider=name, model=model,
                        latency_seconds=round(time.monotonic() - started, 1), dropped=dropped)
    raise FeedbackUnavailable("Feedback failed (" + "; ".join(errors) + "). Use the self-review below.")
