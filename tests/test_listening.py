"""German B1 Hören: authored clips, play limits, transcripts after submission, audio rendering."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api import exam_routes
from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import exam, listening, store

EXAM = "/api/courses/de-en-b1/exam"
GUEST = {"Tailscale-User-Login": "guest@example.test"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(Settings.load(cwd=tmp_path))) as test_client:
        yield test_client


def _review(client, activity_id):
    return client.get(f"{EXAM}/{activity_id}?review=true").json()


def _body(activity, plays=None, **overrides):
    answers = {key: value["answer"] for key, value in activity["keys"].items()}
    answers.update(overrides)
    return {"id": str(uuid4()), "version": activity["version"], "elapsed_seconds": 600, "answers": answers,
            "plays": plays or {}}


def test_full_pack_follows_the_goethe_listening_format(client):
    course = store.get_course(client.app.state.settings, "de-en-b1")
    assert course is not None
    full = next(a for a in course.exam if a.id == "hoeren-1")
    assert full.kind == "listening"
    assert [(s.format, s.plays, len(s.clips), len(s.questions)) for s in full.sections] == [
        ("hoeren-short", 2, 5, 10), ("hoeren-info", 1, 1, 5),
        ("hoeren-conversation", 1, 1, 7), ("hoeren-discussion", 2, 1, 8),
    ]
    for activity in (a for a in course.exam if a.id.startswith("hoeren")):
        assert activity.authored_review == "pending"
        for section in activity.sections:
            for question in section.questions:
                clip = section.clip_of(question)
                assert clip and any(question.evidence in line.text for line in clip.lines)
    teil1 = full.sections[0]
    assert all(sum(q.clip == c.id for q in teil1.questions) == 2 for c in teil1.clips)
    discussion = full.sections[3]
    assert [c.label for c in discussion.options(discussion.questions[0])] == [
        "Moderator", "Frau Hartmann", "Herr Kowalski"]


def test_player_hides_transcripts_until_submission(client):
    player = client.get(f"{EXAM}/hoeren-1").json()
    assert player["keys"] is None and player["transcripts"] is None
    assert "lines" not in str(player)
    teil1 = player["sections"][0]
    assert teil1["plays"] == 2 and len(teil1["clips"]) == 5
    assert teil1["clips"][0]["audio_url"] is None  # no Piper voice in the test data dir
    assert [c["label"] for c in teil1["questions"][0]["choices"]] == ["Richtig", "Falsch"]
    assert teil1["questions"][0]["clip"] == "t1-praxis"

    review = _review(client, "hoeren-1")
    assert review["transcripts"]["t4-forum"][0]["speaker"] == "Moderator"
    assert client.get(f"{EXAM}/hoeren-1/transcripts", headers=GUEST).status_code == 404  # pending: owner only


def test_play_limits_attempt_and_transcripts(client):
    activity = _review(client, "hoeren-1")
    too_many = _body(activity, plays={"t2-garten": 2})
    assert client.post(f"{EXAM}/hoeren-1/submit", json=too_many).status_code == 422
    unknown = _body(activity, plays={"nope": 1})
    assert client.post(f"{EXAM}/hoeren-1/submit", json=unknown).status_code == 422

    assert client.put(f"{EXAM}/hoeren-1/status", json={"version": 1, "review": "approved"}).status_code == 204
    assert client.get(f"{EXAM}/hoeren-1/transcripts", headers=GUEST).status_code == 403
    plays = {"t1-praxis": 2, "t2-garten": 1, "t4-forum": 2}
    result = client.post(f"{EXAM}/hoeren-1/submit", headers=GUEST, json=_body(activity, plays=plays))
    assert result.status_code == 200
    assert result.json()["plays"] == plays and result.json()["pacing_seconds"] is None
    transcripts = client.get(f"{EXAM}/hoeren-1/transcripts", headers=GUEST).json()
    assert set(transcripts) == {"t1-praxis", "t1-kaufhaus", "t1-verkehr", "t1-mailbox", "t1-gleis",
                                "t2-garten", "t3-bus", "t4-forum"}
    assert transcripts["t3-bus"][0] == {"speaker": "Jonas", "text": "Miriam? Hallo! Dich habe ich ja ewig nicht gesehen!",
                                        "start": None}


def test_listening_evidence_reaches_profile_and_today(client):
    overview = client.get("/api/courses/de-en-b1").json()["exam"]
    labels = {s["skill"]: s["status"] for s in overview["signals"]}
    assert labels["listening-detail"] == labels["listening-attribution"] == "unassessed"
    assert client.post(f"{EXAM}/placement/skip").status_code == 204

    probe = _review(client, "hoeren-probe")
    missed = _body(probe, plays={"probe-zug": 2}, **{"probe-3": "richtig"})
    assert client.post(f"{EXAM}/hoeren-probe/submit", json=missed).status_code == 200
    exam_overview = client.get("/api/today?target=de").json()["exam"]
    detail = next(s for s in exam_overview["signals"] if s["skill"] == "listening-detail")
    assert detail["status"] == "needs practice"
    # GB3 alternates modules: after an exam activity, Today offers Schreiben next. Without that turn,
    # the missed listening detail routes to the probe.
    assert exam_overview["recommendation"]["kind"] == "writing"
    activities = [exam_routes.ActivitySummary.model_validate(a) for a in exam_overview["activities"]]
    signals = [exam.Signal.model_validate(sig) for sig in exam_overview["signals"]]
    assert exam_routes._recommend(activities, signals, "skipped", {"hoeren-probe"}).activity_id == "hoeren-probe"

    speakers = _review(client, "hoeren-speakers")
    assert client.post(f"{EXAM}/hoeren-speakers/submit", json=_body(speakers)).status_code == 200
    signals = {s["skill"]: s["status"] for s in client.get("/api/courses/de-en-b1").json()["exam"]["signals"]}
    assert signals["listening-attribution"] == "unassessed"  # correct once; needs a second activity


def test_section_validation_rejects_bad_listening_content():
    clip = {"id": "c", "title": "T", "context": "K", "review": "pending",
            "speakers": [{"id": "a", "name": "A", "voice": "m1"}], "lines": [{"speaker": "a", "text": "Hallo Welt."}]}
    question = {"id": "q", "prompt": "P", "skills": ["listening-detail"], "answer": "richtig",
                "evidence": "Hallo", "explanation": "E", "review": "pending"}
    base = {"id": "s", "title": "S", "instructions": "I", "format": "hoeren-short", "review": "pending",
            "plays": 2, "clips": [clip], "questions": [question]}
    assert exam.Section.model_validate(base).questions[0].clip == "c"
    for bad in ({"plays": None}, {"plays": 3}, {"questions": [{**question, "evidence": "Tschüss"}]},
                {"clips": [{**clip, "lines": [{"speaker": "b", "text": "x"}]}]},
                {"clips": [{**clip, "speakers": [{"id": "a", "name": "A", "voice": "robot"}]}]}):
        with pytest.raises(ValueError):
            exam.Section.model_validate({**base, **bad})


def test_render_joins_lines_caches_and_serves_audio(client, monkeypatch):
    np = pytest.importorskip("numpy")
    settings = client.app.state.settings
    voices = settings.shared_data_dir / "voices" / "de"
    voices.mkdir(parents=True)
    for suffix in (".onnx", ".onnx.json"):
        (voices / f"de_DE-test-medium{suffix}").write_text("{}")
    calls = []

    def fake(resolved, text):
        calls.append((resolved.pitch, text))
        return np.full(16000, 0.1, np.float32), 16000  # one second

    monkeypatch.setattr(listening, "_synthesize", fake)
    monkeypatch.setattr(listening, "available", lambda s, lang: True)
    course = store.get_course(settings, "de-en-b1")
    assert course is not None
    clip = next(c for a in course.exam for s in a.sections for c in s.clips if c.id == "probe-buecherei")
    path, starts = listening.render(settings, "de", clip)
    assert len(starts) == 5 and starts[0] == listening.LEAD
    # f1 is raised by 1.22: each one-second line gets shorter; same speaker, short pauses.
    assert starts[1] == pytest.approx(listening.LEAD + 1 / 1.22 + listening.PAUSE_SAME, abs=0.01)
    assert listening.render(settings, "de", clip) == (path, starts) and len(calls) == 5  # cached

    player = client.get(f"{EXAM}/hoeren-probe").json()
    url = player["sections"][0]["clips"][0]["audio_url"]
    assert url.startswith(f"{EXAM}/hoeren-probe/audio/probe-buecherei?v=")
    audio = client.get(url)
    assert audio.status_code == 200 and audio.headers["content-type"].startswith("audio/")
    assert "immutable" in audio.headers["cache-control"]
    assert client.get(f"{EXAM}/hoeren-probe/audio/nope").status_code == 404

    review = _review(client, "hoeren-probe")
    assert review["transcripts"]["probe-buecherei"][1]["start"] == starts[1]

    extra = voices / "extra"
    extra.mkdir()
    before = listening.clip_hash(settings, "de", clip)
    for suffix in (".onnx", ".onnx.json"):
        (extra / f"de_DE-kerstin-low{suffix}").write_text("{}")
    assert listening.clip_hash(settings, "de", clip) != before  # an installed extra voice re-renders
    assert listening._plan(settings, "de", clip)[0][2].model.parent == extra


def test_female_roles_use_the_extra_voice_named_for_download(tmp_path, monkeypatch):
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    settings = Settings.load(cwd=tmp_path)
    extras = {rel.rsplit("/", 1)[-1] for rel in listening.EXTRA_VOICES["de"]}
    assert extras == {"de_DE-kerstin-low"}
    assert {p.extra for name, p in listening.VOICES.items() if name.startswith("f")} == extras
    assert all(p.extra is None for name, p in listening.VOICES.items() if name.startswith("m"))
    assert listening.missing_extras(settings, "de") == listening.EXTRA_VOICES["de"]
    extra = settings.shared_data_dir / "voices" / "de" / "extra"
    extra.mkdir(parents=True)
    for suffix in (".onnx", ".onnx.json"):
        (extra / f"de_DE-kerstin-low{suffix}").write_text("{}")
    assert listening.missing_extras(settings, "de") == []


def test_voices_download_listening_fetches_the_extra_voice(tmp_path, monkeypatch):
    from typer.testing import CliRunner

    from lingua_agent.cli import app
    from lingua_agent.voice import piper

    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    fetched = []

    def fake(settings, lang, *, voice=None):
        fetched.append((lang, voice))
        return tmp_path / "x.onnx"

    monkeypatch.setattr(piper, "download_voice", fake)
    monkeypatch.setattr(piper, "find_voice", lambda s, lang: tmp_path / "default.onnx")
    result = CliRunner().invoke(app, ["voices", "download", "de", "--listening"])
    assert result.exit_code == 0, result.output
    assert fetched == [("de/extra", "de/de_DE/kerstin/low/de_DE-kerstin-low")]  # default voice already there
    assert CliRunner().invoke(app, ["voices", "download", "fa", "--listening"]).exit_code != 0
