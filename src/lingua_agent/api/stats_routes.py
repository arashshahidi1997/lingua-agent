"""Stats (STATS): where you stand, per course.

- `GET  /api/stats?target=de&support=en`: the course, cards per stage (all / due / by source), the vocabulary
  estimate and strength per skill.
- `GET  /api/stats/vocab-check?target=de`: a fresh yes/no check (real words per frequency band + made-up words).
- `POST /api/stats/vocab-check?target=de`: store the answers; returns the new estimate.
- `GET  /api/stats/mocks?target=de`: official mock exam results (newest first) with a verdict each, and the
  formats (modules and default maxima) for the form.
- `PUT  /api/stats/mocks/{id}?target=de`: log or edit one (the app makes the id; idempotent for the outbox).
- `POST /api/stats/mocks/{id}/delete?target=de`: delete one (idempotent).

The contract lives in web/src/lib/stats-api.ts; keep the two in step.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..config import Settings
from ..course import store
from ..srs.stages import stage_counts
from ..stats import mocks as M
from ..stats import skills as K
from ..stats import vocab as V
from .routes import get_settings

router = APIRouter(prefix="/api/stats", tags=["stats"])

SOURCE_LABELS = {"reading": "Reading help", "src:news": "News", "talk": "Talk", "phrases": "Redemittel",
                 "own": "Your own texts"}


class CourseRef(BaseModel):
    id: str
    title: str
    exam: bool


class SourceRow(BaseModel):
    source: str
    label: str
    counts: dict[str, int]


class StagesOut(BaseModel):
    stages: list[str]
    total: dict[str, int]
    due: dict[str, int]
    sources: list[SourceRow]


class StatsOut(BaseModel):
    target: str
    course: CourseRef | None
    stages: StagesOut
    vocab: V.Estimate
    skills: K.SkillsOut | None


def _source_label(source: str, course_title: str | None) -> str:
    if source.startswith("course:"):
        return f"Course · {course_title}" if course_title else "Course"
    if source in SOURCE_LABELS:
        return SOURCE_LABELS[source]
    return source.removeprefix("src:").capitalize()


@router.get("", response_model=StatsOut)
def get_stats(target: str, support: str = "en", s: Settings = Depends(get_settings)) -> StatsOut:
    course = next((c for c in store.load_courses(s) if c.target == target and c.support == support), None)
    counts = stage_counts(s, target, course.id if course else None)
    order = ["course:", "reading", "src:news", "phrases", "talk"]
    def rank(src: str) -> int:
        return next((i for i, o in enumerate(order) if src.startswith(o)), len(order))
    rows = [SourceRow(source=src, label=_source_label(src, course.title if course else None), counts=c)
            for src, c in sorted(counts["by_source"].items(), key=lambda kv: (rank(kv[0]), kv[0]))]
    return StatsOut(
        target=target,
        course=CourseRef(id=course.id, title=course.title, exam=bool(course.exam)) if course else None,
        stages=StagesOut(stages=counts["stages"], total=counts["total"], due=counts["due"], sources=rows),
        vocab=V.estimate(s, target, course.id if course else None),
        skills=K.skill_stats(s, course) if course else None,
    )


class CheckOut(BaseModel):
    items: list[V.CheckItem]
    per_band: int
    pseudo: int


@router.get("/vocab-check", response_model=CheckOut)
def vocab_check(target: str, support: str = "en", s: Settings = Depends(get_settings)) -> CheckOut:
    if not V.available(target):
        raise HTTPException(404, "No vocabulary check for this language yet.")
    course = next((c for c in store.load_courses(s) if c.target == target and c.support == support), None)
    return CheckOut(items=V.make_check(s, target, course_id=course.id if course else None),
                    per_band=V.PER_BAND, pseudo=V.PSEUDO)


class CheckIn(BaseModel):
    answers: list[V.CheckAnswer] = Field(max_length=200)


@router.post("/vocab-check", response_model=V.Estimate)
def submit_check(target: str, body: CheckIn, support: str = "en", s: Settings = Depends(get_settings)) -> V.Estimate:
    if not V.available(target):
        raise HTTPException(404, "No vocabulary check for this language yet.")
    try:
        V.record_check(s, target, body.answers)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    course = next((c for c in store.load_courses(s) if c.target == target and c.support == support), None)
    return V.estimate(s, target, course.id if course else None)


# ---- official mock exams (MOCK) ------------------------------------------------------------

@router.get("/mocks", response_model=M.MocksOut)
def get_mocks(target: str, s: Settings = Depends(get_settings)) -> M.MocksOut:
    try:
        return M.overview(s, target)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.put("/mocks/{mock_id}", response_model=M.MockOut)
def save_mock(target: str, mock_id: str, body: M.MockIn, s: Settings = Depends(get_settings)) -> M.MockOut:
    """Log or edit a result under the app's own id (idempotent; a replay carries `at`)."""
    try:
        return M.describe(M.upsert(s, target, mock_id, body))
    except M.Conflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


class DeleteIn(BaseModel):
    at: datetime | None = None


@router.post("/mocks/{mock_id}/delete")
def delete_mock(target: str, mock_id: str, body: DeleteIn | None = None,
                s: Settings = Depends(get_settings)) -> dict[str, bool]:
    """Delete a result (POST so the offline outbox can replay it; deleting twice is fine)."""
    try:
        existed = M.delete(s, target, mock_id, body.at if body else None)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"ok": True, "existed": existed}
