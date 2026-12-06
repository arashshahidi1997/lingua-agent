"""Wortfamilien in the Lab (ETYM): verb roots with their prefix verbs and nouns, cards, and context drills.

- `GET  /api/courses/{course}/families`: the families this learner may open (pending ones for the owner only).
- `GET  /api/courses/{course}/families/{family}`: words (with which are already cards) and drills without answers.
- `PUT  …/{family}/review` (owner): approve a family for everyone, or take it back to pending.
- `POST …/{family}/check`: check one drill; the answer, the translation and the why come back only now.
- `POST …/{family}/complete`: record the drill score (`CourseProgress.families`).
- `POST …/{family}/cards`: a word as a Review card through `stages.add_word_card` (stage `exposed`).

The contract lives in web/src/lib/families-api.ts; keep the two in step.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..config import Settings
from ..course import families as F
from ..course import store
from ..models import Flashcard
from ..models.base import utcnow
from ..srs import stages
from ..storage import JsonRepository
from .course_routes import CompleteRequest, CompleteResponse, _replayed
from .identity import identify, require_owner
from .routes import get_settings

router = APIRouter(prefix="/api/courses", tags=["wortfamilien"])


class FamilySummary(BaseModel):
    id: str
    root: str
    gloss: str
    english: str
    review: F.Review
    word_count: int
    exam_count: int
    drill_count: int
    done: bool
    best_score: float | None


class WordOut(BaseModel):
    id: str
    text: str
    gloss: str
    pos: str
    sep: bool | None
    exam: bool
    note: str
    example: F.Example
    in_cards: bool


class DrillOut(BaseModel):
    id: str
    sentence: str
    choices: list[str]


class FamilyOut(FamilySummary):
    course_id: str
    idea: str
    intro: str
    words: list[WordOut]
    drills: list[DrillOut]


class CheckRequest(BaseModel):
    drill: str = Field(max_length=80)
    answer: str = Field(max_length=200)


class CheckResponse(BaseModel):
    correct: bool
    answer: str
    gloss: str
    why: str


class ReviewRequest(BaseModel):
    review: F.Review


class CardRequest(BaseModel):
    word: str = Field(max_length=80)


class CardResult(BaseModel):
    id: str
    created: bool


def _book(course_id: str) -> F.FamilyBook:
    book = F.load(course_id)
    if book is None:
        raise HTTPException(404, f"no word families for {course_id}")
    return book


def _family(s: Settings, request: Request, course_id: str, family_id: str) -> F.Family:
    found = next((f for f in F.visible(_book(course_id), s.shared_data_dir, identify(request).owner)
                  if f.id == family_id), None)
    if found is None:
        raise HTTPException(404, f"word family not found: {family_id}")
    return found


def _summary(f: F.Family, prog) -> FamilySummary:
    rec = prog.families.get(f.id)
    return FamilySummary(id=f.id, root=f.root, gloss=f.gloss, english=f.english, review=f.review,
                         word_count=len(f.words), exam_count=sum(w.exam for w in f.words),
                         drill_count=len(f.drills), done=rec is not None,
                         best_score=rec.best_score if rec else None)


@router.get("/{course_id}/families", response_model=list[FamilySummary])
def list_families(course_id: str, request: Request, s: Settings = Depends(get_settings)) -> list[FamilySummary]:
    if F.load(course_id) is None:
        return []
    prog = store.load_progress(s, course_id)
    return [_summary(f, prog) for f in F.visible(_book(course_id), s.shared_data_dir, identify(request).owner)]


@router.get("/{course_id}/families/{family_id}", response_model=FamilyOut)
def get_family(course_id: str, family_id: str, request: Request, s: Settings = Depends(get_settings)) -> FamilyOut:
    f = _family(s, request, course_id, family_id)
    prog = store.load_progress(s, course_id)
    lang = course_id.split("-")[0]
    cards = JsonRepository(s.data_dir, "flashcards", Flashcard)
    return FamilyOut(
        **_summary(f, prog).model_dump(), course_id=course_id, idea=f.idea, intro=f.intro,
        words=[WordOut(id=w.id, text=w.text, gloss=w.gloss, pos=w.pos, sep=w.sep, exam=w.exam, note=w.note,
                       example=w.example, in_cards=cards.get(stages.word_card_id(lang, w.text)) is not None)
               for w in f.words],
        drills=[DrillOut(id=d.id, sentence=d.sentence, choices=d.shuffled()) for d in f.drills])


@router.put("/{course_id}/families/{family_id}/review", status_code=204, dependencies=[Depends(require_owner)])
def set_review(course_id: str, family_id: str, req: ReviewRequest, request: Request,
               s: Settings = Depends(get_settings)) -> Response:
    _family(s, request, course_id, family_id)
    F.set_approval(s.shared_data_dir, family_id, req.review)
    return Response(status_code=204)


@router.post("/{course_id}/families/{family_id}/check", response_model=CheckResponse)
def check(course_id: str, family_id: str, req: CheckRequest, request: Request,
          s: Settings = Depends(get_settings)) -> CheckResponse:
    f = _family(s, request, course_id, family_id)
    d = next((d for d in f.drills if d.id == req.drill), None)
    if d is None:
        raise HTTPException(404, "no such drill")
    return CheckResponse(correct=F.check(d, req.answer), answer=d.answer, gloss=d.gloss, why=d.why)


@router.post("/{course_id}/families/{family_id}/complete", response_model=CompleteResponse)
def complete(course_id: str, family_id: str, req: CompleteRequest, request: Request,
             s: Settings = Depends(get_settings)) -> CompleteResponse:
    f = _family(s, request, course_id, family_id)
    prog = store.load_progress(s, course_id)
    if _replayed(prog, req.event_id):
        rec = prog.families.get(f.id)
        return CompleteResponse(score=rec.best_score if rec else 0.0, passed=True, cards_added=0, unlocked=None)
    score = sum(r.correct for r in req.results) / len(req.results) if req.results else 1.0
    store.record(prog.families, f.id, score)
    prog.updated_at = utcnow()
    store.save_progress(s, prog)
    store.log_activity(s, req.seconds, today=store.event_day(req.at))
    return CompleteResponse(score=score, passed=True, cards_added=0, unlocked=None)


@router.post("/{course_id}/families/{family_id}/cards", response_model=CardResult)
def add_card(course_id: str, family_id: str, req: CardRequest, request: Request,
             s: Settings = Depends(get_settings)) -> CardResult:
    f = _family(s, request, course_id, family_id)
    w = next((w for w in f.words if w.id == req.word), None)
    if w is None:
        raise HTTPException(404, "no such word")
    lang, support = course_id.split("-")[:2]
    cid, created = stages.add_word_card(s, lang=lang, support=support, text=w.text, meaning=w.gloss,
                                        sentence=w.example.text, stage="exposed", source="wortfamilien",
                                        kind="word")
    return CardResult(id=cid, created=created)
