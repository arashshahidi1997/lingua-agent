"""Reading help: tap a word for its dictionary entry, select a phrase for an AI breakdown, keep either as a card.

- `GET /api/look/status?lang=de`: what this learner can use (dictionary installed? Explain available?).
- `GET /api/look/word?lang=de&word=Häusern&context=…`: local Wiktionary index, no model.
- `POST /api/look/explain`: ChatGPT through Codex, owner only, cached (dictionary/explain.py).
- `GET /api/look/origin?lang=de&word=verstehen&pos=verb`: the Origin panel (ETYM): etymology, breakdown,
  family, links; local index and affix table, no model (dictionary/etymology.py).
- `POST /api/look/story`: "Tell me the story" of the word's family, ChatGPT through Codex, owner only, cached
  per word (dictionary/story.py). `GET /api/look/story` returns a cached story or 404, for anyone.
- `POST /api/look/cards` / `DELETE /api/look/cards/{id}`: a recognition card (German on the front) with the
  sentence it came from; adding the same word again adds the new sentence instead of a second card.

The contract lives in web/src/lib/look-api.ts; keep the two in step.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..config import Settings
from ..dictionary import etymology as E
from ..dictionary import explain as X
from ..dictionary import lookup as L
from ..dictionary import story as ST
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


class OriginOut(E.Origin):
    story: bool = False             # "Tell me the story" can run here (owner + Codex)
    story_cached: bool = False      # a story for this word is saved already


@router.get("/origin", response_model=OriginOut)
def origin(lang: str, word: str, request: Request, pos: str = "", support: str = "en",
           s: Settings = Depends(get_settings)) -> OriginOut:
    o = E.origin(s, lang, word[:60], pos[:20] or None)
    if o is None:
        raise HTTPException(404, "No dictionary is installed for this language.")
    return OriginOut(**o.model_dump(), story=ST.available(s, identify(request).owner),
                     story_cached=ST.cached(s, lang, support, o.word, o.pos) is not None)


class StoryRequest(BaseModel):
    lang: str = Field(max_length=8)
    support: str = Field("en", max_length=8)
    word: str = Field(min_length=1, max_length=60)
    pos: str = Field("", max_length=20)
    gloss: str = Field("", max_length=200)


@router.get("/story", response_model=ST.Story)
def story_cached(lang: str, word: str, pos: str = "", support: str = "en",
                 s: Settings = Depends(get_settings)) -> ST.Story:
    hit = ST.cached(s, lang, support, word, pos)
    if hit is None:
        raise HTTPException(404, "No story saved for this word.")
    return hit


@router.post("/story", response_model=ST.Story)
def story(req: StoryRequest, request: Request, s: Settings = Depends(get_settings)) -> ST.Story:
    o = E.origin(s, req.lang, req.word, req.pos or None)
    if o is None:
        raise HTTPException(404, "No dictionary is installed for this language.")
    try:
        return ST.tell(s, identify(request).owner, lang=req.lang, support=req.support, origin=o, gloss=req.gloss)
    except ST.StoryUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc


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
