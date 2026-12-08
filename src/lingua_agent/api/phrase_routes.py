"""Redemittel in the Lab: phrase sets by function, context exercises, phrases as Review cards.

- `GET  /api/courses/{course}/phrases`: the sets this learner may open (pending ones for the owner only).
- `GET  /api/courses/{course}/phrases/{set}`: phrases, exercises without their answers, the Schreiben and
  Sprechen tasks that use the set, and which phrases are already cards.
- `PUT  …/{set}/review` (owner): approve a set for everyone, or take it back to pending.
- `POST …/{set}/check`: check one exercise; the answer and the why come back only now.
- `POST …/{set}/complete`: record the score (`CourseProgress.phrases`).
- `POST …/{set}/cards`: a phrase as a Review card (German front, its example under it, English behind).
- `GET  /api/courses/{course}/phrase-links`: task / scenario id → the sets that list it, for "Useful phrases".

The contract lives in web/src/lib/phrases-api.ts; keep the two in step.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..config import Settings
from ..course import phrases as P
from ..course import store
from ..ids import short_hash
from ..models import Flashcard
from ..models.base import utcnow
from ..models.srs import CardDirection, CardType
from ..storage import JsonRepository
from .course_routes import CompleteRequest, CompleteResponse, _replayed
from .exam_routes import visible_tasks
from .identity import identify, require_owner
from .routes import get_settings

router = APIRouter(prefix="/api/courses", tags=["phrases"])


class Link(BaseModel):
    kind: Literal["writing", "talk"]
    id: str
    title: str


class SetLink(BaseModel):
    id: str
    title: str
    exam: bool


class SetSummary(BaseModel):
    id: str
    title: str
    title_target: str
    exam: bool
    review: P.Review
    phrase_count: int
    exercise_count: int
    done: bool
    best_score: float | None


class PhraseOut(BaseModel):
    id: str
    text: str
    gloss: str
    level: P.Register         # neutral / formal / informal
    note: str
    example: P.Sentence
    say: str
    in_cards: bool


class ExerciseOut(BaseModel):
    id: str
    kind: Literal["gap", "register", "order"]
    situation: str
    lines: list[P.Line]
    prompt: str
    choices: list[str]
    parts: list[str]          # order: scrambled
    typed: bool


class SetOut(SetSummary):
    course_id: str
    intro: str
    used_in: list[Link]
    phrases: list[PhraseOut]
    exercises: list[ExerciseOut]


class CheckRequest(BaseModel):
    exercise: str = Field(max_length=80)
    answer: str = Field(max_length=400)


class CheckResponse(BaseModel):
    correct: bool
    answer: str
    note: str | None = None
    why: str = ""


class ReviewRequest(BaseModel):
    review: P.Review


class CardRequest(BaseModel):
    phrase: str = Field(max_length=80)


class CardResult(BaseModel):
    id: str
    created: bool


def phrase_card_id(course_id: str, phrase_id: str) -> str:
    return f"card_phrase_{short_hash(course_id, phrase_id, length=14)}"


def _book(course_id: str) -> P.PhraseBook:
    book = P.load(course_id)
    if book is None:
        raise HTTPException(404, f"no phrases for {course_id}")
    return book


def _set(s: Settings, request: Request, course_id: str, set_id: str) -> P.PhraseSet:
    found = next((ps for ps in P.visible(_book(course_id), s.shared_data_dir, identify(request).owner)
                  if ps.id == set_id), None)
    if found is None:
        raise HTTPException(404, f"phrase set not found: {set_id}")
    return found


def _summary(ps: P.PhraseSet, prog) -> SetSummary:
    rec = prog.phrases.get(ps.id)
    return SetSummary(id=ps.id, title=ps.title, title_target=ps.title_target, exam=ps.exam, review=ps.review,
                      phrase_count=len(ps.phrases), exercise_count=len(ps.exercises), done=rec is not None,
                      best_score=rec.best_score if rec else None)


def _titles(s: Settings, course_id: str, owner: bool) -> dict[tuple[str, str], str]:
    """(kind, id) → title of the Schreiben tasks and Talk scenarios this learner can open."""
    out: dict[tuple[str, str], str] = {("writing", t.id): t.title for t, _ in visible_tasks(s, course_id, owner)}
    course = store.get_course(s, course_id)
    for sc in course.scenarios if course else []:
        out[("talk", sc.id)] = sc.title
    return out


@router.get("/{course_id}/phrases", response_model=list[SetSummary])
def list_sets(course_id: str, request: Request, s: Settings = Depends(get_settings)) -> list[SetSummary]:
    prog = store.load_progress(s, course_id)
    return [_summary(ps, prog) for ps in P.visible(_book(course_id), s.shared_data_dir, identify(request).owner)]


@router.get("/{course_id}/phrases/{set_id}", response_model=SetOut)
def get_set(course_id: str, set_id: str, request: Request, s: Settings = Depends(get_settings)) -> SetOut:
    ps = _set(s, request, course_id, set_id)
    prog = store.load_progress(s, course_id)
    titles = _titles(s, course_id, identify(request).owner)
    links = [Link(kind=kind, id=i, title=titles[(kind, i)])
             for kind in ("writing", "talk") for i in getattr(ps.used_in, kind) if (kind, i) in titles]
    cards = JsonRepository(s.data_dir, "flashcards", Flashcard)
    return SetOut(
        **_summary(ps, prog).model_dump(), course_id=course_id, intro=ps.intro, used_in=links,
        phrases=[PhraseOut(id=p.id, text=p.text, gloss=p.gloss, level=p.level, note=p.note, example=p.example,
                           say=p.say, in_cards=cards.get(phrase_card_id(course_id, p.id)) is not None)
                 for p in ps.phrases],
        exercises=[ExerciseOut(id=e.id, kind=e.kind, situation=e.situation, lines=e.lines, prompt=e.prompt,
                               choices=e.choices, parts=e.shuffled() if e.kind == "order" else [], typed=e.typed)
                   for e in ps.exercises])


@router.put("/{course_id}/phrases/{set_id}/review", status_code=204, dependencies=[Depends(require_owner)])
def set_review(course_id: str, set_id: str, req: ReviewRequest, request: Request,
               s: Settings = Depends(get_settings)) -> Response:
    _set(s, request, course_id, set_id)
    P.set_approval(s.shared_data_dir, set_id, req.review)
    return Response(status_code=204)


@router.post("/{course_id}/phrases/{set_id}/check", response_model=CheckResponse)
def check(course_id: str, set_id: str, req: CheckRequest, request: Request,
          s: Settings = Depends(get_settings)) -> CheckResponse:
    ps = _set(s, request, course_id, set_id)
    ex = next((e for e in ps.exercises if e.id == req.exercise), None)
    if ex is None:
        raise HTTPException(404, "no such exercise")
    correct, note = P.check(ex, req.answer, course_id.split("-")[0])
    return CheckResponse(correct=correct, answer=ex.answer, note=note, why=ex.why)


@router.post("/{course_id}/phrases/{set_id}/complete", response_model=CompleteResponse)
def complete(course_id: str, set_id: str, req: CompleteRequest, request: Request,
             s: Settings = Depends(get_settings)) -> CompleteResponse:
    ps = _set(s, request, course_id, set_id)
    prog = store.load_progress(s, course_id)
    if _replayed(prog, req.event_id):
        rec = prog.phrases.get(ps.id)
        return CompleteResponse(score=rec.best_score if rec else 0.0, passed=True, cards_added=0, unlocked=None)
    score = sum(r.correct for r in req.results) / len(req.results) if req.results else 1.0
    store.record(prog.phrases, ps.id, score, len(req.results) or None)
    prog.updated_at = utcnow()
    store.save_progress(s, prog)
    store.log_activity(s, req.seconds, today=store.event_day(req.at))
    return CompleteResponse(score=score, passed=True, cards_added=0, unlocked=None)


@router.post("/{course_id}/phrases/{set_id}/cards", response_model=CardResult)
def add_card(course_id: str, set_id: str, req: CardRequest, request: Request,
             s: Settings = Depends(get_settings)) -> CardResult:
    ps = _set(s, request, course_id, set_id)
    phrase = next((p for p in ps.phrases if p.id == req.phrase), None)
    if phrase is None:
        raise HTTPException(404, "no such phrase")
    repo = JsonRepository(s.data_dir, "flashcards", Flashcard)
    cid = phrase_card_id(course_id, phrase.id)
    if repo.get(cid) is not None:
        return CardResult(id=cid, created=False)
    lang, support = course_id.split("-")[:2]
    repo.save(Flashcard(
        id=cid, front=phrase.text, back=phrase.gloss, target_text=phrase.say,
        source_language=support, target_language=lang,
        direction=CardDirection.RECOGNITION, card_type=CardType.SENTENCE,
        examples=[phrase.example.text], tags=["phrase", f"phrase:{ps.id}"]))
    return CardResult(id=cid, created=True)


@router.get("/{course_id}/phrase-links", response_model=dict[str, dict[str, list[SetLink]]])
def links(course_id: str, request: Request,
          s: Settings = Depends(get_settings)) -> dict[str, dict[str, list[SetLink]]]:
    """For a Schreiben task or Talk scenario: the phrase sets that train it (as links back into the Lab)."""
    book = P.load(course_id)
    if book is None:
        return {"writing": {}, "talk": {}}
    sets = {ps.id: ps for ps in P.visible(book, s.shared_data_dir, identify(request).owner)}
    out: dict[str, dict[str, list[SetLink]]] = {"writing": {}, "talk": {}}
    for kind, targets in P.links_of(book).items():
        for target, set_ids in targets.items():
            out[kind][target] = [SetLink(id=i, title=sets[i].title_target, exam=sets[i].exam)
                              for i in set_ids if i in sets]
    return out
