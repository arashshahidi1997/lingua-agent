"""Wortfamilien in the Lab (ETYM): big verb roots with their prefix verbs and nouns, and context drills.

Families are hand-written YAML (`course/data/families/<course>.yaml`), original wording only. Like the
Redemittel sets (phrases.py), a family is `pending` until the owner approves it in the app (approvals in
`${shared_data_dir}/family_reviews.json`) and pending families are shown to the owner only.

Each word has an English gloss, an original example (Piper reads both on demand), separable or not for
verbs, and an `exam` flag for words that keep coming up in B1 exam tasks. Words go into Review through
`srs.stages.add_word_card` at the `exposed` stage, like words met in reading. Drills are "pick the right
prefix verb": one sentence, one gap, choices from the same family; checked here so the answer never reaches
the client before the learner commits.
"""

from __future__ import annotations

import json
import random
from functools import lru_cache
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field, model_validator

DATA = Path(__file__).parent / "data" / "families"
GAP = "___"

Review = Literal["pending", "approved"]


class Example(BaseModel):
    text: str
    gloss: str


class Word(BaseModel):
    id: str
    text: str                     # as on the card: "aufstehen", "sich vorstellen", "der Zustand"
    gloss: str
    pos: Literal["verb", "noun", "adj"]
    sep: bool | None = None       # verbs: separable prefix
    exam: bool = False
    note: str = ""
    example: Example

    @property
    def lemma(self) -> str:
        """The word without article, "sich" or a trailing preposition: what the example must contain."""
        parts = self.text.replace("der/die ", "").split()
        parts = [p for p in parts if p not in ("der", "die", "das", "sich")]
        return parts[0] if parts else self.text


class Drill(BaseModel):
    id: str
    sentence: str                 # one ___
    gloss: str                    # English, shown after answering
    choices: list[str]
    answer: str
    why: str = ""

    @model_validator(mode="after")
    def _shape(self) -> Drill:
        if self.sentence.count(GAP) != 1:
            raise ValueError(f"{self.id}: a drill needs exactly one {GAP}")
        if self.answer not in self.choices or len(set(self.choices)) != len(self.choices) or len(self.choices) < 3:
            raise ValueError(f"{self.id}: needs three or more distinct choices including the answer")
        return self

    def shuffled(self) -> list[str]:
        """The choices in a fixed order per drill, with the answer not always first."""
        out = list(self.choices)
        random.Random(self.id).shuffle(out)
        return out


class Family(BaseModel):
    id: str
    root: str
    gloss: str
    english: str = ""             # an English relative of the root
    idea: str = ""                # the picture behind the root
    review: Review = "pending"
    intro: str = ""
    words: list[Word]
    drills: list[Drill] = Field(default_factory=list)


class FamilyBook(BaseModel):
    course: str
    license: str = ""
    families: list[Family]

    @model_validator(mode="after")
    def _unique(self) -> FamilyBook:
        ids = [f.id for f in self.families]
        ids += [w.id for f in self.families for w in f.words]
        ids += [d.id for f in self.families for d in f.drills]
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        if dupes:
            raise ValueError(f"duplicate ids: {', '.join(dupes)}")
        return self


@lru_cache(maxsize=8)
def _load(path: str, mtime: float) -> FamilyBook:
    return FamilyBook.model_validate(yaml.safe_load(Path(path).read_text("utf-8")))


def load(course_id: str) -> FamilyBook | None:
    path = DATA / f"{course_id}.yaml"
    if not path.exists():
        return None
    return _load(str(path), path.stat().st_mtime)


def approvals_path(shared_dir: Path) -> Path:
    return shared_dir / "family_reviews.json"


def approvals(shared_dir: Path) -> dict[str, str]:
    path = approvals_path(shared_dir)
    try:
        return json.loads(path.read_text("utf-8")) if path.exists() else {}
    except ValueError:
        return {}


def set_approval(shared_dir: Path, family_id: str, review: Review) -> None:
    data = approvals(shared_dir)
    data[family_id] = review
    path = approvals_path(shared_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1), "utf-8")


def visible(book: FamilyBook, shared_dir: Path, owner: bool) -> list[Family]:
    """The families this learner may open, approvals applied (pending ones for the owner only)."""
    reviewed = approvals(shared_dir)
    out = [f.model_copy(update={"review": reviewed.get(f.id, f.review)}) for f in book.families]
    return [f for f in out if owner or f.review == "approved"]


def check(drill: Drill, given: str) -> bool:
    return " ".join(given.split()) == drill.answer
