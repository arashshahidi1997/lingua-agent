"""Authored exam activities, deterministic grading and provisional skill signals."""

from __future__ import annotations

from datetime import datetime
from threading import Lock
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from ..models.base import utcnow

Review = Literal["pending", "approved"]
Skill = Literal["gist", "detail", "matching", "stance", "rules", "connectors",
                "listening", "writing", "speaking", "grammar-production", "vocabulary"]

# Order also breaks ties when two skills need the same amount of practice.
SKILLS: dict[Skill, tuple[str, str | None]] = {
    "matching": ("Lesen · matching constraints", "rules-drill"),
    "rules": ("Grammar recognition · modals and negation", "rules-drill"),
    "connectors": ("Grammar recognition · connectors and word order", "connectors-drill"),
    "detail": ("Lesen · paraphrased details", "press-drill"),
    "gist": ("Lesen · gist", "press-drill"),
    "stance": ("Lesen · author stance", "stance-drill"),
    "listening": ("Hören", None),
    "writing": ("Schreiben", None),
    "speaking": ("Sprechen", None),
    "grammar-production": ("Grammar production", None),
    "vocabulary": ("Vocabulary · comprehension and use", None),
}

NO_MATCH = "none"
write_lock = Lock()


class Choice(BaseModel):
    id: str
    label: str


class Passage(BaseModel):
    id: str
    title: str
    text: str
    review: Review


class Prompt(BaseModel):
    id: str
    prompt: str
    choices: list[Choice] = Field(default_factory=list)
    skills: list[Skill] = Field(min_length=1)
    review: Review


class Question(Prompt):
    answer: str
    evidence: str = Field(min_length=1)
    explanation: str = Field(min_length=1)


class Section(BaseModel):
    id: str
    title: str
    instructions: str
    format: Literal["judgement", "press", "matching", "stance", "rules", "grammar"]
    review: Review
    passages: list[Passage] = Field(default_factory=list)
    questions: list[Question] = Field(min_length=1)

    def options(self, question: Prompt) -> list[Choice]:
        if self.format != "matching":
            return question.choices
        return [*(Choice(id=p.id, label=p.title) for p in self.passages),
                Choice(id=NO_MATCH, label="Keine passende Anzeige")]

    @model_validator(mode="after")
    def check_keys(self) -> Section:
        passage_ids = {p.id for p in self.passages}
        if len(passage_ids) != len(self.passages) or NO_MATCH in passage_ids:
            raise ValueError(f"{self.id}: invalid passage IDs")
        for question in self.questions:
            choices = self.options(question)
            ids = {option.id for option in choices}
            if len(ids) != len(choices) or len(choices) < 2 or question.answer not in ids:
                raise ValueError(f"{question.id}: invalid choices or answer")
            if self.passages and not any(question.evidence in p.text for p in self.passages):
                raise ValueError(f"{question.id}: evidence must quote a passage")
        if self.format == "matching":
            keys = [q.answer for q in self.questions]
            if keys.count(NO_MATCH) != 1 or len(keys) != len(set(keys)):
                raise ValueError(f"{self.id}: matching requires unique keys and one no-match answer")
        return self


class Activity(BaseModel):
    id: str
    version: int = Field(ge=1)
    kind: Literal["placement", "reading", "drill"]
    title: str
    description: str
    minutes: int = Field(gt=0)
    review: Review
    sections: list[Section] = Field(min_length=1)

    @model_validator(mode="after")
    def check_ids(self) -> Activity:
        sections = {s.id for s in self.sections}
        questions = {q.id for s in self.sections for q in s.questions}
        if len(sections) != len(self.sections) or len(questions) != sum(len(s.questions) for s in self.sections):
            raise ValueError(f"{self.id}: duplicate section or question IDs")
        return self

    @property
    def authored_review(self) -> Review:
        statuses = [self.review]
        for section in self.sections:
            statuses.extend([section.review, *(p.review for p in section.passages),
                             *(q.review for q in section.questions)])
        return "approved" if all(status == "approved" for status in statuses) else "pending"


class ItemResult(BaseModel):
    section_id: str
    question_id: str
    skills: list[Skill]
    selected: str | None
    answer: str
    correct: bool
    evidence: str
    explanation: str


class Submission(BaseModel):
    id: UUID
    version: int = Field(ge=1)
    elapsed_seconds: int = Field(ge=0)
    answers: dict[str, str]


class Attempt(BaseModel):
    id: UUID
    activity_id: str
    version: int
    elapsed_seconds: int
    pacing_seconds: int | None
    submitted_at: datetime = Field(default_factory=utcnow)
    source: Literal["authored-key"] = "authored-key"
    assistance: Literal["none"] = "none"
    items: list[ItemResult]


class Progress(BaseModel):
    placement_skipped: bool = False
    attempts: list[Attempt] = Field(default_factory=list)


class Signal(BaseModel):
    skill: Skill
    label: str
    status: Literal["unassessed", "needs practice", "consistent"]
    reason: str


def grade(activity: Activity, submission: Submission) -> Attempt:
    questions = {q.id for s in activity.sections for q in s.questions}
    if not submission.answers.keys() <= questions:
        raise ValueError("Answer refers to an unknown question.")
    if activity.kind == "placement" and submission.answers.keys() != questions:
        raise ValueError("Answer every placement question before submitting.")
    results = []
    for section in activity.sections:
        used: set[str] = set()
        for question in section.questions:
            selected = submission.answers.get(question.id)
            if selected is not None and selected not in {c.id for c in section.options(question)}:
                raise ValueError("Unknown answer choice.")
            if section.format == "matching" and selected is not None:
                if selected in used:
                    raise ValueError("Use each notice and the no-match option at most once.")
                used.add(selected)
            results.append(ItemResult(section_id=section.id, question_id=question.id, skills=question.skills,
                                      selected=selected, answer=question.answer, correct=selected == question.answer,
                                      evidence=question.evidence, explanation=question.explanation))
    return Attempt(id=submission.id, activity_id=activity.id, version=activity.version,
                   elapsed_seconds=submission.elapsed_seconds,
                   pacing_seconds=activity.minutes * 60 if activity.kind == "reading" else None, items=results)


def profile(attempts: list[Attempt]) -> list[Signal]:
    # Replays tell us what needs work now. First attempts supply independent evidence.
    latest = {attempt.activity_id: attempt for attempt in attempts}
    first = {}
    for attempt in attempts:
        first.setdefault(attempt.activity_id, attempt)

    def answered(skill: Skill, attempt: Attempt) -> list[ItemResult]:
        return [item for item in attempt.items if skill in item.skills and item.selected is not None]

    signals = []
    for skill, (label, _) in SKILLS.items():
        recent = next((items for attempt in reversed(attempts)
                       if latest[attempt.activity_id] is attempt and (items := answered(skill, attempt))), [])
        fresh = [items for attempt in first.values() if (items := answered(skill, attempt))]
        if not recent:
            status, reason = "unassessed", "No answers recorded for this skill yet."
        elif (misses := sum(not item.correct for item in recent)):
            status, reason = "needs practice", f"{misses} of {len(recent)} answers missed in the latest activity."
        elif len(fresh) >= 2 and all(item.correct for items in fresh[-2:] for item in items):
            status, reason = "consistent", "Correct on first attempts at two different activities."
        else:
            status, reason = "unassessed", "Latest answers correct. Confirm on another activity."
        signals.append(Signal(skill=skill, label=label, status=status, reason=reason))
    return signals
