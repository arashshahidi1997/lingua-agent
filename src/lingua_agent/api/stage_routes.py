"""Vocabulary stages (srs/stages.py): counts, adding a card at a stage, and Today's "use it" task.

- `GET  /api/cards/stages?target=de[&course=…]`: cards per stage (all / due), split by source (STATS).
- `POST /api/cards`: add a word or phrase met in reading or listening at a stage (NEWS adds at `exposed`).
- `GET  /api/stages/use-it?target=de`: today's one "use it" word (or the one done today).
- `POST /api/stages/use-it/{card_id}`: check a sentence with ChatGPT (owner + Codex); 503 → self-check.
- `POST /api/stages/use-it/{card_id}/self`: the learner's own verdict after the checklist.

Review's due list and rating live in routes.py (`/api/cards/due?stage=`, `/api/cards/{id}/review`).
The contract lives in web/src/lib/stages-api.ts; keep the two in step.
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..config import Settings
from ..course.store import clamp_time
from ..ids import make_id, short_hash
from ..models import Flashcard
from ..models.base import utcnow
from ..models.srs import ReviewEvent
from ..srs import stages
from ..srs import use_it as U
from ..storage import JsonRepository
from . import schemas as S
from .identity import identify
from .routes import _card_out, get_settings

router = APIRouter(prefix="/api", tags=["stages"])
log = logging.getLogger(__name__)


# ---- counts ---------------------------------------------------------------------------

class StageCounts(BaseModel):
    target: str
    course: str | None
    stages: list[str]
    total: dict[str, int]
    due: dict[str, int]
    by_source: dict[str, dict[str, int]]


@router.get("/cards/stages", response_model=StageCounts)
def counts(target: str, course: str | None = None, s: Settings = Depends(get_settings)) -> StageCounts:
    return StageCounts(**stages.stage_counts(s, target, course))


# ---- add a card at a stage ------------------------------------------------------------

class AddCard(BaseModel):
    lang: str = Field(max_length=8)
    support: str = Field("en", max_length=8)
    text: str = Field(min_length=1, max_length=200, description="Target side: 'die Ausbildung', 'anfangen'")
    meaning: str = Field(min_length=1, max_length=300, description="Support-language side")
    sentence: str = Field("", max_length=600, description="The sentence it was met in")
    stage: Literal["exposed", "passive", "semi-active", "active"] = "exposed"
    source: str = Field("look", pattern=r"^[a-z][a-z0-9-]{0,23}$", description="look, news, hoeren, …")
    kind: Literal["word", "phrase"] = "word"


class AddedCard(BaseModel):
    id: str
    created: bool
    stage: str


@router.post("/cards", response_model=AddedCard)
def add_card(req: AddCard, s: Settings = Depends(get_settings)) -> AddedCard:
    cid, created = stages.add_word_card(s, lang=req.lang, support=req.support, text=req.text, meaning=req.meaning,
                                        sentence=req.sentence, stage=req.stage, source=req.source, kind=req.kind)
    card = JsonRepository(s.data_dir, "flashcards", Flashcard).get(cid)
    assert card is not None
    return AddedCard(id=cid, created=created, stage=stages.stage_of(card))


# ---- fresh cloze sentences from ChatGPT (background) -------------------------------------

def can_fill(s: Settings, owner: bool) -> bool:
    return U.model_available(s, owner)


def fill_contexts(s: Settings, card_id: str) -> int:
    """Ask ChatGPT for fresh cloze sentences for one card and keep them on it. Failures are only logged."""
    repo = JsonRepository(s.data_dir, "flashcards", Flashcard)
    card = repo.get(card_id)
    if card is None or stages.contexts_for(card):
        return 0
    try:
        new = U.generate_contexts(s, card)
    except Exception as exc:  # noqa: BLE001 - the cloze waits; Review asks recall meanwhile
        log.warning("cloze sentences for %s failed: %s", card_id, str(exc)[:200])
        return 0
    card = repo.get(card_id) or card  # reviewed meanwhile: keep its schedule
    card.contexts = [*card.contexts, *new]
    repo.save(card)
    return len(new)


# ---- "use it" ---------------------------------------------------------------------------

class UseItTask(BaseModel):
    card: S.CardOut | None
    done: S.CardOut | None = None       # the word tried today, when there is no other task
    checker: Literal["model", "self"]
    checklist: list[str] = []
    example: dict | None = None         # an original sentence with the word: show it only after the try
    candidates: int = 0                 # semi-active words waiting for a "use it"


@router.get("/stages/use-it", response_model=UseItTask)
def use_it_task(target: str, request: Request, course: str | None = None,
                s: Settings = Depends(get_settings)) -> UseItTask:
    now = utcnow()
    cards = stages.cards_for(s, target, course)
    done = U.done_today(cards, now=now)
    pick = None if done else U.candidate(cards, now=now)
    waiting = sum(stages.step_of(c) in ("used", "recalled") for c in cards)
    return UseItTask(card=_card_out(pick) if pick else None, done=_card_out(done) if done else None,
                     checker="model" if U.model_available(s, identify(request).owner) else "self",
                     checklist=U.checklist(pick) if pick else [], example=U.example(pick) if pick else None,
                     candidates=waiting)


class UseItRequest(BaseModel):
    sentence: str = Field(min_length=2, max_length=U.MAX_SENTENCE)


class SelfCheck(UseItRequest):
    ok: bool
    event_id: str | None = Field(None, max_length=80, description="Idempotency key: a replay is ignored.")
    at: datetime | None = None   # when it happened (an offline replay)


class UseItOut(U.UseItResult):
    example: dict | None = None
    checklist: list[str] = []


def _record(s: Settings, card: Flashcard, accepted: bool, before: str, after: str, *,
            event_id: str | None = None, at: datetime | None = None) -> None:
    now = at or utcnow()
    JsonRepository(s.data_dir, "flashcards", Flashcard).save(card)
    JsonRepository(s.data_dir, "reviews", ReviewEvent).save(ReviewEvent(
        id=event_id or make_id("rev", card.id, now.isoformat(), "use"), card_id=card.id, rating=4 if accepted else 1,
        reviewed_at=now, interval_before=card.interval, interval_after=card.interval,
        ease_before=card.ease_factor, ease_after=card.ease_factor, repetitions_before=card.repetitions,
        repetitions_after=card.repetitions, drill="use", step_before=before, step_after=after))


def _card(s: Settings, card_id: str) -> Flashcard:
    card = JsonRepository(s.data_dir, "flashcards", Flashcard).get(card_id)
    if card is None:
        raise HTTPException(404, "card not found")
    return card


@router.post("/stages/use-it/{card_id}", response_model=UseItOut)
def use_it_check(card_id: str, req: UseItRequest, request: Request, s: Settings = Depends(get_settings)) -> UseItOut:
    card = _card(s, card_id)
    if not U.model_available(s, identify(request).owner):
        raise HTTPException(503, "Checking needs ChatGPT through Codex, which isn’t set up here. Use the checklist.")
    try:
        draft, provider, model, secs = U.check_with_model(s, card, " ".join(req.sentence.split()))
    except U.UseItUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    accepted = draft.verdict == "good"
    before, after = stages.promote_use(card, accepted)
    _record(s, card, accepted, before, after)
    return UseItOut(accepted=accepted, verdict=draft.verdict, corrected=draft.corrected, feedback=draft.feedback,
                    better=draft.better, checker="model", provider=provider, model=model, latency_seconds=secs,
                    stage_before=stages.STAGE_OF_STEP[before], stage_after=stages.STAGE_OF_STEP[after],
                    step_after=after, example=U.example(card))


@router.post("/stages/use-it/{card_id}/self", response_model=UseItOut)
def use_it_self(card_id: str, req: SelfCheck, s: Settings = Depends(get_settings)) -> UseItOut:
    card = _card(s, card_id)
    event_id = f"rev_{short_hash('use', req.event_id, length=20)}" if req.event_id else None
    if event_id and JsonRepository(s.data_dir, "reviews", ReviewEvent).get(event_id) is not None:
        step = stages.step_of(card)
        return UseItOut(accepted=req.ok, verdict="good" if req.ok else "not yet", checker="self",
                        stage_before=stages.STAGE_OF_STEP[step], stage_after=stages.STAGE_OF_STEP[step],
                        step_after=step, example=U.example(card), checklist=U.checklist(card))
    at = clamp_time(req.at)
    before, after = stages.promote_use(card, req.ok, now=at)
    _record(s, card, req.ok, before, after, event_id=event_id, at=at)
    return UseItOut(accepted=req.ok, verdict="good" if req.ok else "not yet", checker="self",
                    stage_before=stages.STAGE_OF_STEP[before], stage_after=stages.STAGE_OF_STEP[after],
                    step_after=after, example=U.example(card), checklist=U.checklist(card))
