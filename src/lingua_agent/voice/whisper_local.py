"""Short-utterance transcription for spoken Talk turns, with faster-whisper on the CPU.

The model is loaded once per process and kept (small int8 ≈ 0.5 GB), so each turn costs only the decode.
One transcription at a time: parallel decodes on the laptop's CPU would only slow each other down.
"""

from __future__ import annotations

import threading
import time
from pathlib import Path

from .piper import SpeechError

_models: dict[str, object] = {}
_lock = threading.Lock()


def _model(size: str):
    if size not in _models:
        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise SpeechError("faster-whisper is not installed (pip install faster-whisper)") from exc
        _models[size] = WhisperModel(size, device="cpu", compute_type="int8")
    return _models[size]


def transcribe(path: Path, *, language: str | None, model_size: str = "small") -> tuple[str, int]:
    """(text, milliseconds). Raises SpeechError when the audio can't be read or faster-whisper is missing."""
    with _lock:
        started = time.monotonic()
        model = _model(model_size)
        try:
            segments, _info = model.transcribe(str(path), language=language, vad_filter=True, beam_size=5,
                                               condition_on_previous_text=False)
            text = " ".join(s.text.strip() for s in segments).strip()
        except Exception as exc:  # undecodable or corrupt audio
            raise SpeechError(f"couldn't read this recording ({type(exc).__name__})") from exc
        return text, int((time.monotonic() - started) * 1000)
