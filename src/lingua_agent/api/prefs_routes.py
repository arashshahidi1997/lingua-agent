"""The learner's settings, shared by every device they sign in on (PREFS, docs/adr/0002-synced-settings.md).

- `GET /api/prefs`: this learner's synced settings, `{"prefs": {key: {"value", "at"}}}`.
- `PUT /api/prefs`: `{"changes": {key: {"value", "at"}}, "sent_at": ms}` merged last-write-wins per key
  (`lingua_agent.prefs`); returns the result. Idempotent: replaying the same change changes nothing, so the
  app sends it through the offline outbox.

The owner's file is `${data_dir}/prefs.json`; a guest's is in their own data dir (`identity.settings_for`).
"""

from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import prefs as P
from ..config import Settings
from .routes import get_settings

router = APIRouter(prefix="/api/prefs", tags=["settings"])


class PrefsOut(BaseModel):
    prefs: dict[str, dict[str, Any]] = Field(default_factory=dict)


class PrefsIn(BaseModel):
    changes: dict[str, Any] = Field(default_factory=dict)
    sent_at: int | None = None


@router.get("", response_model=PrefsOut)
def get_prefs(s: Settings = Depends(get_settings)) -> PrefsOut:
    return PrefsOut(prefs=P.load(s.data_dir))


@router.put("", response_model=PrefsOut)
def put_prefs(body: PrefsIn, s: Settings = Depends(get_settings)) -> PrefsOut:
    if len(body.changes) > 4 * len(P.SYNCED):
        raise HTTPException(413, "Too many settings at once.")
    try:
        merged = P.write(s.data_dir, body.changes, int(time.time() * 1000), body.sent_at)
    except ValueError as e:
        raise HTTPException(413, str(e)) from e
    return PrefsOut(prefs=merged)
