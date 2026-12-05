"""Course definitions (hand-authored YAML) and per-learner progress.

A course is static, reviewable data: units → lessons → items, plus stories and
role-play scenarios. Lesson exercises are generated from the items (`exercises.py`).
Exam activities have authored passages, questions and evidence.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from ..models.base import utcnow
from .exam import Activity, Review
from .writing import WritingTask


class CourseItem(BaseModel):
    id: str
    text: str
    tr: str | None = None
    gloss: str
    note: str | None = None


class CourseLesson(BaseModel):
    id: str
    title: str
    kind: Literal["script", "words", "phrases", "grammar"] = "words"
    note: str | None = None
    items: list[CourseItem]


class CourseUnit(BaseModel):
    id: str
    title: str
    goal: str = ""
    lessons: list[CourseLesson]
    story: str | None = None
    scenario: str | None = None
    review: Review | None = None  # authored content awaiting the owner's check ("pending")


class Speaker(BaseModel):
    name: str
    voice: Literal["male", "female"] = "female"


class StoryLine(CourseItem):
    id: str = ""  # filled in by the loader: "<story>-<index>"
    speaker: str


class StoryDef(BaseModel):
    id: str
    unit: str
    kind: Literal["story", "dialogue"] = "story"
    title: str
    title_gloss: str = ""
    speakers: dict[str, Speaker]
    lines: list[StoryLine]
    review: Review | None = None


class ScenarioPhrase(BaseModel):
    text: str
    tr: str | None = None
    gloss: str


class ScenarioDef(BaseModel):
    id: str
    unit: str
    title: str
    title_target: str = ""
    setting: str
    persona: str
    goal: str
    opener: ScenarioPhrase
    useful: list[ScenarioPhrase] = Field(default_factory=list)
    # Extra rules for the model (e.g. how an exam task runs). Not shown to the learner.
    instructions: str = ""
    # A short task card shown above the conversation (e.g. the Sprechen slide headings), one line per entry.
    card: list[str] = Field(default_factory=list)
    exam: bool = False  # an exam task (e.g. Goethe B1 Sprechen), labelled as such
    review: Review | None = None


class CourseDef(BaseModel):
    id: str
    target: str
    support: str
    level: str
    level_label: str = ""  # shown instead of `level` when the course spans several (e.g. "A2–B2")
    title: str
    description: str = ""
    units: list[CourseUnit]
    stories: list[StoryDef] = Field(default_factory=list)
    scenarios: list[ScenarioDef] = Field(default_factory=list)

    exam: list[Activity] = Field(default_factory=list)
    writing: list[WritingTask] = Field(default_factory=list)

    @model_validator(mode="after")
    def check_exam_activities(self) -> CourseDef:
        ids = [activity.id for activity in self.exam] + [task.id for task in self.writing]
        if len(set(ids)) != len(ids):
            raise ValueError(f"{self.id}: duplicate exam activity or writing task IDs")
        return self

    # -- lookups -------------------------------------------------------------

    def lessons(self) -> list[tuple[CourseUnit, CourseLesson]]:
        return [(u, lesson) for u in self.units for lesson in u.lessons]

    def unit(self, unit_id: str) -> CourseUnit | None:
        return next((u for u in self.units if u.id == unit_id), None)

    def lesson(self, lesson_id: str) -> tuple[CourseUnit, CourseLesson] | None:
        return next(((u, lesson) for u, lesson in self.lessons() if lesson.id == lesson_id), None)

    def items(self) -> dict[str, CourseItem]:
        return {i.id: i for _, lesson in self.lessons() for i in lesson.items}

    def story(self, story_id: str) -> StoryDef | None:
        return next((s for s in self.stories if s.id == story_id), None)

    def scenario(self, scenario_id: str) -> ScenarioDef | None:
        return next((s for s in self.scenarios if s.id == scenario_id), None)


# ---- progress -----------------------------------------------------------------

class LessonRecord(BaseModel):
    best_score: float
    attempts: int = 1
    completed_at: datetime = Field(default_factory=utcnow)


class ItemStats(BaseModel):
    seen: int = 0
    correct: int = 0
    wrong: int = 0
    last_seen: datetime | None = None

    @property
    def weakness(self) -> float:
        """Higher = needs more practice. Unseen-in-practice items sit in the middle."""
        return (self.wrong + 1) / (self.correct + self.wrong + 2)


class CourseProgress(BaseModel):
    course_id: str
    lessons: dict[str, LessonRecord] = Field(default_factory=dict)
    quizzes: dict[str, LessonRecord] = Field(default_factory=dict)  # by unit id
    grammar: dict[str, LessonRecord] = Field(default_factory=dict)  # grammar lab, by topic id
    phrases: dict[str, LessonRecord] = Field(default_factory=dict)  # Redemittel sets in the Lab, by set id
    items: dict[str, ItemStats] = Field(default_factory=dict)
    events: list[str] = Field(default_factory=list)  # applied event ids (offline replays are ignored)
    updated_at: datetime = Field(default_factory=utcnow)


class ActivityDay(BaseModel):
    day: date
    seconds: int = 0
    sessions: int = 0
