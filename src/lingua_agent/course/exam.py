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
                "listening-gist", "listening-detail", "listening-attribution", "writing", "speaking", "grammar-production", "vocabulary"]

# Order also breaks ties when two skills need the same amount of practice.
SKILLS: dict[Skill, tuple[str, str | None]] = {
    "matching": ("Lesen · matching constraints", "rules-drill"),
    "rules": ("Grammar recognition · modals and negation", "rules-drill"),
    "connectors": ("Grammar recognition · connectors and word order", "connectors-drill"),
    "detail": ("Lesen · paraphrased details", "press-drill"),
    "gist": ("Lesen · gist", "press-drill"),
    "stance": ("Lesen · author stance", "stance-drill"),
    "listening-detail": ("Hören · details", "hoeren-probe"),
    "listening-gist": ("Hören · gist and main points", "hoeren-probe"),
    "listening-attribution": ("Hören · who says what", "hoeren-speakers"),
    "writing": ("Schreiben", None),
    "speaking": ("Sprechen", None),
    "grammar-production": ("Grammar production", None),
    "vocabulary": ("Vocabulary · comprehension and use", None),
}

# The Grammar Lab topic behind a skill, for questions that don't name one (`Question.grammar`).
GRAMMAR_OF_SKILL: dict[Skill, str] = {"connectors": "g-connectors"}


def grammar_of(question: "Question") -> str | None:
    """The Grammar Lab topic behind a question: its own, else its skill's."""
    return question.grammar or next((GRAMMAR_OF_SKILL[k] for k in question.skills if k in GRAMMAR_OF_SKILL), None)


NO_MATCH = "none"
# Goethe B1 Hören: Teil 1 short texts (twice), Teil 2 information (once), Teil 3 conversation (once),
# Teil 4 discussion (twice). The play count is authored per section.
LISTENING_FORMATS = ("hoeren-short", "hoeren-info", "hoeren-conversation", "hoeren-discussion")
write_lock = Lock()


class Choice(BaseModel):
    id: str
    label: str


class Passage(BaseModel):
    id: str
    title: str
    text: str
    review: Review


class Speaker(BaseModel):
    id: str
    name: str
    voice: str  # a voice profile from listening.VOICES


class Line(BaseModel):
    speaker: str
    text: str = Field(min_length=1)


class Clip(BaseModel):
    """A listening text: shown by title and context, heard as audio, transcript after submission."""
    id: str
    title: str
    context: str
    speakers: list[Speaker] = Field(min_length=1)
    lines: list[Line] = Field(min_length=1)
    review: Review

    @model_validator(mode="after")
    def check_speakers(self) -> Clip:
        from .listening import VOICES

        ids = {s.id for s in self.speakers}
        if len(ids) != len(self.speakers) or any(s.voice not in VOICES for s in self.speakers):
            raise ValueError(f"{self.id}: duplicate speaker IDs or unknown voice")
        if any(line.speaker not in ids for line in self.lines):
            raise ValueError(f"{self.id}: line refers to an unknown speaker")
        return self


class Prompt(BaseModel):
    id: str
    prompt: str
    choices: list[Choice] = Field(default_factory=list)
    skills: list[Skill] = Field(min_length=1)
    review: Review
    clip: str | None = None  # listening: the clip this question belongs to


class Question(Prompt):
    answer: str
    evidence: str = Field(min_length=1)
    explanation: str = Field(min_length=1)
    grammar: str | None = None  # the Grammar Lab topic behind it (e.g. g-connectors); key-side, like the answer


class Section(BaseModel):
    id: str
    title: str
    instructions: str
    format: Literal["judgement", "press", "matching", "stance", "rules", "grammar",
                    "hoeren-short", "hoeren-info", "hoeren-conversation", "hoeren-discussion"]
    review: Review
    passages: list[Passage] = Field(default_factory=list)
    questions: list[Question] = Field(min_length=1)
    clips: list[Clip] = Field(default_factory=list)
    plays: int | None = Field(default=None, ge=1, le=2)  # listening: how often each clip may be heard

    @property
    def listening(self) -> bool:
        return self.format in LISTENING_FORMATS

    def clip_of(self, question: Prompt) -> Clip | None:
        return next((c for c in self.clips if c.id == question.clip), None)

    def options(self, question: Prompt) -> list[Choice]:
        if self.listening and not question.choices:
            clip = self.clip_of(question)
            if self.format == "hoeren-discussion" and clip:
                return [Choice(id=s.id, label=s.name) for s in clip.speakers]
            return [Choice(id="richtig", label="Richtig"), Choice(id="falsch", label="Falsch")]
        if self.format != "matching":
            return question.choices
        return [*(Choice(id=p.id, label=p.title) for p in self.passages),
                Choice(id=NO_MATCH, label="Keine passende Anzeige")]

    @model_validator(mode="after")
    def check_keys(self) -> Section:
        if self.listening:
            if not self.clips or self.plays is None or self.passages:
                raise ValueError(f"{self.id}: listening sections need clips and a play count, no passages")
            if len({c.id for c in self.clips}) != len(self.clips):
                raise ValueError(f"{self.id}: duplicate clip IDs")
            for question in self.questions:
                if question.clip is None and len(self.clips) == 1:
                    question.clip = self.clips[0].id
                clip = self.clip_of(question)
                if clip is None or not any(question.evidence in line.text for line in clip.lines):
                    raise ValueError(f"{question.id}: needs a clip whose transcript contains the evidence")
        elif self.clips or self.plays is not None:
            raise ValueError(f"{self.id}: only listening sections have clips")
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
    kind: Literal["placement", "reading", "listening", "drill"]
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
                             *(c.review for c in section.clips), *(q.review for q in section.questions)])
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
    grammar: str | None = None  # the Grammar Lab topic behind the question


class Submission(BaseModel):
    id: UUID
    version: int = Field(ge=1)
    elapsed_seconds: int = Field(ge=0)
    answers: dict[str, str]
    plays: dict[str, int] = Field(default_factory=dict)  # listening: clip ID -> times heard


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
    plays: dict[str, int] = Field(default_factory=dict)


class Progress(BaseModel):
    placement_skipped: bool = False
    attempts: list[Attempt] = Field(default_factory=list)


class Signal(BaseModel):
    skill: Skill
    label: str
    status: Literal["unassessed", "needs practice", "consistent"]
    reason: str
    grammar: str | None = None  # needs practice: the Grammar Lab topic behind the latest misses


def grade(activity: Activity, submission: Submission) -> Attempt:
    questions = {q.id for s in activity.sections for q in s.questions}
    if not submission.answers.keys() <= questions:
        raise ValueError("Answer refers to an unknown question.")
    if activity.kind == "placement" and submission.answers.keys() != questions:
        raise ValueError("Answer every placement question before submitting.")
    allowed = {c.id: s.plays or 0 for s in activity.sections for c in s.clips}
    for clip_id, count in submission.plays.items():
        if clip_id not in allowed or not 0 <= count <= allowed[clip_id]:
            raise ValueError("Play counts refer to an unknown clip or exceed the limit.")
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
                                      evidence=question.evidence, explanation=question.explanation,
                                      grammar=grammar_of(question)))
    return Attempt(id=submission.id, activity_id=activity.id, version=activity.version,
                   elapsed_seconds=submission.elapsed_seconds,
                   pacing_seconds=activity.minutes * 60 if activity.kind == "reading" else None, items=results,
                   plays=submission.plays)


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
        grammar = None
        if status == "needs practice":
            missed = [item.grammar for item in recent if not item.correct and item.grammar]
            grammar = max(missed, key=missed.count) if missed else GRAMMAR_OF_SKILL.get(skill)
        signals.append(Signal(skill=skill, label=label, status=status, reason=reason, grammar=grammar))
    return signals
