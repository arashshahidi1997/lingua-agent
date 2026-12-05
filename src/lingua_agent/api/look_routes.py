"""Reading help: tap a word for its dictionary entry, select a phrase for an AI breakdown, keep either as a card.

- `GET /api/look/status?lang=de`: what this learner can use (dictionary installed? Explain available?).
- `GET /api/look/word?lang=de&word=Häusern&context=…`: local Wiktionary index, no model.
- `POST /api/look/explain`: ChatGPT through Codex, owner only, cached (dictionary/explain.py).
- `POST /api/look/cards` / `DELETE /api/look/cards/{id}`: a recognition card (German on the front) with the
  sentence it came from; adding the same word again adds the new sentence instead of a second card.

The contract lives in web/src/lib/look-api.ts; keep the two in step.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..config import Settings
from ..dictionary import explain as X
from ..dictionary import lookup as L
from ..models import Flashcard
from ..srs import stages
from ..storage import JsonRepository
from .identity import identify
from .routes import get_settings

router = APIRouter(prefix="/api/look", tags=["reading help"])

MAX_EXAMPLES = 3


class LookStatus(BaseModel):
    dictionary: bool
    entries: int = 0
    attribution: str = ""
    explain: bool


@router.get("/status", response_model=LookStatus)
def status(lang: str, request: Request, s: Settings = Depends(get_settings)) -> LookStatus:
    meta = L.info(s, lang) or {}
    return LookStatus(dictionary=bool(meta), entries=int(meta.get("entries", 0)),
                      attribution=meta.get("attribution", ""),
                      explain=X.available(s, identify(request).owner))


@router.get("/word", response_model=L.LookupResult)
def word(lang: str, word: str, context: str = "", s: Settings = Depends(get_settings)) -> L.LookupResult:
    result = L.lookup(s, lang, word[:60], context=context[:600])
    if result is None:
        raise HTTPException(404, "No dictionary is installed for this language.")
    return result


class ExplainRequest(BaseModel):
    lang: str = Field(max_length=8)
    support: str = Field("en", max_length=8)
    phrase: str = Field(min_length=1, max_length=X.MAX_PHRASE)
    context: str = Field("", max_length=2000)


@router.post("/explain", response_model=X.Explanation)
def explain(req: ExplainRequest, request: Request, s: Settings = Depends(get_settings)) -> X.Explanation:
    owner = identify(request).owner
    try:
        return X.explain(s, owner, lang=req.lang, support=req.support, phrase=req.phrase, context=req.context)
    except X.ExplainUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


class CardRequest(BaseModel):
    kind: Literal["word", "phrase"]
    lang: str = Field(max_length=8)
    support: str = Field("en", max_length=8)
    text: str = Field(min_length=1, max_length=200, description="German side: 'das Haus', 'anfangen', a phrase")
    meaning: str = Field(min_length=1, max_length=300, description="English side")
    sentence: str = Field("", max_length=600, description="The sentence it was looked up in")


class CardResult(BaseModel):
    id: str
    created: bool


def look_card_id(lang: str, text: str) -> str:
    return stages.word_card_id(lang, text)


@router.post("/cards", response_model=CardResult)
def add_card(req: CardRequest, s: Settings = Depends(get_settings)) -> CardResult:
    """A word met while reading: a card at the `exposed` stage (srs/stages.py)."""
    cid, created = stages.add_word_card(s, lang=req.lang, support=req.support, text=req.text, meaning=req.meaning,
                                        sentence=req.sentence, stage="exposed", source="look", kind=req.kind)
    return CardResult(id=cid, created=created)


@router.delete("/cards/{card_id}", status_code=204)
def remove_card(card_id: str, s: Settings = Depends(get_settings)) -> Response:
    """Undo an add: only reading-help cards, and only while they were never reviewed."""
    repo = JsonRepository(s.data_dir, "flashcards", Flashcard)
    card = repo.get(card_id) if card_id.startswith("card_look_") else None
    if card is None:
        raise HTTPException(404, "card not found")
    if card.repetitions or card.lapses or card.interval:
        raise HTTPException(409, "This card has been reviewed already; it stays.")
    repo.delete(card_id)
    return Response(status_code=204)
