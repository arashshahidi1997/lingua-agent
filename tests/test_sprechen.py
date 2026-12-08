"""SPRECH: finished Sprechen tasks in Talk are assessed; timed rehearsals of the three Teile; Stats reads both."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import phrases as P
from lingua_agent.course import sprechen as S
from lingua_agent.course import store
from lingua_agent.stats import skills as K

ANYA = {"Tailscale-User-Login": "anya@example.com", "Tailscale-User-Name": "Anya"}


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.setenv("LINGUA_TALK", "on")
    monkeypatch.delenv("LINGUA_TALK_PROVIDER", raising=False)
    monkeypatch.delenv("LINGUA_OWNER_LOGINS", raising=False)
    settings = Settings.load(cwd=tmp_path)
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    (settings.data_dir / "sharing.json").write_text(json.dumps({"owner_logins": ["owner@example.com"]}), "utf-8")
    return TestClient(build_app(settings))


def test_rehearsal_sets_are_original_and_well_formed():
    book = S.load("de-en-b1")
    assert book and len(book.rehearsals) == 6
    assert all(r.review == "pending" for r in book.rehearsals)
    talk_titles = " ".join(sc.title + sc.title_target for sc in store.get_course(Settings.load(), "de-en-b1").scenarios)
    for r in book.rehearsals:
        assert len(r.teil1.card) == 5 and len(r.teil2.slides) == 5 and len(r.teil3.questions) >= 2
        assert r.teil3.questions[-1].who == "Prüferin"
        assert r.teil2.topic not in talk_titles
    # Every Redemittel set a Teil names exists.
    sets = {s.id for s in P.load("de-en-b1").sets}
    assert {sid for ids in S.TEIL_SETS.values() for sid in ids} <= sets


def _talk(client: TestClient, turns: int, scenario: str | None = "de-b1-sprechen-1"):
    sid = client.post("/api/talk/sessions", json={"target": "de", "support": "en", "scenario_id": scenario}).json()["id"]
    for i in range(turns):
        assert client.post(f"/api/talk/sessions/{sid}/messages", json={"content": f"Satz {i}."}).status_code == 200
    return client.post(f"/api/talk/sessions/{sid}/end").json()


def test_a_finished_sprechen_task_is_assessed_and_counted(client: TestClient):
    early = _talk(client, 2)
    assert not early["completed"] and early["assessment"] is None and early["turns_needed"] == S.MIN_TURNS
    out = _talk(client, S.MIN_TURNS)
    assert out["completed"]
    a = out["assessment"]
    assert [c["key"] for c in a["criteria"]] == ["task", "coherence", "vocabulary", "accuracy"]  # all typed
    assert a["score"] == pytest.approx((3 + 2 + 3 + 2) / 16)
    assert a["phrases"] and all(p["set_id"].startswith("rm-") for p in a["phrases"])
    listed = {x["id"]: x for x in client.get("/api/scenarios", params={"target": "de", "support": "en"}).json()}
    assert listed["de-b1-sprechen-1"]["finished"] == 1
    assert listed["de-b1-sprechen-1"]["last_score"] == pytest.approx(a["score"])
    assert listed["de-b1-sprechen-2"]["finished"] == 0
    # Free conversation is not an exam task: no assessment, no counter.
    free = _talk(client, S.MIN_TURNS, scenario=None)
    assert not free["completed"] and free["turns_needed"] == 0


def test_an_ai_rehearsal_runs_through_three_teile(client: TestClient):
    listed = client.get("/api/sprechen", params={"course": "de-en-b1"}).json()
    assert listed["ai"] and len(listed["rehearsals"]) == 6 and listed["timings"]["part_seconds"]["3"] == 120
    rid = listed["rehearsals"][0]["id"]
    full = client.get(f"/api/sprechen/rehearsals/{rid}", params={"course": "de-en-b1"}).json()
    assert [ps["id"] for ps in full["phrases"]["2"]] == ["rm-praesentieren", "rm-meinung"]
    run = client.post("/api/sprechen/sessions", json={"course_id": "de-en-b1", "rehearsal_id": rid}).json()
    assert run["parts"]["1"]["messages"][0]["role"] == "assistant"   # the partner opens Teil 1
    sid = run["id"]
    reply = client.post(f"/api/sprechen/sessions/{sid}/parts/1/say", json={"content": "Am Samstag um zehn?"}).json()
    assert reply["reply"]["role"] == "assistant"
    for slide in range(5):
        out = client.post(f"/api/sprechen/sessions/{sid}/parts/2/say", json={"content": f"Folie {slide}.", "slide": slide})
        assert out.json()["reply"] is None
    assert client.post(f"/api/sprechen/sessions/{sid}/parts/3/say", json={"content": "Danke, sehr interessant."}).json()["reply"]
    review = client.post(f"/api/sprechen/sessions/{sid}/finish", json={"seconds": {"1": 170, "2": 190, "3": 100}}).json()
    assert [p["teil"] for p in review["parts"]] == [1, 2, 3]
    assert all(p["assessment"] for p in review["parts"]) and review["score"] == pytest.approx(10 / 16)
    assert review["parts"][1]["turns"] == 5 and review["parts"][1]["seconds"] == 190
    assert client.post(f"/api/sprechen/sessions/{sid}/parts/1/say", json={"content": "Noch was"}).status_code == 409
    again = client.get("/api/sprechen", params={"course": "de-en-b1"}).json()["rehearsals"][0]
    assert again["runs"] == 1 and again["last_score"] == pytest.approx(10 / 16)

    s = client.app.state.settings
    sprechen = next(x for x in K.skill_stats(s, store.get_course(s, "de-en-b1")).skills if x.skill == "sprechen")
    assert sprechen.exam_n == 3 and sprechen.exam_unit == "rehearsal parts" and sprechen.enough
    assert sprechen.exam_score == pytest.approx(10 / 16)


def test_guests_get_the_timer_only_once_a_set_is_approved(client: TestClient):
    assert client.get("/api/sprechen", params={"course": "de-en-b1"}, headers=ANYA).json()["rehearsals"] == []
    assert client.put("/api/sprechen/rehearsals/probe-umzug/review", params={"course": "de-en-b1"},
                      json={"review": "approved"}, headers=ANYA).status_code == 403
    assert client.put("/api/sprechen/rehearsals/probe-umzug/review", params={"course": "de-en-b1"},
                      json={"review": "approved"}).status_code == 200
    listed = client.get("/api/sprechen", params={"course": "de-en-b1"}, headers=ANYA).json()
    assert not listed["ai"] and [r["id"] for r in listed["rehearsals"]] == ["probe-umzug"]
    body = {"course_id": "de-en-b1", "rehearsal_id": "probe-umzug"}
    assert client.post("/api/sprechen/sessions", json=body, headers=ANYA).status_code == 403
    run = client.post("/api/sprechen/sessions", json={**body, "mode": "self"}, headers=ANYA).json()
    review = client.post(f"/api/sprechen/sessions/{run['id']}/finish", json={"seconds": {"1": 180, "2": 175, "3": 120}},
                         headers=ANYA).json()
    assert review["score"] is None and all(p["assessment"] is None for p in review["parts"])
    assert client.get("/api/sprechen", params={"course": "de-en-b1"}, headers=ANYA).json()["rehearsals"][0]["runs"] == 1
    # A click-through (seconds of "speaking") doesn't count.
    quick = client.post("/api/sprechen/sessions", json={**body, "mode": "self"}, headers=ANYA).json()
    client.post(f"/api/sprechen/sessions/{quick['id']}/finish", json={"seconds": {"1": 5, "2": 5, "3": 5}}, headers=ANYA)
    assert client.get("/api/sprechen", params={"course": "de-en-b1"}, headers=ANYA).json()["rehearsals"][0]["runs"] == 1
