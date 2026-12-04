"""Goethe B1 Schreiben practice: authored writing tasks, attempts, self review and the writing signal.

Three task types mirror the exam: an informal email (~80 words, 20 min), a forum contribution giving an
opinion (~80 words, 25 min) and a short formal email (~40 words, 15 min). An attempt stores the text the
learner submitted. Evidence for the skill profile comes from the learner's own rubric ratings and is
marked self-assessed; model feedback (see `writing_feedback`) is advice shown next to it, not evidence.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from ..models.base import utcnow
from .exam import Review, Signal

TaskType = Literal["informal-email", "forum", "formal-email"]
Criterion = Literal["task", "coherence", "register", "vocabulary", "grammar"]
Rating = Literal["not yet", "partly", "met"]

TASK_TYPES: dict[TaskType, dict] = {
    "informal-email": {"label": "Teil 1 · informal email", "words": 80, "minutes": 20},
    "forum": {"label": "Teil 2 · forum opinion", "words": 80, "minutes": 25},
    "formal-email": {"label": "Teil 3 · formal email", "words": 40, "minutes": 15},
}

CRITERIA: dict[Criterion, tuple[str, str]] = {
    "task": ("Task points covered", "Every point in the task is answered with at least one full sentence."),
    "coherence": ("Coherence and connectors", "Ideas follow in order and are linked (weil, deshalb, aber, "
                                               "außerdem, trotzdem, zum Schluss …)."),
    "register": ("Register and form", "Greeting, closing and du/Sie fit the reader; the text has the "
                                      "shape of an email or forum post."),
    "vocabulary": ("Vocabulary", "Words fit the topic and vary; few words are repeated or borrowed from "
                                 "English."),
    "grammar": ("Grammar", "Verb position (V2, verb-final after weil/dass), endings and tenses are under "
                           "control, so mistakes do not get in the way of understanding."),
}

GENERAL_CHECKLIST: dict[TaskType, list[str]] = {
    "informal-email": [
        "A friendly greeting and closing (Liebe …, / Lieber …, … Viele Grüße)",
        "du / dich / dir / dein all the way through",
        "At least two connectors (weil, dass, deshalb, aber, trotzdem …)",
        "Roughly 80 words (65–100 is fine)",
    ],
    "forum": [
        "A clear opinion near the start (Ich finde / Meiner Meinung nach …)",
        "At least one reason and one example from your own life",
        "The other side mentioned or answered (Natürlich … aber …)",
        "A short conclusion",
        "Roughly 80 words (65–100 is fine)",
    ],
    "formal-email": [
        "A formal greeting and closing (Sehr geehrte Frau … / Mit freundlichen Grüßen)",
        "Sie / Ihnen / Ihr all the way through, nothing informal",
        "Polite forms where you ask or suggest (Könnten Sie …, Ich würde gern …)",
        "Roughly 40 words (30–55 is fine)",
    ],
}

_WORD_RE = re.compile(r"[\wÄÖÜäöüß]+(?:[-'’][\wÄÖÜäöüß]+)*")


def count_words(text: str) -> int:
    """Words as a reader counts them: runs of letters/digits, hyphenated compounds count once."""
    return len(_WORD_RE.findall(text))


class WritingTask(BaseModel):
    id: str
    version: int = Field(ge=1)
    type: TaskType
    title: str
    situation: str = Field(min_length=1)  # German task text, as on the exam sheet
    points: list[str] = Field(min_length=1)  # what the text must cover (German)
    probe: bool = False  # the short placement writing sample
    phrases: list[str] = Field(default_factory=list)  # useful German chunks, shown after submission
    model_answer: str = Field(min_length=1)
    model_notes: str = Field(min_length=1)  # English: why the model answer works
    review: Review

    @property
    def words(self) -> int:
        return TASK_TYPES[self.type]["words"]

    @property
    def minutes(self) -> int:
        return TASK_TYPES[self.type]["minutes"]

    @property
    def checklist(self) -> list[str]:
        return [f"Covered: {point}" for point in self.points] + GENERAL_CHECKLIST[self.type]

    @model_validator(mode="after")
    def check_model_answer(self) -> WritingTask:
        n = count_words(self.model_answer)
        if not 0.75 * self.words <= n <= 1.4 * self.words:
            raise ValueError(f"{self.id}: model answer has {n} words, target about {self.words}")
        return self


class FeedbackPoint(BaseModel):
    point: str
    covered: Literal["yes", "partly", "no"]
    quote: str  # the learner's words that cover it, empty when not covered


class FeedbackCriterion(BaseModel):
    criterion: Criterion
    rating: Rating
    comment: str


class Correction(BaseModel):
    quote: str  # exact words from the learner's text
    issue: str
    suggestion: str
    explanation: str


class FeedbackDraft(BaseModel):
    """What a model returns. Validated and grounded before anyone sees it."""
    summary: str
    points: list[FeedbackPoint]
    criteria: list[FeedbackCriterion]
    corrections: list[Correction]


class Feedback(FeedbackDraft):
    provider: str
    model: str | None = None
    latency_seconds: float
    dropped: int = 0  # corrections removed because their quote is not in the learner's text
    created_at: datetime = Field(default_factory=utcnow)


class SelfReview(BaseModel):
    checklist: list[int] = Field(default_factory=list)  # indexes into the task's checklist that were ticked
    ratings: dict[Criterion, Rating]
    reviewed_at: datetime = Field(default_factory=utcnow)

    @model_validator(mode="after")
    def check_all_rated(self) -> SelfReview:
        if set(self.ratings) != set(CRITERIA):
            raise ValueError("Rate every rubric criterion.")
        return self


class WritingSubmission(BaseModel):
    id: UUID
    version: int = Field(ge=1)
    text: str = Field(min_length=1, max_length=4000)
    elapsed_seconds: int = Field(ge=0)
    revision_of: UUID | None = None


class WritingAttempt(BaseModel):
    id: UUID
    task_id: str
    version: int
    type: TaskType
    text: str
    words: int
    elapsed_seconds: int
    pacing_seconds: int
    revision_of: UUID | None = None
    submitted_at: datetime = Field(default_factory=utcnow)
    source: Literal["self-assessed"] = "self-assessed"
    self_review: SelfReview | None = None
    feedback: Feedback | None = None


class WritingProgress(BaseModel):
    attempts: list[WritingAttempt] = Field(default_factory=list)


def new_attempt(task: WritingTask, submission: WritingSubmission) -> WritingAttempt:
    text = submission.text.strip()
    if not text:
        raise ValueError("Write something before submitting.")
    return WritingAttempt(id=submission.id, task_id=task.id, version=task.version, type=task.type, text=text,
                          words=count_words(text), elapsed_seconds=submission.elapsed_seconds,
                          pacing_seconds=task.minutes * 60, revision_of=submission.revision_of)


_SCORE = {"not yet": 0, "partly": 1, "met": 2}


def _weak(review: SelfReview) -> list[str]:
    return [CRITERIA[c][0].lower() for c, r in review.ratings.items() if r == "not yet"]


def signal(attempts: list[WritingAttempt]) -> Signal:
    """The Schreiben signal from self review. Revisions count as practice, not independent evidence."""
    label = "Schreiben · self-assessed"
    reviewed = [a for a in attempts if a.self_review]
    if not reviewed:
        reason = ("Submitted, not yet rated. Use the self-review to record evidence." if attempts
                  else "No writing tasks yet.")
        return Signal(skill="writing", label=label, status="unassessed", reason=reason)
    latest = reviewed[-1]
    review = latest.self_review
    assert review is not None
    total = sum(_SCORE[r] for r in review.ratings.values())
    if weak := _weak(review):
        return Signal(skill="writing", label=label, status="needs practice",
                      reason=f"Rated not yet: {', '.join(weak)} (latest task).")
    if total < 7:
        return Signal(skill="writing", label=label, status="needs practice",
                      reason="Most criteria rated partly in the latest task.")
    independent: dict[str, WritingAttempt] = {}
    for attempt in reviewed:
        if attempt.revision_of is None:
            independent[attempt.task_id] = attempt  # latest independent attempt per task
    strong = [a for a in independent.values()
              if a.self_review and not _weak(a.self_review)
              and sum(_SCORE[r] for r in a.self_review.ratings.values()) >= 8]
    if len(strong) >= 2:
        return Signal(skill="writing", label=label, status="consistent",
                      reason="Rated met or nearly met on two different tasks.")
    return Signal(skill="writing", label=label, status="unassessed",
                  reason="Latest self-review is good. Confirm on another task.")


def pick_task(tasks: list[WritingTask], attempts: list[WritingAttempt]) -> WritingTask | None:
    """The next task: an untried task type first, then an untried task, then the least recent one."""
    if not tasks:
        return None
    order = list(TASK_TYPES)
    types_done = {a.type for a in attempts}
    last_seen = {a.task_id: i for i, a in enumerate(attempts)}

    def key(task: WritingTask) -> tuple:
        return (task.type in types_done, task.id in last_seen, last_seen.get(task.id, -1), order.index(task.type))

    return min(tasks, key=key)
