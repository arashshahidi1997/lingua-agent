"""German B1 activity visibility, grading, and isolated placement evidence."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import store

ROOT = "/api/courses/de-en-b1"
EXAM = f"{ROOT}/exam"
GUEST = {"Tailscale-User-Login": "guest@example.test"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(Settings.load(cwd=tmp_path))) as test_client:
        yield test_client


def _overview(client, headers=None):
    return client.get(ROOT, headers=headers).json()["exam"]


def _activity(client, activity_id):
    return client.get(f"{EXAM}/{activity_id}?review=true").json()


def _body(activity, **overrides):
    answers = {key: value["answer"] for key, value in activity["keys"].items()}
    answers.update(overrides)
    return {"id": str(uuid4()), "version": activity["version"], "elapsed_seconds": 19, "answers": answers}


def test_pack_has_all_five_formats_keys_and_original_passage_evidence(client):
    settings = client.app.state.settings
    course = store.get_course(settings, "de-en-b1")
    assert course is not None
    assert {entry["id"] for entry in client.get("/api/courses").json()} >= {"de-en-b1", "fa-en-a1"}
    for activity in course.exam:
        assert activity.review == "pending"
        for section in activity.sections:
            assert section.review == "pending"
            assert all(p.review == "pending" for p in section.passages)
            assert all(q.review == "pending" for q in section.questions)
            if section.passages:
                assert all(any(q.evidence in p.text for p in section.passages) for q in section.questions)
    player = client.get(f"{EXAM}/lesen-1").json()
    assert player["keys"] is None
    assert [section["format"] for section in player["sections"]] == [
        "judgement", "press", "matching", "stance", "rules",
    ]
    assert all("answer" not in q and "evidence" not in q for s in player["sections"] for q in s["questions"])
    pack = _activity(client, "lesen-1")
    submission = _body(pack)
    submission["elapsed_seconds"] = 35 * 60 + 12
    response = client.post(f"{EXAM}/lesen-1/submit", json=submission)
    assert response.status_code == 200
    result = response.json()
    assert result["elapsed_seconds"] > result["pacing_seconds"]
    assert len(result["items"]) == 17
    assert all(item["correct"] and item["evidence"] for item in result["items"])
    invalid = _body(pack, **{"anzeigen-kochen": "a"})
    assert client.post(f"{EXAM}/lesen-1/submit", json=invalid).status_code == 422


def test_placement_skip_submission_and_today_routing(client):
    recommendation = client.get("/api/today?target=de").json()["exam"]["recommendation"]
    assert recommendation["activity_id"] == "placement"
    assert client.post(f"{EXAM}/placement/skip").status_code == 204
    skipped = _overview(client)
    assert skipped["placement"] == "skipped"
    assert all(s["status"] == "unassessed" for s in skipped["signals"])
    assert skipped["recommendation"]["activity_id"] == "rules-drill"
    assert skipped["sessions_done"] == 0
    assert all(a["attempts"] == 0 for a in skipped["activities"])

    activity = _activity(client, "placement")
    incomplete = _body(activity)
    del incomplete["answers"]["platz-gist"]
    assert client.post(f"{EXAM}/placement/submit", json=incomplete).status_code == 422
    wrong_order = _body(activity, **{"platz-nebensatz": "a", "platz-v2": "a"})
    result = client.post(f"{EXAM}/placement/submit", json=wrong_order)
    assert result.status_code == 200
    assert client.post(f"{EXAM}/placement/submit", json=wrong_order).json() == result.json()
    overview = _overview(client)
    assert overview["placement"] == "completed"
    assert overview["sessions_done"] == 1  # a resubmitted session counts once
    attempts = {a["id"]: a["attempts"] for a in overview["activities"]}
    assert attempts["placement"] == 1 and attempts["lesen-1"] == 0  # the Path road marks walked parts
    connectors = next(s for s in overview["signals"] if s["skill"] == "connectors")
    assert connectors["status"] == "needs practice" and connectors["grammar"] == "g-connectors"
    # Today links the rule card behind the misses (the owner sees draft topics; a guest only approved ones).
    assert overview["grammar"] == [{"id": "g-connectors", "title": "Main-clause and subordinate-clause word order"}]
    result_items = {i["question_id"]: i for i in result.json()["items"]}
    assert result_items["platz-v2"]["grammar"] == "g-connectors" and result_items["platz-modal"]["grammar"] is None
    assert next(s for s in overview["signals"] if s["skill"] == "gist")["status"] == "unassessed"
    # Placement part 2 is the short writing sample (tests/test_writing.py); then the weakest reading skill.
    assert client.get("/api/today?target=de").json()["exam"]["recommendation"]["activity_id"] == "schreiben-vermieterin"
    settings = client.app.state.settings
    assert len(store.load_exam_progress(settings, "de-en-b1").attempts) == 1
    assert not store.load_exam_progress(settings, "fa-en-a1").attempts

    assert client.post(f"{EXAM}/press-drill/submit", json=_body(_activity(client, "press-drill"))).status_code == 200
    assert next(s for s in _overview(client)["signals"] if s["skill"] == "gist")["status"] == "consistent"


def test_owner_review_is_versioned_shared_and_guest_progress_is_separate(client):
    assert _overview(client, GUEST)["activities"] == []
    assert client.get(f"{EXAM}/placement", headers=GUEST).status_code == 404
    assert client.get(f"{EXAM}/placement?review=true", headers=GUEST).status_code == 403
    url = f"{EXAM}/placement/status"
    approval = {"version": 1, "review": "approved"}
    assert client.put(url, headers=GUEST, json=approval).status_code == 403
    assert client.put(url, json={**approval, "version": 2}).status_code == 409
    assert client.put(url, json=approval).status_code == 204
    assert client.get(f"{EXAM}/placement", headers=GUEST).json()["review"] == "approved"
    attempt = _body(_activity(client, "placement"))
    assert client.post(f"{EXAM}/placement/submit", headers=GUEST, json=attempt).status_code == 200
    assert _overview(client, GUEST)["placement"] == "completed"
    assert _overview(client)["placement"] == "available"
    assert client.put(url, json={**approval, "review": "pending"}).status_code == 204
    assert client.get(f"{EXAM}/placement", headers=GUEST).status_code == 404


def test_grammar_links_name_real_topics(client):
    from lingua_agent.course import exam, grammar
    ids = {t.id for t in grammar.load("de-en-b1").topics}
    assert set(exam.GRAMMAR_OF_SKILL.values()) <= ids
    course = store.get_course(client.app.state.settings, "de-en-b1")
    for activity in course.exam:
        for section in activity.sections:
            for q in section.questions:
                assert exam.grammar_of(q) in ids | {None}, (activity.id, q.id)
