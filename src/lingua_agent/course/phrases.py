"""Redemittel in the Lab: common phrases grouped by what they do, and short context exercises.

Sets are hand-written YAML (`course/data/phrases/<course>.yaml`), original wording only. A set is `pending`
until the owner approves it in the app (approvals in `${shared_data_dir}/phrase_reviews.json` override the
YAML); pending sets are shown to the owner only. Sets that train an exam task carry `exam: true` and show
an "Exam" label; the rest are general German.

Exercises, all checked here so answers never reach the client before the learner commits:
- `gap`: a short dialogue or message with one `___`; pick from `choices`, or type the phrase when there are none
  (German leniencies from the Grammar Lab: ae/oe/ue/ss and a missing full stop pass with a note).
- `register`: a situation; pick the line that fits who you are talking or writing to.
- `order`: put the chunks of a reply in order (`parts` is the right order; the client gets them shuffled).
"""

from __future__ import annotations

import json
import random
import re
from functools import lru_cache
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field, model_validator

from . import grammar as G

DATA = Path(__file__).parent / "data" / "phrases"
GAP = "___"

Review = Literal["pending", "approved"]
Register = Literal["neutral", "formal", "informal"]


class Sentence(BaseModel):
    text: str
    gloss: str


class Phrase(BaseModel):
    id: str
    text: str                    # the chunk to learn, with … where the learner fills in
    gloss: str                   # English
    level: Register = Field("neutral", alias="register")
    note: str = ""               # grammar or usage hint (English)
    example: Sentence            # an original sentence using it
    speak: str = ""              # what the voice reads, when the chunk without its … sounds odd

    model_config = {"populate_by_name": True}

    @property
    def say(self) -> str:
        """What the voice reads: `speak`, or the chunk without the ellipses (and a question mark they left alone)."""
        if self.speak:
            return self.speak
        text = re.sub(r"…\s+(?=[A-ZÄÖÜ])", ". ", self.text.replace(" / ", ". "))
        text = text.replace("…?", "").replace("…", " ")
        text = re.sub(r"\s+([,.?!:])", r"\1", " ".join(text.split()))
        return re.sub(r"([,.?!])\.", r"\1", text).replace(",.", ".").strip(" ,:")


class Line(BaseModel):
    who: str = ""
    text: str


class Exercise(BaseModel):
    id: str
    kind: Literal["gap", "register", "order"]
    situation: str                                   # English: who, where, what for
    lines: list[Line] = Field(default_factory=list)  # gap: the dialogue, one line holds ___
    prompt: str = ""                                 # the question under the situation
    choices: list[str] = Field(default_factory=list)
    parts: list[str] = Field(default_factory=list)   # order: chunks in the right order
    answer: str = ""
    accept: list[str] = Field(default_factory=list)
    why: str = ""

    @model_validator(mode="after")
    def _shape(self) -> Exercise:
        if self.kind == "order":
            if len(self.parts) < 3:
                raise ValueError(f"{self.id}: an order exercise needs at least three parts")
            self.answer = self.answer or " ".join(self.parts)
        if self.kind == "gap" and sum(line.text.count(GAP) for line in self.lines) != 1:
            raise ValueError(f"{self.id}: a gap exercise needs exactly one {GAP}")
        if self.kind == "register" and not self.choices:
            raise ValueError(f"{self.id}: a register exercise needs choices")
        if self.kind != "order" and not self.answer:
            raise ValueError(f"{self.id}: no answer")
        if self.choices and self.answer not in self.choices:
            raise ValueError(f"{self.id}: the answer is not among the choices")
        return self

    @property
    def typed(self) -> bool:
        return self.kind == "gap" and not self.choices

    def shuffled(self) -> list[str]:
        """The parts in a fixed scrambled order (never the right one)."""
        parts = list(self.parts)
        rnd = random.Random(self.id)
        while parts == self.parts:
            rnd.shuffle(parts)
        return parts


class UsedIn(BaseModel):
    writing: list[str] = Field(default_factory=list)  # Schreiben task ids in the course YAML
    talk: list[str] = Field(default_factory=list)     # Talk scenario ids (Sprechen)


class PhraseSet(BaseModel):
    id: str
    title: str                    # English: what the phrases do
    title_target: str             # German
    exam: bool = False            # trains a Goethe B1 task: shown with an "Exam" label
    review: Review = "pending"
    intro: str = ""
    used_in: UsedIn = Field(default_factory=UsedIn)
    phrases: list[Phrase]
    exercises: list[Exercise] = Field(default_factory=list)


class PhraseBook(BaseModel):
    course: str
    license: str = ""
    sets: list[PhraseSet]

    @model_validator(mode="after")
    def _unique(self) -> PhraseBook:
        ids = [s.id for s in self.sets]
        ids += [p.id for s in self.sets for p in s.phrases]
        ids += [e.id for s in self.sets for e in s.exercises]
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        if dupes:
            raise ValueError(f"duplicate ids: {', '.join(dupes)}")
        return self


@lru_cache(maxsize=8)
def _load(path: str, mtime: float) -> PhraseBook:
    return PhraseBook.model_validate(yaml.safe_load(Path(path).read_text("utf-8")))


def load(course_id: str) -> PhraseBook | None:
    path = DATA / f"{course_id}.yaml"
    if not path.exists():
        return None
    return _load(str(path), path.stat().st_mtime)


# ---- review ---------------------------------------------------------------------------

def approvals_path(shared_dir: Path) -> Path:
    return shared_dir / "phrase_reviews.json"


def approvals(shared_dir: Path) -> dict[str, str]:
    """Set id → review status set by the owner in the app, overriding the YAML."""
    path = approvals_path(shared_dir)
    try:
        return json.loads(path.read_text("utf-8")) if path.exists() else {}
    except ValueError:
        return {}


def set_approval(shared_dir: Path, set_id: str, review: Review) -> None:
    data = approvals(shared_dir)
    data[set_id] = review
    path = approvals_path(shared_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1), "utf-8")


def visible(book: PhraseBook, shared_dir: Path, owner: bool) -> list[PhraseSet]:
    """The sets this learner may open, with the owner's approvals applied (pending ones for the owner only)."""
    reviewed = approvals(shared_dir)
    out = [s.model_copy(update={"review": reviewed.get(s.id, s.review)}) for s in book.sets]
    return [s for s in out if owner or s.review == "approved"]


# ---- checking ---------------------------------------------------------------------------

def check(ex: Exercise, given: str, lang: str = "de") -> tuple[bool, str | None]:
    """(right, note). Choices and order are exact; typed gaps get the Grammar Lab's German leniencies."""
    given = " ".join(given.split())
    if not given:
        return False, None
    if ex.kind == "order" or ex.choices:
        return given == " ".join(ex.answer.split()), None
    task = G.Task(kind="predict", prompt="", answer=ex.answer, accept=ex.accept)
    return G.check_answer(task, given, lang)


def links_of(book: PhraseBook) -> dict[str, dict[str, list[str]]]:
    """Writing task / Talk scenario id → the phrase sets that list it, for "Useful phrases" on those screens."""
    out: dict[str, dict[str, list[str]]] = {"writing": {}, "talk": {}}
    for s in book.sets:
        for kind in ("writing", "talk"):
            for target in getattr(s.used_in, kind):
                out[kind].setdefault(target, []).append(s.id)
    return out
