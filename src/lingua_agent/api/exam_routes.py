"""German B1 exam practice. Answer keys stay server-side until submission."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from ..config import Settings
from ..course import exam, store
from ..course.models import CourseDef
from .identity import identify, require_owner
from .routes import get_settings

router = APIRouter(prefix="/api/courses/{course_id}/exam", tags=["exam practice"])


class ActivitySummary(BaseModel):
    id: str
    version: int
    kind: str
    title: str
    description: str
    minutes: int
    review: exam.Review


class Recommendation(BaseModel):
    activity_id: str
    title: str
    reason: str


PlacementStatus = Literal["unavailable", "available", "skipped", "completed"]


class Overview(BaseModel):
    activities: list[ActivitySummary]
    placement: PlacementStatus
    signals: list[exam.Signal]
    recommendation: Recommendation | None


class SectionView(BaseModel):
    id: str
    title: str
    instructions: str
    format: str
    passages: list[exam.Passage]
    questions: list[exam.Prompt]


class Key(BaseModel):
    answer: str
    evidence: str
    explanation: str


class ActivityView(ActivitySummary):
    sections: list[SectionView]
    keys: dict[str, Key] | None = None


class ReviewRequest(BaseModel):
    version: int
    review: exam.Review


def _review_key(activity: exam.Activity) -> str:
    return f"{activity.id}:{activity.version}"


def _summaries(s: Settings, course: CourseDef, owner: bool) -> list[ActivitySummary]:
    reviews = store.load_exam_reviews(s, course.id)
    out = []
    for activity in course.exam:
        status = reviews.get(_review_key(activity), activity.authored_review)
        if owner or status == "approved":
            out.append(ActivitySummary(**activity.model_dump(exclude={"review", "sections"}), review=status))
    return out


def _recommend(activities: list[ActivitySummary], signals: list[exam.Signal], placement: PlacementStatus,
               attempted: set[str]) -> Recommendation | None:
    diagnostic = next((a for a in activities if a.kind == "placement"), None)
    if diagnostic and placement == "available":
        return Recommendation(activity_id=diagnostic.id, title=diagnostic.title,
                              reason="Sample your reading and grammar before choosing a drill.")
    by_id = {a.id: a for a in activities}
    for status in ("needs practice", "unassessed"):
        for signal in signals:
            if signal.status != status:
                continue
            drill_id = exam.SKILLS[signal.skill][1]
            if drill_id is None or drill_id not in by_id:
                continue
            if status == "unassessed" and drill_id in attempted:
                continue
            drill = by_id[drill_id]
            return Recommendation(activity_id=drill.id, title=drill.title,
                                  reason=f"{signal.label}. {signal.reason}")
    reading = next((a for a in activities if a.kind == "reading"), None)
    if reading:
        return Recommendation(activity_id=reading.id, title=reading.title,
                              reason="Practise the five Lesen formats.")
    return None


def overview(s: Settings, course: CourseDef, owner: bool) -> Overview | None:
    if not course.exam:
        return None
    activities = _summaries(s, course, owner)
    progress = store.load_exam_progress(s, course.id)
    placement_ids = {(a.id, a.version) for a in activities if a.kind == "placement"}
    placement: PlacementStatus = "unavailable"
    if placement_ids:
        placement = "available"
        if any((a.activity_id, a.version) in placement_ids for a in progress.attempts):
            placement = "completed"
        elif progress.placement_skipped:
            placement = "skipped"
    signals = exam.profile(progress.attempts)
    attempted = {a.activity_id for a in progress.attempts}
    return Overview(activities=activities, placement=placement, signals=signals,
                    recommendation=_recommend(activities, signals, placement, attempted))


def _activity(s: Settings, course_id: str, activity_id: str, owner: bool) -> tuple[exam.Activity, ActivitySummary]:
    course = store.get_course(s, course_id)
    if course:
        activity = next((a for a in course.exam if a.id == activity_id), None)
        summary = next((a for a in _summaries(s, course, owner) if a.id == activity_id), None)
        if activity and summary:
            return activity, summary
    raise HTTPException(404, "Exam activity not found.")


@router.post("/placement/skip", status_code=204)
def skip_placement(course_id: str, request: Request, s: Settings = Depends(get_settings)) -> Response:
    course = store.get_course(s, course_id)
    if not course or not any(a.kind == "placement" for a in _summaries(s, course, identify(request).owner)):
        raise HTTPException(404, "Placement is unavailable.")
    with exam.write_lock:
        progress = store.load_exam_progress(s, course_id)
        if not progress.placement_skipped:
            progress.placement_skipped = True
            store.save_exam_progress(s, course_id, progress)
    return Response(status_code=204)


@router.get("/{activity_id}", response_model=ActivityView)
def get_activity(course_id: str, activity_id: str, request: Request, response: Response, review: bool = False,
                 s: Settings = Depends(get_settings)) -> ActivityView:
    owner = identify(request).owner
    response.headers["Cache-Control"] = "no-store"
    if review:
        require_owner(request)
    activity, summary = _activity(s, course_id, activity_id, owner)
    sections = [
        SectionView(
            **section.model_dump(exclude={"questions", "review"}),
            questions=[exam.Prompt(id=q.id, prompt=q.prompt, choices=section.options(q), skills=q.skills,
                                   review=q.review) for q in section.questions],
        ) for section in activity.sections
    ]
    keys = {q.id: Key(answer=q.answer, evidence=q.evidence, explanation=q.explanation)
            for section in activity.sections for q in section.questions} if review else None
    return ActivityView(**summary.model_dump(), sections=sections, keys=keys)


@router.put("/{activity_id}/status", status_code=204, dependencies=[Depends(require_owner)])
def set_review(course_id: str, activity_id: str, body: ReviewRequest,
               s: Settings = Depends(get_settings)) -> Response:
    with exam.write_lock:
        activity, _ = _activity(s, course_id, activity_id, owner=True)
        if activity.version != body.version:
            raise HTTPException(409, "This activity changed. Reopen it before reviewing.")
        reviews = store.load_exam_reviews(s, course_id)
        reviews[_review_key(activity)] = body.review
        store.save_exam_reviews(s, course_id, reviews)
    return Response(status_code=204)


@router.post("/{activity_id}/submit", response_model=exam.Attempt)
def submit(course_id: str, activity_id: str, body: exam.Submission, request: Request,
           s: Settings = Depends(get_settings)) -> exam.Attempt:
    with exam.write_lock:
        activity, _ = _activity(s, course_id, activity_id, identify(request).owner)
        progress = store.load_exam_progress(s, course_id)
        previous = next((a for a in progress.attempts if a.id == body.id), None)
        if previous is not None:
            if (previous.activity_id, previous.version) != (activity_id, body.version):
                raise HTTPException(409, "This submission ID has already been used.")
            return previous
        if activity.version != body.version:
            raise HTTPException(409, "This activity changed. Reopen it before submitting.")
        try:
            attempt = exam.grade(activity, body)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        progress.attempts.append(attempt)
        store.save_exam_progress(s, course_id, progress)
    return attempt
