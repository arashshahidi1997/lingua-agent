"""DW slow news (NEWS): the newest episode, the learner's pasted text as a reader, and a drill from it.

All owner only (guests see the plain link in the course). See news/dw.py for what is and isn't fetched.

- `GET  /api/news/dw/status`: can this caller use it, can a drill be built here.
- `GET  /api/news/dw/latest?refresh=1`: the newest episode from DW's podcast feed (cached, stale when offline).
- `GET  /api/news/dw/{episode}`: the saved text (404 until pasted) and the drill if built.
- `PUT  /api/news/dw/{episode}/text`: save the pasted text.
- `POST /api/news/dw/{episode}/drill`: build (or return the cached) drill; adds the new words to Review.

The contract lives in web/src/lib/news-api.ts; keep the two in step.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..config import Settings
from ..news import drill as D
from ..news import dw
from .identity import identify, require_owner
from .routes import get_settings

router = APIRouter(prefix="/api/news/dw", tags=["news"])


class NewsStatus(BaseModel):
    available: bool
    drill: bool
    show_url: str = dw.SHOW_URL


@router.get("/status", response_model=NewsStatus)
def status(request: Request, s: Settings = Depends(get_settings)) -> NewsStatus:
    owner = identify(request).owner
    return NewsStatus(available=owner, drill=D.available(s, owner))


@router.get("/latest", response_model=dw.Latest, dependencies=[Depends(require_owner)])
def latest(refresh: bool = False, s: Settings = Depends(get_settings)) -> dw.Latest:
    try:
        return dw.latest(s, refresh=refresh)
    except dw.NewsUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc


class EpisodeState(BaseModel):
    reading: dw.Reading | None = None
    drill: D.Drill | None = None


def _check(episode_id: str) -> None:
    if not dw.valid_id(episode_id):
        raise HTTPException(404, "unknown episode")


@router.get("/{episode_id}", response_model=EpisodeState, dependencies=[Depends(require_owner)])
def episode(episode_id: str, s: Settings = Depends(get_settings)) -> EpisodeState:
    _check(episode_id)
    return EpisodeState(reading=dw.load_reading(s, episode_id), drill=D.load(s, episode_id))


class TextRequest(BaseModel):
    text: str = Field(min_length=1, max_length=dw.MAX_TEXT)


@router.put("/{episode_id}/text", response_model=dw.Reading, dependencies=[Depends(require_owner)])
def save_text(episode_id: str, req: TextRequest, s: Settings = Depends(get_settings)) -> dw.Reading:
    _check(episode_id)
    # The episode's details come from what the server saw in DW's feed, never from the client.
    seen = dw.last_seen(s)
    known = seen.episode if seen and seen.episode.id == episode_id else None
    if known is None and (old := dw.load_reading(s, episode_id)):
        known = old.episode
    if known is None:
        raise HTTPException(409, "That episode is no longer the latest; open Latest DW news again.")
    try:
        return dw.save_reading(s, known, req.text)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/{episode_id}/drill", response_model=D.Drill, dependencies=[Depends(require_owner)])
def build_drill(episode_id: str, request: Request, s: Settings = Depends(get_settings)) -> D.Drill:
    _check(episode_id)
    try:
        return D.build(s, identify(request).owner, episode_id)
    except D.DrillUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
