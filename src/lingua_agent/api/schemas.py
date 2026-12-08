"""Request / response schemas for the HTTP API.

Kept separate from the storage models so we can evolve the wire format
independently. For now most response schemas are direct projections; we'll
add view-models if/when the React side asks for shapes the storage models
don't fit naturally.
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str = "ok"
    version: str
    ai_provider: str
    ai_label: str = ""
    features: dict[str, bool] = {}


class LanguageOut(BaseModel):
    code: str
    name: str
    native_name: str
    script: str
    direction: str
    transliteration_supported: bool


class LearnerProfilePatch(BaseModel):
    display_name: str | None = None
    preferred_support_language: str | None = None
    ui_language: str | None = None
    correction_style: str | None = None
    interests: list[str] | None = None
    native_languages: list[str] | None = None


class IngestTextRequest(BaseModel):
    text: str = Field(min_length=1)
    title: str = Field(min_length=1)
    source_language: str
    target_language: str
    support_language: str | None = None
    cefr_level: str | None = None
    tags: list[str] = Field(default_factory=list)


class IngestSummary(BaseModel):
    unit_id: str
    document_id: str
    title: str
    source_language: str
    target_language: str
    vocabulary_count: int
    grammar_count: int
    exercise_count: int
    flashcard_count: int
    unit_path: str | None = None


class UnitListItem(BaseModel):
    id: str
    title: str
    source_language: str
    target_language: str
    cefr_level: str | None = None
    vocabulary_count: int
    grammar_count: int
    exercise_count: int
    flashcard_count: int
    created_at: datetime


class UnitDetail(BaseModel):
    """Lesson unit with all referenced entities inlined.

    Saves the React client a fan-out of N-by-id GETs: the modal opens with
    one round-trip and renders the full vocab / grammar / exercises lists.
    """
    id: str
    title: str
    source_language: str
    target_language: str
    support_language: str | None
    cefr_level: str | None
    summary: str | None
    bilingual_reading: list[dict]
    tags: list[str]
    vocabulary: list[dict]
    grammar: list[dict]
    exercises: list[dict]
    flashcards: list[dict]


class CardOut(BaseModel):
    id: str
    front: str
    back: str
    source_language: str
    target_language: str
    direction: str
    card_type: str
    interval: int
    ease_factor: float
    repetitions: int
    lapses: int
    needs_extra_review: bool
    due_at: datetime
    text: str | None = None  # target side alone (course and Talk cards)
    tr: str | None = None
    example: str | None = None  # the sentence a reading-help card was looked up in
    # Stages (srs/stages.py): exposed | passive | semi-active | active, the finer step, and what to ask now.
    stage: str = "passive"
    step: str = "recognised"
    drill: str = "recall"   # recognise (target → meaning) | recall (meaning → target) | cloze
    target: str = ""        # the target-language side alone
    meaning: str = ""       # the support-language side
    cloze: dict | None = None  # {before, answer, after, translation, source, review} when drill == "cloze"


class ReviewRequest(BaseModel):
    rating: int = Field(ge=0, le=5)
    event_id: str | None = Field(None, max_length=80, description="Idempotency key: a replay is ignored.")
    seconds: int = Field(0, ge=0, le=3600, description="Time spent on the card, for the daily goal.")
    drill: str | None = Field(None, max_length=20, description="What was asked (CardOut.drill); moves the stage.")
    reviewed_at: datetime | None = Field(None, description="When the card was answered (an offline replay); "
                                         "the schedule counts from then. Clamped to the last 30 days.")


class ReviewResponse(BaseModel):
    card: CardOut
    stage_before: str | None = None
    stage_after: str | None = None
    interval_after: int
    ease_after: float
    repetitions_after: int


# ---- Materials adapter (Phase 6c) -----------------------------------------

class MaterialsSourceOut(BaseModel):
    name: str
    provider: str
    root: str
    read_only: bool
    available: bool
    notes: str | None = None


class AddMaterialsSourceRequest(BaseModel):
    name: str = Field(min_length=1)
    provider: str = Field(pattern=r"^(local_dir|rclone_drive)$")
    root: str = Field(min_length=1)
    read_only: bool = True
    notes: str | None = None


class MaterialsEntryOut(BaseModel):
    source: str
    path: str
    name: str
    is_dir: bool
    size_bytes: int | None = None
    mime_type: str | None = None
    modified_at: datetime | None = None


class MaterialsListResponse(BaseModel):
    source: str
    folder: str
    available: bool
    entries: list[MaterialsEntryOut] = Field(default_factory=list)
    error: str | None = None


class MaterialsIngestRequest(BaseModel):
    source: str = Field(min_length=1)
    path: str = Field(min_length=1)
    target_language: str
    source_language: str | None = Field(default=None,
        description="If omitted, derived from the file's containing language folder if present.")
    support_language: str | None = "en"
    title: str | None = Field(default=None,
        description="If omitted, derived from the file name.")
    cefr_level: str | None = None
    max_bytes: int = Field(default=2_000_000, ge=1,
        description="Reject files larger than this many bytes to avoid blowing the LLM context.")
