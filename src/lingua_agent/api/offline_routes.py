"""What the tablet needs to study with no connection (OFF, docs/adr/0001-offline-first.md).

- `GET /api/offline/keys/{course_id}`: the answers to the course's Grammar Lab tasks, phrase exercises,
  Wortfamilien drills and exam questions, for this learner's visible content. Online the server checks every
  answer; offline the app checks against these with the same rules (web/src/lib/offline-check.ts), and the
  server re-marks the queued results when they sync. The app keeps them in IndexedDB, never in the page.
- `POST /api/offline/dictionary`: dictionary entries for the words of a downloaded course (the app collects
  them from the texts it downloaded), so tap-for-meaning works offline without the 57 MB index.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..config import Settings
from ..course import exam, families, grammar, phrases, store
from ..dictionary import lookup as L
from .exam_routes import Key, _summaries
from .identity import identify
from .routes import get_settings

router = APIRouter(prefix="/api/offline", tags=["offline"])

MAX_WORDS = 20000


class GrammarKey(BaseModel):
    kind: str
    answer: str
    answer_tr: str | None = None
    accept: list[str] = Field(default_factory=list)
    mode: str = "any"


class PhraseKey(BaseModel):
    kind: str
    answer: str
    accept: list[str] = Field(default_factory=list)
    choices: list[str] = Field(default_factory=list)
    why: str = ""


class DrillKey(BaseModel):
    answer: str
    gloss: str
    why: str = ""


class ExamKeys(BaseModel):
    version: int
    keys: dict[str, Key | None] = Field(default_factory=dict)


class OfflineKeys(BaseModel):
    course_id: str
    lang: str
    grammar: dict[str, list[GrammarKey]] = Field(default_factory=dict)
    phrases: dict[str, dict[str, PhraseKey]] = Field(default_factory=dict)
    families: dict[str, dict[str, DrillKey]] = Field(default_factory=dict)
    exam: dict[str, ExamKeys] = Field(default_factory=dict)


def _exam_key(q) -> dict:
    return {"answer": q.answer, "evidence": q.evidence, "explanation": q.explanation, "grammar": exam.grammar_of(q)}


@router.get("/keys/{course_id}", response_model=OfflineKeys)
def keys(course_id: str, request: Request, s: Settings = Depends(get_settings)) -> OfflineKeys:
    course = store.get_course(s, course_id)
    if course is None:
        raise HTTPException(404, f"course not found: {course_id}")
    owner = identify(request).owner
    out = OfflineKeys(course_id=course_id, lang=course_id.split("-")[0])

    gd = grammar.load(course_id)
    if gd is not None:
        reviewed = grammar.approvals(s.shared_data_dir)
        for t in gd.topics:
            if owner or reviewed.get(t.id, t.status) == "reviewed":
                out.grammar[t.id] = [GrammarKey(kind=k.kind, answer=k.answer, answer_tr=k.answer_tr,
                                                accept=k.accept, mode=k.mode) for k in t.tasks]

    book = phrases.load(course_id)
    if book is not None:
        for ps in phrases.visible(book, s.shared_data_dir, owner):
            out.phrases[ps.id] = {e.id: PhraseKey(kind=e.kind, answer=e.answer, accept=e.accept,
                                                  choices=e.choices, why=e.why) for e in ps.exercises}

    fam = families.load(course_id)
    if fam is not None:
        for f in families.visible(fam, s.shared_data_dir, owner):
            out.families[f.id] = {d.id: DrillKey(answer=d.answer, gloss=d.gloss, why=d.why) for d in f.drills}

    visible = {a.id for a in _summaries(s, course, owner)}
    for activity in course.exam:
        if activity.id in visible:
            out.exam[activity.id] = ExamKeys(
                version=activity.version,
                keys={q.id: Key(**_exam_key(q)) for sec in activity.sections for q in sec.questions})
    return out


class DictionaryRequest(BaseModel):
    lang: str = Field(pattern=r"^[a-z]{2,3}$")
    words: list[str] = Field(default_factory=list, max_length=MAX_WORDS)


class DictionaryPack(BaseModel):
    lang: str
    attribution: str = ""
    entries: dict[str, L.LookupResult] = Field(default_factory=dict)   # the word as sent → its lookup
    missing: int = 0                                                   # words with no entry


@router.post("/dictionary", response_model=DictionaryPack)
def dictionary(req: DictionaryRequest, s: Settings = Depends(get_settings)) -> DictionaryPack:
    pack = DictionaryPack(lang=req.lang)
    seen: set[str] = set()
    for raw in req.words:
        word = raw.strip()[:60]
        if not word or word in seen:
            continue
        seen.add(word)
        result = L.lookup(s, req.lang, word)
        if result is None:
            raise HTTPException(404, "No dictionary is installed for this language.")
        pack.attribution = result.attribution
        if result.entries:
            pack.entries[word] = result
        else:
            pack.missing += 1
    return pack
