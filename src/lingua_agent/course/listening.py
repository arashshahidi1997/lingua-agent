"""Hören audio: render an authored listening clip with Piper, one voice profile per speaker.

A clip is a list of lines, each spoken by a speaker whose `voice` names a profile below. Lines are
synthesised separately, shifted to the profile's pitch and speed, joined with short pauses and
cached in `${shared_data_dir}/listening_cache/` (Opus when ffmpeg is installed, else WAV), with
the start time of every line in a sidecar JSON for transcripts.

Male roles use the language's default Piper voice (`de_DE-thorsten-medium`, CC0) at different pitches
and speeds. Female roles use an extra, openly licensed voice (`de_DE-kerstin-low`, CC0, approved by
Arash on 2026-12-04) from `${shared_data_dir}/voices/<lang>/extra/`, installed with
`lingua-agent voices download de --listening`. Until it is installed they fall back to the default
voice at a raised pitch. The folder is separate so an extra voice never becomes the language's
default voice.
"""

from __future__ import annotations

import hashlib
import io
import json
import shutil
import subprocess
import tempfile
import wave
from dataclasses import asdict, dataclass
from pathlib import Path
from threading import Lock
from typing import TYPE_CHECKING

from ..config import Settings
from ..voice import piper

if TYPE_CHECKING:
    import numpy as np

    from .exam import Clip

RATE = 22050
PAUSE_SAME, PAUSE_TURN, LEAD = 0.35, 0.7, 0.4  # seconds


@dataclass(frozen=True)
class VoiceProfile:
    label: str
    pitch: float = 1.0  # > 1 is higher (resampling, so formants move too; keep within ±25%)
    speed: float = 1.0  # > 1 is faster
    extra: str | None = None  # model name in voices/<lang>/extra/, used instead of the default if present
    speaker_id: int | None = None  # for multi-speaker extra models
    extra_pitch: float = 1.0
    extra_speed: float = 1.0


# Extra voices per language (paths in rhasspy/piper-voices), fetched by `voices download <lang> --listening`.
EXTRA_VOICES: dict[str, list[str]] = {
    "de": ["de/de_DE/kerstin/low/de_DE-kerstin-low"],  # CC0, female, 16 kHz
    # Female, 22 kHz. Dataset licence "Unknown" on the model card (RHVoice): for Arash's own use until he decides.
    "ru": ["ru/ru_RU/irina/medium/ru_RU-irina-medium"],
}

# The female profiles fall back to the male default voice at a raised pitch without the extra voice.
VOICES: dict[str, VoiceProfile] = {
    "m1": VoiceProfile("man, default voice"),
    "m2": VoiceProfile("man, lower and slower", pitch=0.9, speed=0.93),
    "m3": VoiceProfile("man, brisk", pitch=0.96, speed=1.08),
    "f1": VoiceProfile("woman", pitch=1.22, speed=1.02, extra="de_DE-kerstin-low"),
    "f2": VoiceProfile("woman, higher and brisker", pitch=1.3, speed=1.06,
                       extra="de_DE-kerstin-low", extra_pitch=1.08, extra_speed=1.05),
    "f3": VoiceProfile("woman, slower", pitch=1.17, speed=0.95,
                       extra="de_DE-kerstin-low", extra_pitch=0.94, extra_speed=0.94),
}


class ListeningError(RuntimeError):
    pass


@dataclass(frozen=True)
class Resolved:
    model: Path
    pitch: float
    speed: float
    speaker_id: int | None


def _resolve(settings: Settings, lang: str, profile: VoiceProfile) -> Resolved:
    if profile.extra:
        extra = extra_path(settings, lang, profile.extra)
        if extra.exists() and extra.with_suffix(".onnx.json").exists():
            return Resolved(extra, profile.extra_pitch, profile.extra_speed, profile.speaker_id)
    model = piper.find_voice(settings, lang)
    if model is None:
        raise ListeningError(f"no local voice for {lang!r}")
    return Resolved(model, profile.pitch, profile.speed, None)


def extra_path(settings: Settings, lang: str, name: str) -> Path:
    return piper.voices_dir(settings) / lang / "extra" / f"{name}.onnx"


def female_voice(settings: Settings, lang: str) -> Path | None:
    """The installed female extra voice for `lang` (e.g. kerstin for German), for female story narrators."""
    for rel in EXTRA_VOICES.get(lang, []):
        path = extra_path(settings, lang, rel.rsplit("/", 1)[-1])
        if path.exists() and path.with_suffix(".onnx.json").exists():
            return path
    return None


def missing_extras(settings: Settings, lang: str) -> list[str]:
    """Extra voices the listening profiles want for `lang` that aren't installed (rhasspy paths)."""
    paths = {rel: extra_path(settings, lang, rel.rsplit("/", 1)[-1]) for rel in EXTRA_VOICES.get(lang, [])}
    return [rel for rel, path in paths.items() if not (path.exists() and path.with_suffix(".onnx.json").exists())]


def available(settings: Settings, lang: str) -> bool:
    return piper.tts_available(settings, lang)


def _plan(settings: Settings, lang: str, clip: Clip) -> list[tuple[str, str, Resolved]]:
    voices = {s.id: _resolve(settings, lang, VOICES[s.voice]) for s in clip.speakers}
    return [(line.speaker, " ".join(line.text.split()), voices[line.speaker]) for line in clip.lines]


def clip_hash(settings: Settings, lang: str, clip: Clip) -> str:
    """Changes whenever the words, the voices or the rendering changes; used in the audio URL."""
    plan = [(s, t, r.model.name, r.pitch, r.speed, r.speaker_id) for s, t, r in _plan(settings, lang, clip)]
    return hashlib.sha256(json.dumps([2, RATE, PAUSE_SAME, PAUSE_TURN, LEAD, plan]).encode()).hexdigest()[:16]


_models: dict[str, object] = {}
_render_lock = Lock()


def _synthesize(resolved: Resolved, text: str) -> tuple[np.ndarray, int]:
    """Return float samples in [-1, 1] and their rate, rendered with length scale pitch/speed."""
    import numpy as np

    length_scale = resolved.pitch / resolved.speed
    buf = io.BytesIO()
    try:
        from piper import PiperVoice, SynthesisConfig
    except ImportError:
        if not shutil.which("piper"):
            raise ListeningError("Piper is not installed") from None
        cmd = ["piper", "--model", str(resolved.model), "--output_file", "-", "--length_scale", f"{length_scale:.3f}"]
        if resolved.speaker_id is not None:
            cmd += ["--speaker", str(resolved.speaker_id)]
        proc = subprocess.run(cmd, input=text.encode(), capture_output=True, timeout=120)
        if proc.returncode != 0:
            raise ListeningError(proc.stderr.decode("utf-8", "replace")[-500:]) from None
        buf = io.BytesIO(proc.stdout)
    else:
        voice = _models.get(str(resolved.model))
        if voice is None:
            voice = _models[str(resolved.model)] = PiperVoice.load(str(resolved.model))
        assert isinstance(voice, PiperVoice)
        config = SynthesisConfig(length_scale=length_scale, speaker_id=resolved.speaker_id)
        with wave.open(buf, "wb") as wf:
            voice.synthesize_wav(text, wf, syn_config=config)
        buf.seek(0)
    with wave.open(buf, "rb") as wf:
        rate, frames = wf.getframerate(), wf.readframes(wf.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768, rate


def _retime(samples: np.ndarray, rate: int, pitch: float) -> np.ndarray:
    """Resample to RATE, played `pitch` times faster: higher pitch, shorter duration."""
    import numpy as np

    n = max(1, round(len(samples) * RATE / rate / pitch))
    if n == len(samples):
        return samples
    return np.interp(np.linspace(0, len(samples) - 1, n), np.arange(len(samples)), samples).astype(np.float32)


def _paths(settings: Settings, digest: str) -> tuple[Path, Path, Path]:
    base = settings.shared_data_dir / "listening_cache" / digest
    return base.with_suffix(".ogg"), base.with_suffix(".wav"), base.with_suffix(".json")


def cached(settings: Settings, lang: str, clip: Clip) -> tuple[Path, list[float]] | None:
    ogg, wav, meta = _paths(settings, clip_hash(settings, lang, clip))
    audio = next((p for p in (ogg, wav) if p.exists()), None)
    if audio is None or not meta.exists():
        return None
    return audio, json.loads(meta.read_text("utf-8"))["starts"]


def render(settings: Settings, lang: str, clip: Clip) -> tuple[Path, list[float]]:
    """Return the cached audio file for `clip` and the start time (s) of each line."""
    if (hit := cached(settings, lang, clip)) is not None:
        return hit
    import numpy as np  # comes with piper-tts (the `voice` extra)

    with _render_lock:
        if (hit := cached(settings, lang, clip)) is not None:
            return hit
        digest = clip_hash(settings, lang, clip)
        ogg, wav, meta = _paths(settings, digest)
        parts, starts, t, previous = [np.zeros(round(LEAD * RATE), np.float32)], [], LEAD, None
        for speaker, text, resolved in _plan(settings, lang, clip):
            if previous is not None:
                pause = PAUSE_SAME if speaker == previous else PAUSE_TURN
                parts.append(np.zeros(round(pause * RATE), np.float32))
                t += pause
            samples, rate = _synthesize(resolved, text)
            audio = _retime(samples, rate, resolved.pitch)
            starts.append(round(t, 2))
            parts.append(audio)
            t += len(audio) / RATE
            previous = speaker
        parts.append(np.zeros(round(LEAD * RATE), np.float32))
        pcm = (np.clip(np.concatenate(parts), -1, 1) * 32767).astype(np.int16)
        wav.parent.mkdir(parents=True, exist_ok=True)
        out = _encode(pcm, wav, ogg)
        meta.write_text(json.dumps({"starts": starts, "duration": round(t + LEAD, 2), "clip": clip.id,
                                    "voices": {s.id: asdict(VOICES[s.voice]) for s in clip.speakers}}), "utf-8")
        return out, starts


def _encode(pcm: np.ndarray, wav: Path, ogg: Path) -> Path:
    with tempfile.NamedTemporaryFile(suffix=".wav", dir=wav.parent, delete=False) as f:
        tmp = Path(f.name)
    with wave.open(str(tmp), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        wf.writeframes(pcm.tobytes())
    if shutil.which("ffmpeg"):
        part = ogg.with_suffix(".part.ogg")
        proc = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(tmp), "-c:a", "libopus",
                               "-b:a", "40k", "-application", "voip", str(part)], capture_output=True, timeout=300)
        if proc.returncode == 0:
            part.replace(ogg)
            tmp.unlink()
            return ogg
        part.unlink(missing_ok=True)
    tmp.replace(wav)
    return wav


def media_type(path: Path) -> str:
    return "audio/ogg" if path.suffix == ".ogg" else "audio/wav"
