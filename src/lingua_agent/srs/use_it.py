"""The "use it" step: write a sentence with a word, checked by ChatGPT (Codex) or by the learner's own rubric.

Same provider rule as writing feedback (course/writing_feedback.py): only the owner, only
`LINGUA_FEEDBACK_PROVIDER=codex`, no local-model fallback. Without it (or when it fails) the learner gets a
short checklist and an original example sentence, and decides; that result is marked self-checked.

Also here: fresh cloze sentences written by the model for words the authored bank (course/data/stage/)
does not cover, cached on the card (`source: model`, `review: pending`).
"""

from __future__ import annotations

import re
import time
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from ..config import Settings
from ..languages import get_language
from ..models.srs import ClozeContext, Flashcard
from . import stages

MAX_SENTENCE = 400


class UseItUnavailable(RuntimeError):
    pass


def model_available(settings: Settings, owner: bool) -> bool:
    if not owner or settings.feedback_provider != "codex":
        return False
    from ..ai.codex_provider import available
    return available(settings)


def _lang_name(code: str) -> str:
    try:
        return get_language(code).name
    except Exception:  # noqa: BLE001 - an unknown code still gets a usable prompt
        return code


def checklist(card: Flashcard) -> list[str]:
    word = stages.target_side(card)
    items = [f"I used “{word}” with the meaning “{stages.meaning_side(card)}”.",
             "The form fits the sentence (ending, case, tense).",
             "The sentence says something true or likely about my life."]
    if card.target_language == "de":
        items.insert(2, "The verb is in the right place (second in a main clause, last after weil/dass/wenn).")
    return items


def example(card: Flashcard) -> dict | None:
    """An original sentence with the word, shown after the learner's try (never before)."""
    ctx = stages.contexts_for(card)
    if not ctx:
        return None
    c = ctx[0]
    return {"text": re.sub(r"\{([^{}]+)\}", r"\1", c.text), "translation": c.translation, "source": c.source}


def candidate(cards: list[Flashcard], *, now: datetime) -> Flashcard | None:
    """Today's one "use it" word: a card that is semi-active (used before recalled), not tried today.

    Among those, the one whose last try (or creation) is oldest.
    """
    today = now.date()
    pool = [c for c in cards if stages.step_of(c) in ("used", "recalled")
            and not (c.last_use_at and c.last_use_at.date() == today)]
    if not pool:
        return None
    pool.sort(key=lambda c: (stages.step_of(c) != "used", c.last_use_at or c.created_at))
    return pool[0]


def done_today(cards: list[Flashcard], *, now: datetime) -> Flashcard | None:
    today = now.date()
    tried = [c for c in cards if c.last_use_at and c.last_use_at.date() == today]
    return max(tried, key=lambda c: c.last_use_at or now) if tried else None


# ---- model check ----------------------------------------------------------------------

class UseItDraft(BaseModel):
    uses_word: bool = Field(description="The sentence contains the target word or phrase (any correct form).")
    verdict: Literal["good", "almost", "not yet"]
    corrected: str = Field(description="The learner's sentence, minimally corrected; identical if correct.")
    feedback: str = Field(description="One or two short English sentences: what works, and the one fix if any.")
    better: str = Field("", description="Optional: a more natural B1 version if the learner's is correct but odd.")


class UseItResult(BaseModel):
    accepted: bool
    verdict: str
    corrected: str = ""
    feedback: str = ""
    better: str = ""
    checker: Literal["model", "self"]
    provider: str | None = None
    model: str | None = None
    latency_seconds: float | None = None
    stage_before: str
    stage_after: str
    step_after: str


def use_prompt(card: Flashcard, sentence: str) -> str:
    lang = _lang_name(card.target_language)
    word = stages.target_side(card)
    return f"""A learner of {lang} (aiming at CEFR B1; support language English) was asked to write one sentence
of their own that uses the {lang} word or phrase "{word}" (meaning: "{stages.meaning_side(card)}").

<learner_sentence>
{sentence}
</learner_sentence>

Judge it at B1 level.
- uses_word: true if "{word}" appears in a correctly chosen form (inflection, separated verb particle,
  reflexive pronoun and the right preposition all count as using it).
- verdict: "good" if the word is used with the right meaning and the sentence is grammatical and natural
  enough for B1 (small spelling slips that do not touch the word are fine); "almost" if the word is used
  with the right meaning but there is a grammar or form error; "not yet" if the word is missing, used with
  a wrong meaning, or the sentence is not understandable.
- corrected: the learner's sentence with the fewest changes that make it correct. Do not restyle it.
- feedback: one or two short plain-English sentences. Name the one most useful fix. Be kind and concrete.
- better: only if the sentence is correct but unidiomatic, a more natural version; else empty."""


def check_with_model(settings: Settings, card: Flashcard, sentence: str) -> tuple[UseItDraft, str, str | None, float]:
    from ..ai.codex_provider import CodexProvider
    started = time.monotonic()
    try:
        provider = CodexProvider(settings)
        draft = provider.generate_structured(use_prompt(card, sentence), UseItDraft)
    except Exception as exc:  # noqa: BLE001 - any failure: the self-check instead
        raise UseItUnavailable(f"ChatGPT couldn’t check this just now ({str(exc)[:120]}).") from exc
    if not draft.uses_word and draft.verdict == "good":
        draft = draft.model_copy(update={"verdict": "almost"})
    return draft, "ChatGPT (Codex)", provider.last_model, round(time.monotonic() - started, 1)


# ---- fresh sentences from the model -------------------------------------------------------

class ClozeSentence(BaseModel):
    text: str = Field(description="The sentence with the word's form in {curly braces}, exactly once.")
    translation: str


class ContextDraft(BaseModel):
    sentences: list[ClozeSentence] = Field(description="Three sentences.")


def context_prompt(card: Flashcard) -> str:
    lang = _lang_name(card.target_language)
    word = stages.target_side(card)
    seen = "\n".join(f"- {e}" for e in card.examples) or "- (none)"
    return f"""Write three new, original {lang} sentences at CEFR B1 that each use "{word}"
(meaning: "{stages.meaning_side(card)}") in that meaning. They are for a fill-in-the-gap exercise.
- Everyday adult topics (work, housing, appointments, travel, health, free time). Different situations.
- 8 to 16 words each, natural and correct. Vary the form if the word inflects (e.g. a past participle, a
  verb at the end of a subordinate clause, a different case).
- Put the form of "{word}" that goes in the gap in {{curly braces}}, exactly once per sentence. For a
  separable verb choose a sentence where it is written as one word (infinitive, participle or verb-final).
- Do not reuse these sentences the learner has already read:
{seen}
- Do not quote books, songs, exams or course material.
- translation: a natural English translation."""


def generate_contexts(settings: Settings, card: Flashcard) -> list[ClozeContext]:
    from ..ai.codex_provider import CodexProvider
    provider = CodexProvider(settings)
    draft = provider.generate_structured(context_prompt(card), ContextDraft)
    out = []
    for s in draft.sentences[:3]:
        blanks = re.findall(r"\{([^{}]+)\}", s.text)
        if len(blanks) != 1 or not blanks[0].strip() or len(s.text) > 220:
            continue
        out.append(ClozeContext(text=s.text.strip(), translation=s.translation.strip(),
                                source="model", review="pending"))
    return out
