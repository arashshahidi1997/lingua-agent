"""Talk with ChatGPT (Codex) for the owner: gate, compact context, running memo, voice turns."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lingua_agent.ai.base import GenerationError
from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import store
from lingua_agent.course.talk import TalkTurn

ANYA = {"Tailscale-User-Login": "anya@example.com", "Tailscale-User-Name": "Anya"}


class FakeCodex:
    name = "codex"
    instances: list["FakeCodex"] = []
    fail = False
    last_prompt = ""

    def __init__(self, settings=None, *, effort=None):
        self.effort = effort
        self.prompts: list[str] = []
        self.error: Exception | None = None
        FakeCodex.instances.append(self)

    def generate_structured(self, prompt, schema, *, context=None):
        self.prompts.append(prompt)
        FakeCodex.last_prompt = prompt
        if FakeCodex.fail:
            raise GenerationError("codex timed out after 120 s")
        if schema is TalkTurn:
            n = len(FakeCodex.instances)
            return TalkTurn(text=f"Antwort {n}.", gloss=f"Reply {n}.", correction="Verb at the end.",
                            better="weil ich keine Zeit habe", memo=f"memo after turn {n}")
        return schema.model_validate({"went_well": "Gut.", "mistakes": [], "new_words": []})


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    FakeCodex.instances = []
    FakeCodex.fail = False
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.delenv("LINGUA_TALK", raising=False)
    monkeypatch.delenv("LINGUA_OWNER_LOGINS", raising=False)
    monkeypatch.setenv("LINGUA_TALK_PROVIDER", "codex")
    monkeypatch.setenv("LINGUA_TALK_CONTEXT_TURNS", "4")
    monkeypatch.setattr("lingua_agent.ai.codex_provider.available", lambda s: True)
    monkeypatch.setattr("lingua_agent.ai.codex_provider.CodexProvider", FakeCodex)
    settings = Settings.load(cwd=tmp_path)
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    (settings.data_dir / "sharing.json").write_text(json.dumps({"owner_logins": ["owner@example.com"]}), "utf-8")
    return TestClient(build_app(settings))


def _open(client: TestClient, scenario_id: str | None = "de-b1-sprechen-1", headers=None):
    return client.post("/api/talk/sessions", json={"target": "de", "support": "en", "scenario_id": scenario_id},
                       headers=headers or {})


def test_sprechen_scenarios_ship_with_the_b1_course(client: TestClient):
    course = store.get_course(Settings.load(), "de-en-b1")
    exam = [s.id for s in course.scenarios if s.exam]
    assert {"de-b1-sprechen-1", "de-b1-sprechen-2", "de-b1-sprechen-3"} <= set(exam)
    assert [i.split("-")[-1][0] for i in exam] == sorted(i.split("-")[-1][0] for i in exam)  # Teil 1, 2, 3 in order
    listed = client.get("/api/scenarios", params={"target": "de", "support": "en"}).json()
    assert all(s["unlocked"] for s in listed if s["exam"])   # not tied to a unit
    # Guests keep the copyable prompt.
    prompt = client.get("/api/scenarios/de-b1-sprechen-2/prompt", headers=ANYA).json()["prompt"]
    assert "Online einkaufen" in prompt


def test_owner_talks_with_chatgpt_guests_do_not(client: TestClient):
    assert client.get("/api/health").json()["features"] == {"talk": False, "talk_chatgpt": True}
    assert client.get("/api/health", headers=ANYA).json()["features"] == {"talk": False, "talk_chatgpt": False}
    assert _open(client, headers=ANYA).status_code == 404

    sess = _open(client).json()
    assert sess["messages"][0]["content"].startswith("Hallo!")
    reply = client.post(f"/api/talk/sessions/{sess['id']}/messages", json={"content": "Ja, gern!"}).json()
    assert reply["content"] == "Antwort 1." and reply["turn"]["better"] == "weil ich keine Zeit habe"
    assert reply["turn"]["memo"] is None and reply["latency_ms"] >= 0
    assert FakeCodex.instances[0].effort == "low"
    prompt = FakeCodex.last_prompt
    assert "Sprechen Teil 1" in prompt and "Jonas" in prompt and "B1 learner" in prompt
    assert "Running notes (0 earlier messages not shown):\n(none yet)" in prompt
    # A guest can't post into the owner's conversation either.
    assert client.post(f"/api/talk/sessions/{sess['id']}/messages", json={"content": "x"},
                       headers=ANYA).status_code == 404


def test_each_turn_sends_a_window_and_the_running_memo(client: TestClient):
    sid = _open(client).json()["id"]
    for i in range(4):
        r = client.post(f"/api/talk/sessions/{sid}/messages", json={"content": f"Satz {i}"})
        assert r.status_code == 200
    prompt = FakeCodex.last_prompt
    # 1 opener + 3 exchanges = 7 messages before the 4th turn; window 4 → 3 earlier not shown.
    assert "Running notes (3 earlier messages not shown):\nmemo after turn 3" in prompt
    assert "Satz 0" not in prompt and "Satz 1" in prompt and "Learner's new message: Satz 3" in prompt
    stored = client.get(f"/api/talk/sessions/{sid}").json()
    assert len(stored["messages"]) == 9
    # The memo stays server-side.
    raw = json.loads(next((Path("data") / "talk").glob("*.json")).read_text("utf-8"))
    assert raw["memo"] == "memo after turn 4" and raw["provider"] == "codex"


def test_free_conversation_uses_the_pairs_level_and_earlier_mistakes(client: TestClient):
    first = _open(client).json()["id"]
    client.post(f"/api/talk/sessions/{first}/messages", json={"content": "weil ich habe keine Zeit"})
    data = Path("data") / "talk" / f"{first}.json"
    raw = json.loads(data.read_text("utf-8"))
    raw["ended"] = True
    raw["summary"] = {"went_well": "", "new_words": [], "cards_added": 0,
                      "mistakes": [{"you_said": "weil ich habe", "better": "weil ich keine Zeit habe",
                                    "note": "verb last"}]}
    data.write_text(json.dumps(raw), "utf-8")
    sid = _open(client, scenario_id=None).json()["id"]
    client.post(f"/api/talk/sessions/{sid}/messages", json={"content": "Hallo"})
    prompt = FakeCodex.last_prompt
    assert "B1 learner" in prompt and "Free conversation" in prompt
    assert "weil ich keine Zeit habe (verb last)" in prompt


def test_model_failure_is_a_clear_502(client: TestClient):
    sid = _open(client).json()["id"]
    FakeCodex.fail = True
    r = client.post(f"/api/talk/sessions/{sid}/messages", json={"content": "Hallo"})
    assert r.status_code == 502 and "timed out" in r.json()["detail"]
    assert len(client.get(f"/api/talk/sessions/{sid}").json()["messages"]) == 1  # nothing half-saved


def test_voice_turn_keeps_the_recording(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from lingua_agent.voice import piper, whisper_local
    seen = {}

    def fake_transcribe(path, *, language, model_size):
        seen.update(path=path, language=language, model=model_size)
        return "ich würde gern am freitag feiern", 1234

    monkeypatch.setattr(piper, "stt_available", lambda: True)
    monkeypatch.setattr(whisper_local, "transcribe", fake_transcribe)
    sid = _open(client).json()["id"]
    audio = b"\x1aE\xdf\xa3" + b"0" * 4000
    r = client.post(f"/api/talk/sessions/{sid}/transcribe", files={"audio": ("turn.webm", audio, "audio/webm;codecs=opus")})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["text"] == "ich würde gern am freitag feiern" and out["stt_ms"] == 1234
    assert seen["language"] == "de" and seen["model"] == "small" and seen["path"].read_bytes() == audio
    assert out["audio"].endswith(".webm"), out

    reply = client.post(f"/api/talk/sessions/{sid}/messages", json={"content": out["text"], "audio": out["audio"]})
    assert reply.status_code == 200, (reply.text, out)
    user = client.get(f"/api/talk/sessions/{sid}").json()["messages"][1]
    assert user["audio"] == out["audio"]
    got = client.get(f"/api/talk/sessions/{sid}/audio/{out['audio']}")
    assert got.status_code == 200 and got.content == audio and got.headers["content-type"] == "audio/webm"

    assert client.get(f"/api/talk/sessions/{sid}/audio/..%2Fx.webm").status_code in (400, 404)
    assert client.post(f"/api/talk/sessions/{sid}/messages",
                       json={"content": "x", "audio": "20261204T120000-abcdef.webm"}).status_code == 400
    assert client.post(f"/api/talk/sessions/{sid}/transcribe", files={"audio": ("t.webm", b"x", "audio/webm")}
                       ).status_code == 400
    assert client.post(f"/api/talk/sessions/{sid}/transcribe", files={"audio": ("t.webm", audio, "audio/webm")},
                       headers=ANYA).status_code in (403, 404)


def test_end_uses_chatgpt_for_the_summary(client: TestClient):
    sid = _open(client).json()["id"]
    client.post(f"/api/talk/sessions/{sid}/messages", json={"content": "Hallo"})
    out = client.post(f"/api/talk/sessions/{sid}/end").json()
    assert out["went_well"] == "Gut."
