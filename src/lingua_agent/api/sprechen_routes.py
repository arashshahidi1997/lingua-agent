"""Sprechen rehearsals (SPRECH): the three Goethe B1 speaking parts in a row, timed.

- `GET  /api/sprechen?course=…`: the rehearsal sets this learner may open, finished runs per set, the timings,
  and whether the AI partner is available here (the owner, with Talk's model).
- `GET  /api/sprechen/rehearsals/{id}?course=…`: one set, with the Redemittel for each Teil.
- `PUT  /api/sprechen/rehearsals/{id}/review?course=…` (owner): approve a set for everyone, or take it back.
- `POST /api/sprechen/sessions`: start a run (`mode`: `ai` with the partner, `self` with the timer only).
- `GET  /api/sprechen/sessions/{id}`: a run, to resume it.
- `POST /api/sprechen/sessions/{id}/parts/{teil}/say`: a learner turn. Teil 1 and 3 (AI runs) get the partner's
  reply; Teil 2 is the learner's presentation, stored per slide, with no reply.
- `POST /api/sprechen/sessions/{id}/transcribe` (owner): a spoken turn → local Whisper, as in Talk.
- `GET  /api/sprechen/sessions/{id}/audio/{name}`: the learner's recording.
- `POST /api/sprechen/sessions/{id}/finish`: the time per Teil; AI runs get an assessment per Teil and the
  Redemittel that would have helped.

The contract lives in web/src/lib/sprechen-api.ts; keep the two in step.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from ..ai.base import GenerationError
from ..config import Settings
from ..course import phrases as P
from ..course import sprechen as S
from ..course import store
from ..course.talk import TalkMessage, TalkSession, take_turn
from ..course.talk_provider import talk_allowed, talk_provider
from ..ids import make_id, short_hash
from ..models.base import utcnow
from ..storage import JsonRepository
from ..voice import piper
from .course_routes import TALK_AUDIO_MAX, _TALK_AUDIO_EXT, _safe_audio_name
from .identity import identify, require_owner
from .routes import get_settings

router = APIRouter(prefix="/api/sprechen", tags=["sprechen"])
MIN_TIMER_RUN = 240   # seconds of speaking before a timer-only run counts as done (about half of the 8 minutes)


class RehearsalSummary(BaseModel):
    id: str
    title: str
    review: S.Review
    plan: str                         # Teil 1, German
    topic: str                        # Teil 2, German
    topic_gloss: str
    runs: int = 0                     # finished runs
    last_score: float | None = None   # the latest assessed run, 0–1


class Timings(BaseModel):
    prep_minutes: int = S.PREP_MINUTES
    part_seconds: dict[str, int] = Field(default_factory=lambda: {str(k): v for k, v in S.PART_SECONDS.items()})


class ListOut(BaseModel):
    course_id: str
    ai: bool                          # the AI partner is available to this learner
    timings: Timings = Field(default_factory=Timings)
    rehearsals: list[RehearsalSummary]


class PhraseRef(BaseModel):
    id: str
    text: str
    gloss: str
    say: str


class PhraseSetRef(BaseModel):
    id: str
    title: str
    title_target: str
    phrases: list[PhraseRef]


class RehearsalOut(BaseModel):
    course_id: str
    ai: bool
    timings: Timings = Field(default_factory=Timings)
    rehearsal: S.Rehearsal
    phrases: dict[str, list[PhraseSetRef]]   # "1" / "2" / "3" → the Redemittel sets for that Teil


class OpenRequest(BaseModel):
    course_id: str
    rehearsal_id: str
    mode: Literal["ai", "self"] = "ai"


class PartOut(BaseModel):
    messages: list[TalkMessage]
    slides: list[int]
    seconds: int


class SessionOut(BaseModel):
    id: str
    course_id: str
    rehearsal_id: str
    mode: Literal["ai", "self"]
    parts: dict[str, PartOut]
    finished: bool
    review: S.RehearsalReviewOut | None = None


class SayRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)
    audio: str | None = Field(None, max_length=80)
    slide: int = Field(0, ge=0, le=4)   # Teil 2: the slide this part of the presentation is about


class SayOut(BaseModel):
    reply: TalkMessage | None = None


class TranscribeOut(BaseModel):
    text: str
    audio: str
    stt_ms: int


class FinishRequest(BaseModel):
    seconds: dict[str, int] = Field(default_factory=dict)   # "1" / "2" / "3" → seconds used
    prep_seconds: int = Field(0, ge=0, le=3600)


# ---- helpers -------------------------------------------------------------------------------

def _repo(s: Settings) -> JsonRepository:
    return JsonRepository(s.data_dir, "sprechen", S.RehearsalSession)


def _ai_available(request: Request, s: Settings) -> bool:
    return identify(request).owner and talk_allowed(s, True)


def _ai(request: Request, s: Settings):
    provider = talk_provider(s, True) if identify(request).owner else None
    if provider is None:
        raise HTTPException(403, "The AI partner is the owner's, and needs Talk's model on the server.")
    return provider


def _book(course_id: str) -> S.RehearsalBook:
    book = S.load(course_id)
    if not book:
        raise HTTPException(404, f"no Sprechen rehearsals for {course_id}")
    return book


def _rehearsal(request: Request, s: Settings, course_id: str, rehearsal_id: str) -> S.Rehearsal:
    for r in S.visible(_book(course_id), s.shared_data_dir, identify(request).owner):
        if r.id == rehearsal_id:
            return r
    raise HTTPException(404, f"rehearsal not found: {rehearsal_id}")


def _session(s: Settings, session_id: str) -> S.RehearsalSession:
    sess = _repo(s).get(session_id)
    if not sess:
        raise HTTPException(404, f"rehearsal run not found: {session_id}")
    return sess


def _out(sess: S.RehearsalSession) -> SessionOut:
    review = S.RehearsalReviewOut.model_validate(sess.review) if sess.review else None
    return SessionOut(id=sess.id, course_id=sess.course_id, rehearsal_id=sess.rehearsal_id, mode=sess.mode,
                      parts={k: PartOut(messages=p.messages, slides=p.slides, seconds=p.seconds)
                             for k, p in sess.parts.items()},
                      finished=sess.finished, review=review)


def _audio_dir(s: Settings, session_id: str):
    return s.data_dir / "sprechen_audio" / session_id.replace("/", "_")[:120]


def finished_runs(s: Settings, course_id: str) -> dict[str, tuple[int, float | None]]:
    """Rehearsal id → (finished runs, the latest assessed run's score)."""
    out: dict[str, tuple[int, float | None]] = {}
    for sess in sorted(_repo(s).list(), key=lambda x: x.finished_at or x.updated_at):
        score = (sess.review or {}).get("score")
        spoke = sum(p.seconds for p in sess.parts.values())
        # An assessed run counts; a timer-only run once the learner spoke for a while (not a click-through).
        if sess.course_id == course_id and sess.finished and (score is not None or spoke >= MIN_TIMER_RUN):
            n, last = out.get(sess.rehearsal_id, (0, None))
            out[sess.rehearsal_id] = (n + 1, score if score is not None else last)
    return out


# ---- sets ----------------------------------------------------------------------------------

@router.get("", response_model=ListOut)
def list_rehearsals(course: str, request: Request, s: Settings = Depends(get_settings)) -> ListOut:
    book = S.load(course)
    runs = finished_runs(s, course)
    sets = S.visible(book, s.shared_data_dir, identify(request).owner) if book else []
    return ListOut(course_id=course, ai=_ai_available(request, s), rehearsals=[
        RehearsalSummary(id=r.id, title=r.title, review=r.review, plan=r.teil1.title_target, topic=r.teil2.topic,
                         topic_gloss=r.teil2.gloss, runs=runs.get(r.id, (0, None))[0],
                         last_score=runs.get(r.id, (0, None))[1])
        for r in sets])


@router.get("/rehearsals/{rehearsal_id}", response_model=RehearsalOut)
def get_rehearsal(rehearsal_id: str, course: str, request: Request,
                  s: Settings = Depends(get_settings)) -> RehearsalOut:
    r = _rehearsal(request, s, course, rehearsal_id)
    book = P.load(course)
    sets = {ps.id: ps for ps in P.visible(book, s.shared_data_dir, identify(request).owner)} if book else {}
    phrases = {
        str(teil): [PhraseSetRef(id=ps.id, title=ps.title, title_target=ps.title_target,
                                 phrases=[PhraseRef(id=p.id, text=p.text, gloss=p.gloss, say=p.say)
                                          for p in ps.phrases])
                    for sid in ids if (ps := sets.get(sid))]
        for teil, ids in S.TEIL_SETS.items()
    }
    return RehearsalOut(course_id=course, ai=_ai_available(request, s), rehearsal=r, phrases=phrases)


class ReviewRequest(BaseModel):
    review: S.Review


@router.put("/rehearsals/{rehearsal_id}/review", dependencies=[Depends(require_owner)])
def review_rehearsal(rehearsal_id: str, course: str, req: ReviewRequest,
                     s: Settings = Depends(get_settings)) -> dict:
    if rehearsal_id not in {r.id for r in _book(course).rehearsals}:
        raise HTTPException(404, f"rehearsal not found: {rehearsal_id}")
    S.set_approval(s.shared_data_dir, rehearsal_id, req.review)
    return {"id": rehearsal_id, "review": req.review}


# ---- runs ----------------------------------------------------------------------------------

@router.post("/sessions", response_model=SessionOut)
def open_session(req: OpenRequest, request: Request, s: Settings = Depends(get_settings)) -> SessionOut:
    course = store.get_course(s, req.course_id)
    if not course:
        raise HTTPException(404, f"course not found: {req.course_id}")
    r = _rehearsal(request, s, req.course_id, req.rehearsal_id)
    if req.mode == "ai" and not _ai_available(request, s):
        raise HTTPException(403, "The AI partner isn't available here. Practise with the timer instead.")
    sess = S.RehearsalSession(id=make_id("sprechen", req.rehearsal_id, req.mode, utcnow().isoformat()),
                              course_id=course.id, rehearsal_id=r.id, target=course.target,
                              support=course.support, mode=req.mode)
    t1 = S.teil1_scenario(r)
    sess.parts["1"].messages.append(TalkMessage(role="assistant", content=t1.opener.text,
                                                turn=None))
    sess.parts["3"].messages.append(TalkMessage(role="assistant", content=r.teil3.partner_talk, turn=None))
    _repo(s).save(sess)
    return _out(sess)


@router.get("/sessions/{session_id}", response_model=SessionOut)
def get_session(session_id: str, s: Settings = Depends(get_settings)) -> SessionOut:
    return _out(_session(s, session_id))


@router.post("/sessions/{session_id}/parts/{teil}/say", response_model=SayOut)
def say(session_id: str, teil: int, req: SayRequest, request: Request,
        s: Settings = Depends(get_settings)) -> SayOut:
    sess = _session(s, session_id)
    if sess.finished:
        raise HTTPException(409, "This rehearsal has finished. Start a new one.")
    if teil not in (1, 2, 3):
        raise HTTPException(404, "Teil 1, 2 or 3")
    if req.audio and not (_audio_dir(s, sess.id) / _safe_audio_name(req.audio)).exists():
        raise HTTPException(400, "unknown recording")
    part = sess.parts[str(teil)]
    text = req.content.strip()
    if teil == 2 or sess.mode == "self":
        part.messages.append(TalkMessage(role="user", content=text, audio=req.audio))
        if teil == 2:
            part.slides.append(req.slide)
        sess.updated_at = utcnow()
        _repo(s).save(sess)
        return SayOut(reply=None)
    provider = _ai(request, s)
    course = store.get_course(s, sess.course_id)
    r = _rehearsal(request, s, sess.course_id, sess.rehearsal_id)
    scenario = (S.teil1_scenario(r) if teil == 1
                else S.teil3_scenario(r, S.presentation_text(r, sess.parts["2"])))
    talk = TalkSession(id=sess.id, course_id=sess.course_id, target=sess.target, support=sess.support,
                       messages=list(part.messages), memo=part.memo)
    try:
        reply = take_turn(provider, talk, scenario, course, text, last=s.talk_context_turns, audio=req.audio)
    except GenerationError as exc:
        raise HTTPException(502, f"No reply from the model: {exc}") from exc
    part.messages, part.memo = talk.messages, talk.memo
    sess.provider = talk.provider
    sess.updated_at = utcnow()
    _repo(s).save(sess)
    return SayOut(reply=reply)


@router.post("/sessions/{session_id}/transcribe", response_model=TranscribeOut,
             dependencies=[Depends(require_owner)])
async def transcribe(session_id: str, audio: UploadFile = File(...),
                     s: Settings = Depends(get_settings)) -> TranscribeOut:
    from starlette.concurrency import run_in_threadpool
    from ..voice import whisper_local

    sess = _session(s, session_id)
    if sess.finished:
        raise HTTPException(409, "This rehearsal has finished.")
    if not piper.stt_available():
        raise HTTPException(501, "Voice turns need faster-whisper: pip install faster-whisper")
    data = await audio.read(TALK_AUDIO_MAX + 1)
    if len(data) > TALK_AUDIO_MAX:
        raise HTTPException(413, "That recording is too long for one turn.")
    if len(data) < 200:
        raise HTTPException(400, "The recording is empty.")
    ext = _TALK_AUDIO_EXT.get((audio.content_type or "").split(";")[0].strip().lower(), "webm")
    name = f"{utcnow().strftime('%Y%m%dT%H%M%S')}-{short_hash(data.hex()[:4096])[:6]}.{ext}"
    folder = _audio_dir(s, sess.id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(data)
    try:
        text, ms = await run_in_threadpool(whisper_local.transcribe, path, language=sess.target,
                                           model_size=s.stt_model)
    except piper.SpeechError as exc:
        raise HTTPException(400, str(exc)) from exc
    return TranscribeOut(text=text, audio=name, stt_ms=ms)


@router.get("/sessions/{session_id}/audio/{name}")
def audio(session_id: str, name: str, s: Settings = Depends(get_settings)) -> FileResponse:
    path = _audio_dir(s, _session(s, session_id).id) / _safe_audio_name(name)
    if not path.exists():
        raise HTTPException(404, "recording not found")
    media = "audio/webm" if path.suffix == ".webm" else "audio/ogg" if path.suffix == ".ogg" else "audio/mp4"
    return FileResponse(path, media_type=media, headers={"Cache-Control": "private, max-age=86400"})


@router.post("/sessions/{session_id}/finish", response_model=S.RehearsalReviewOut)
def finish(session_id: str, req: FinishRequest, request: Request,
           s: Settings = Depends(get_settings)) -> S.RehearsalReviewOut:
    sess = _session(s, session_id)
    if sess.finished and sess.review:
        return S.RehearsalReviewOut.model_validate(sess.review)
    r = _rehearsal(request, s, sess.course_id, sess.rehearsal_id)
    for k, part in sess.parts.items():
        part.seconds = max(0, min(int(req.seconds.get(k, part.seconds)), 30 * 60))
    sess.prep_seconds = req.prep_seconds
    pool = S.phrase_pool(sess.course_id, [1, 2, 3])
    draft = None
    if sess.mode == "ai" and any(S.learner_turns(p) for p in sess.parts.values()):
        provider = _ai(request, s)
        try:
            draft = provider.generate_structured(
                S.rehearsal_prompt(r, sess, pool), S.RehearsalAssessmentDraft,
                context={"target_language": sess.target, "source_language": sess.support})
        except GenerationError as exc:
            raise HTTPException(502, f"No assessment from the model: {exc}") from exc
    out = S.review_out(sess, draft, pool)
    sess.review = out.model_dump(mode="json")
    sess.finished = True
    sess.finished_at = utcnow()
    sess.updated_at = sess.finished_at
    _repo(s).save(sess)
    store.log_activity(s, sum(p.seconds for p in sess.parts.values()) + sess.prep_seconds)
    return out
