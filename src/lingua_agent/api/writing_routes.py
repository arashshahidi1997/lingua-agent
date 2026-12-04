"""German B1 Schreiben practice: tasks, submissions, self review and model feedback.

Model answers stay server-side until the learner has submitted the task once (or the owner reviews it).
Visibility follows the exam activities: guests only see tasks the owner approved (`.exam-reviews.json`).
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from ..config import Settings
from ..course import exam, store, writing, writing_feedback
from .exam_routes import ReviewRequest, review_key, visible_tasks
from .identity import charge_model_call, identify, require_owner
from .routes import get_settings

router = APIRouter(prefix="/api/courses/{course_id}/writing", tags=["exam practice"])

ATTEMPTS_SHOWN = 5


class Criterion(BaseModel):
    id: writing.Criterion
    label: str
    description: str


class ModelAnswer(BaseModel):
    text: str
    notes: str
    phrases: list[str]


class TaskView(BaseModel):
    id: str
    version: int
    type: writing.TaskType
    type_label: str
    title: str
    situation: str
    points: list[str]
    words: int
    minutes: int
    probe: bool
    review: exam.Review
    checklist: list[str]
    criteria: list[Criterion]
    feedback_available: bool
    answer: ModelAnswer | None = None
    attempts: list[writing.WritingAttempt]


class SelfReviewRequest(BaseModel):
    checklist: list[int]
    ratings: dict[writing.Criterion, writing.Rating]


def _task(s: Settings, course_id: str, task_id: str, owner: bool) -> tuple[writing.WritingTask, exam.Review]:
    found = next(((t, r) for t, r in visible_tasks(s, course_id, owner) if t.id == task_id), None)
    if not found:
        raise HTTPException(404, "Writing task not found.")
    return found


def _answer(task: writing.WritingTask) -> ModelAnswer:
    return ModelAnswer(text=task.model_answer, notes=task.model_notes, phrases=task.phrases)


@router.get("/{task_id}", response_model=TaskView)
def get_task(course_id: str, task_id: str, request: Request, response: Response, review: bool = False,
             s: Settings = Depends(get_settings)) -> TaskView:
    owner = identify(request).owner
    response.headers["Cache-Control"] = "no-store"
    if review:
        require_owner(request)
    task, status = _task(s, course_id, task_id, owner)
    attempts = [a for a in store.load_writing_progress(s, course_id).attempts if a.task_id == task.id]
    return TaskView(
        id=task.id, version=task.version, type=task.type, type_label=writing.TASK_TYPES[task.type]["label"],
        title=task.title, situation=task.situation, points=task.points, words=task.words, minutes=task.minutes,
        probe=task.probe, review=status, checklist=task.checklist,
        criteria=[Criterion(id=k, label=label, description=desc) for k, (label, desc) in writing.CRITERIA.items()],
        feedback_available=bool(writing_feedback.chain(s, owner)),
        answer=_answer(task) if review or attempts else None,
        attempts=attempts[-ATTEMPTS_SHOWN:][::-1],
    )


@router.put("/{task_id}/status", status_code=204, dependencies=[Depends(require_owner)])
def set_review(course_id: str, task_id: str, body: ReviewRequest, s: Settings = Depends(get_settings)) -> Response:
    with exam.write_lock:
        task, _ = _task(s, course_id, task_id, owner=True)
        if task.version != body.version:
            raise HTTPException(409, "This task changed. Reopen it before reviewing.")
        reviews = store.load_exam_reviews(s, course_id)
        reviews[review_key(task)] = body.review
        store.save_exam_reviews(s, course_id, reviews)
    return Response(status_code=204)


class SubmitResult(BaseModel):
    attempt: writing.WritingAttempt
    answer: ModelAnswer


@router.post("/{task_id}/submit", response_model=SubmitResult)
def submit(course_id: str, task_id: str, body: writing.WritingSubmission, request: Request,
           s: Settings = Depends(get_settings)) -> SubmitResult:
    with exam.write_lock:
        task, _ = _task(s, course_id, task_id, identify(request).owner)
        progress = store.load_writing_progress(s, course_id)
        previous = next((a for a in progress.attempts if a.id == body.id), None)
        if previous is not None:  # a retried request after a lost response
            if (previous.task_id, previous.version) != (task_id, body.version):
                raise HTTPException(409, "This submission ID has already been used.")
            return SubmitResult(attempt=previous, answer=_answer(task))
        if task.version != body.version:
            raise HTTPException(409, "This task changed. Reopen it before submitting.")
        if body.revision_of and not any(a.id == body.revision_of and a.task_id == task_id
                                        for a in progress.attempts):
            raise HTTPException(422, "The text you are revising was not found.")
        try:
            attempt = writing.new_attempt(task, body)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        progress.attempts.append(attempt)
        store.save_writing_progress(s, course_id, progress)
    return SubmitResult(attempt=attempt, answer=_answer(task))


def _find(progress: writing.WritingProgress, task_id: str, attempt_id: UUID) -> writing.WritingAttempt:
    attempt = next((a for a in progress.attempts if a.id == attempt_id and a.task_id == task_id), None)
    if attempt is None:
        raise HTTPException(404, "Attempt not found.")
    return attempt


@router.put("/{task_id}/attempts/{attempt_id}/self-review", response_model=writing.WritingAttempt)
def self_review(course_id: str, task_id: str, attempt_id: UUID, body: SelfReviewRequest, request: Request,
                s: Settings = Depends(get_settings)) -> writing.WritingAttempt:
    with exam.write_lock:
        task, _ = _task(s, course_id, task_id, identify(request).owner)
        if any(i < 0 or i >= len(task.checklist) for i in body.checklist):
            raise HTTPException(422, "Unknown checklist item.")
        try:
            review = writing.SelfReview(checklist=sorted(set(body.checklist)), ratings=body.ratings)
        except ValueError as exc:
            raise HTTPException(422, "Rate every rubric criterion.") from exc
        progress = store.load_writing_progress(s, course_id)
        attempt = _find(progress, task_id, attempt_id)
        attempt.self_review = review
        store.save_writing_progress(s, course_id, progress)
    return attempt


@router.post("/{task_id}/attempts/{attempt_id}/feedback", response_model=writing.WritingAttempt)
def feedback(course_id: str, task_id: str, attempt_id: UUID, request: Request,
             s: Settings = Depends(get_settings)) -> writing.WritingAttempt:
    owner = identify(request).owner
    task, _ = _task(s, course_id, task_id, owner)
    attempt = _find(store.load_writing_progress(s, course_id), task_id, attempt_id)
    if attempt.feedback is not None:
        return attempt
    if attempt.version != task.version:
        raise HTTPException(409, "This task changed since you wrote this text.")
    if not writing_feedback.chain(s, owner):
        raise HTTPException(503, "No feedback model is set up here. Use the self-review below.")
    charge_model_call(request, s)
    try:
        result = writing_feedback.request(s, owner, task, attempt.text)  # slow: no lock held meanwhile
    except writing_feedback.FeedbackUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    with exam.write_lock:
        progress = store.load_writing_progress(s, course_id)
        attempt = _find(progress, task_id, attempt_id)
        attempt.feedback = result
        store.save_writing_progress(s, course_id, progress)
    return attempt
