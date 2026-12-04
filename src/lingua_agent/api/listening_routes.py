"""German B1 Hören: clip audio and, after submission, transcripts."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from ..config import Settings
from ..course import listening, store
from ..voice.piper import SpeechError
from .exam_routes import TranscriptLine, _activity, transcripts
from .identity import identify
from .routes import get_settings

router = APIRouter(prefix="/api/courses/{course_id}/exam/{activity_id}", tags=["exam practice"])


@router.get("/audio/{clip_id}")
async def clip_audio(course_id: str, activity_id: str, clip_id: str, request: Request,
                     s: Settings = Depends(get_settings)) -> FileResponse:
    activity, _ = _activity(s, course_id, activity_id, identify(request).owner)
    course = store.get_course(s, course_id)
    clip = next((c for sec in activity.sections for c in sec.clips if c.id == clip_id), None)
    if course is None or clip is None:
        raise HTTPException(404, "Clip not found.")
    if not listening.available(s, course.target):
        raise HTTPException(503, f"No server voice for {course.target!r}: run `lingua-agent voices download "
                                 f"{course.target}`.")
    try:
        path, _ = await run_in_threadpool(listening.render, s, course.target, clip)
    except (listening.ListeningError, SpeechError) as exc:
        raise HTTPException(503, str(exc)) from exc
    # The URL carries a content hash (?v=), so a changed clip gets a new URL.
    return FileResponse(path, media_type=listening.media_type(path),
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.get("/transcripts", response_model=dict[str, list[TranscriptLine]])
def clip_transcripts(course_id: str, activity_id: str, request: Request,
                     s: Settings = Depends(get_settings)) -> dict[str, list[TranscriptLine]]:
    owner = identify(request).owner
    activity, _ = _activity(s, course_id, activity_id, owner)
    attempts = store.load_exam_progress(s, course_id).attempts
    if not owner and not any((a.activity_id, a.version) == (activity.id, activity.version) for a in attempts):
        raise HTTPException(403, "Transcripts open after you submit this activity.")
    course = store.get_course(s, course_id)
    assert course is not None
    return transcripts(s, course, activity)
