"""German B1 exam practice. Answer keys stay server-side until submission."""

from __future__ import annotations

from collections import Counter
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from ..config import Settings
from ..course import exam, grammar, listening, store, writing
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
    attempts: int = 0  # finished sessions of this activity (any version), so the Path road can mark it walked


class GrammarLink(BaseModel):
    id: str
    title: str


class Recommendation(BaseModel):
    activity_id: str
    title: str
    reason: str
    kind: Literal["exam", "writing"] = "exam"


PlacementStatus = Literal["unavailable", "available", "skipped", "completed"]


class Overview(BaseModel):
    activities: list[ActivitySummary]
    placement: PlacementStatus
    signals: list[exam.Signal]
    recommendation: Recommendation | None
    sessions_done: int = 0  # finished exam and writing sessions, all of them (the Path uses per-activity attempts)
    grammar: list[GrammarLink] = []  # Grammar Lab topics behind the skills that need practice (Today links them)


class SpeakerView(BaseModel):
    id: str
    name: str


class ClipView(BaseModel):
    """A listening clip before submission: no transcript. `audio_url` is None without a server voice."""
    id: str
    title: str
    context: str
    speakers: list[SpeakerView]
    audio_url: str | None


class SectionView(BaseModel):
    id: str
    title: str
    instructions: str
    format: str
    passages: list[exam.Passage]
    questions: list[exam.Prompt]
    clips: list[ClipView] = []
    plays: int | None = None


class TranscriptLine(BaseModel):
    speaker: str
    text: str
    start: float | None = None


def clip_views(s: Settings, course: CourseDef, activity: exam.Activity, section: exam.Section) -> list[ClipView]:
    voice = listening.available(s, course.target)
    return [ClipView(id=c.id, title=c.title, context=c.context,
                     speakers=[SpeakerView(id=sp.id, name=sp.name) for sp in c.speakers],
                     audio_url=(f"/api/courses/{course.id}/exam/{activity.id}/audio/{c.id}"
                                f"?v={listening.clip_hash(s, course.target, c)}") if voice else None)
            for c in section.clips]


def transcripts(s: Settings, course: CourseDef, activity: exam.Activity) -> dict[str, list[TranscriptLine]]:
    out = {}
    for section in activity.sections:
        for clip in section.clips:
            names = {sp.id: sp.name for sp in clip.speakers}
            hit = listening.cached(s, course.target, clip) if listening.available(s, course.target) else None
            starts = hit[1] if hit else [None] * len(clip.lines)
            out[clip.id] = [TranscriptLine(speaker=names[line.speaker], text=line.text, start=start)
                            for line, start in zip(clip.lines, starts)]
    return out


class Key(BaseModel):
    answer: str
    evidence: str
    explanation: str
    grammar: str | None = None  # the Grammar Lab topic behind the question


class ActivityView(ActivitySummary):
    sections: list[SectionView]
    keys: dict[str, Key] | None = None
    transcripts: dict[str, list[TranscriptLine]] | None = None


class ReviewRequest(BaseModel):
    version: int
    review: exam.Review


def _review_key(activity: exam.Activity) -> str:
    return f"{activity.id}:{activity.version}"


def review_key(task: writing.WritingTask) -> str:
    return f"{task.id}:{task.version}"


def visible_tasks(s: Settings, course_id: str, owner: bool) -> list[tuple[writing.WritingTask, exam.Review]]:
    course = store.get_course(s, course_id)
    if not course:
        return []
    reviews = store.load_exam_reviews(s, course_id)
    out = []
    for task in course.writing:
        status = reviews.get(review_key(task), task.review)
        if owner or status == "approved":
            out.append((task, status))
    return out


def _summaries(s: Settings, course: CourseDef, owner: bool) -> list[ActivitySummary]:
    reviews = store.load_exam_reviews(s, course.id)
    out = []
    for activity in course.exam:
        status = reviews.get(_review_key(activity), activity.authored_review)
        if owner or status == "approved":
            out.append(ActivitySummary(**activity.model_dump(exclude={"review", "sections"}), review=status))
    return out


def _writing_recommendation(tasks: list[writing.WritingTask], attempts: list[writing.WritingAttempt],
                            signal: exam.Signal) -> Recommendation | None:
    task = writing.pick_task(tasks, attempts)
    if task is None:
        return None
    label = writing.TASK_TYPES[task.type]["label"]
    if task.type not in {a.type for a in attempts}:
        reason = f"Schreiben {label}: not tried yet. {task.minutes} min, about {task.words} words."
    else:
        reason = f"Schreiben {label}. {signal.reason}"
    return Recommendation(activity_id=task.id, title=task.title, reason=reason, kind="writing")


def _recommend(activities: list[ActivitySummary], signals: list[exam.Signal], placement: PlacementStatus,
               attempted: set[str], tasks: list[writing.WritingTask] | None = None,
               progress: exam.Progress | None = None,
               writing_attempts: list[writing.WritingAttempt] | None = None) -> Recommendation | None:
    tasks, writing_attempts = tasks or [], writing_attempts or []
    diagnostic = next((a for a in activities if a.kind == "placement"), None)
    if diagnostic and placement == "available":
        return Recommendation(activity_id=diagnostic.id, title=diagnostic.title,
                              reason="Sample your reading and grammar before choosing a drill.")
    if tasks and not writing_attempts and placement == "completed":
        probe = next((t for t in tasks if t.probe), None)
        if probe:  # placement, second sitting: a short writing sample
            return Recommendation(activity_id=probe.id, title=probe.title, kind="writing",
                                  reason=f"Placement, part 2: a short email to sample your writing "
                                         f"({probe.minutes} min).")
    writing_signal = next((s for s in signals if s.skill == "writing"), None)
    if tasks and writing_signal and writing_signal.status != "consistent":
        # Alternate modules: after a reading activity, offer writing before the next drill.
        last_reading = progress.attempts[-1].submitted_at if progress and progress.attempts else None
        last_writing = writing_attempts[-1].submitted_at if writing_attempts else None
        if last_reading and (last_writing is None or last_reading > last_writing):
            if rec := _writing_recommendation(tasks, writing_attempts, writing_signal):
                return rec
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
    if tasks and writing_signal:
        return _writing_recommendation(tasks, writing_attempts, writing_signal)
    return None


def _grammar_links(signals: list[exam.Signal], topics: dict[str, str]) -> list[GrammarLink]:
    """The rule cards behind current misses, weakest skill first, once each, only ones this learner may open."""
    ids = dict.fromkeys(sig.grammar for sig in signals if sig.status == "needs practice" and sig.grammar in topics)
    return [GrammarLink(id=i, title=topics[i]) for i in ids if i]


def overview(s: Settings, course: CourseDef, owner: bool) -> Overview | None:
    if not course.exam and not course.writing:
        return None
    activities = _summaries(s, course, owner)
    tasks = [task for task, _ in visible_tasks(s, course.id, owner)]
    activities += [ActivitySummary(id=task.id, version=task.version, kind="writing", title=task.title,
                                   description=f"{writing.TASK_TYPES[task.type]['label']} · about {task.words} words",
                                   minutes=task.minutes, review=status)
                   for task, status in visible_tasks(s, course.id, owner)]
    writing_attempts = store.load_writing_progress(s, course.id).attempts
    progress = store.load_exam_progress(s, course.id)
    placement_ids = {(a.id, a.version) for a in activities if a.kind == "placement"}
    placement: PlacementStatus = "unavailable"
    if placement_ids:
        placement = "available"
        if any((a.activity_id, a.version) in placement_ids for a in progress.attempts):
            placement = "completed"
        elif progress.placement_skipped:
            placement = "skipped"
    signals = [writing.signal(writing_attempts) if sig.skill == "writing" else sig
               for sig in exam.profile(progress.attempts)]
    attempted = {a.activity_id for a in progress.attempts}
    counts = Counter([a.activity_id for a in progress.attempts] + [a.task_id for a in writing_attempts])
    activities = [a.model_copy(update={"attempts": counts[a.id]}) for a in activities]
    return Overview(activities=activities, placement=placement, signals=signals,
                    recommendation=_recommend(activities, signals, placement, attempted, tasks, progress,
                                              writing_attempts),
                    grammar=_grammar_links(signals, grammar.visible_titles(course.id, s.shared_data_dir, owner)),
                    sessions_done=len(progress.attempts) + len(writing_attempts))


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
    course = store.get_course(s, course_id)
    assert course is not None
    sections = [
        SectionView(
            **section.model_dump(exclude={"questions", "review", "clips"}),
            questions=[exam.Prompt(id=q.id, prompt=q.prompt, choices=section.options(q), skills=q.skills,
                                   review=q.review, clip=q.clip) for q in section.questions],
            clips=clip_views(s, course, activity, section),
        ) for section in activity.sections
    ]
    keys = {q.id: Key(answer=q.answer, evidence=q.evidence, explanation=q.explanation, grammar=exam.grammar_of(q))
            for section in activity.sections for q in section.questions} if review else None
    return ActivityView(**summary.model_dump(), sections=sections, keys=keys,
                        transcripts=transcripts(s, course, activity) if review else None)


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
