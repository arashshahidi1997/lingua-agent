"""Offline-first (OFF): the answer pack, the dictionary subset and replays that carry their own time."""

import json
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import grammar as G
from lingua_agent.course import phrases as P
from lingua_agent.course import store
from lingua_agent.dictionary import build as B
from lingua_agent.dictionary import lookup as L
from lingua_agent.models import Flashcard
from lingua_agent.storage import JsonRepository

GUEST = {"Tailscale-User-Login": "guest@example.test"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(Settings.load(cwd=tmp_path))) as c:
        yield c


def _settings(client) -> Settings:
    return client.app.state.settings


def test_keys_cover_the_lab_phrases_families_and_exam(client):
    k = client.get("/api/offline/keys/de-en-b1").json()
    assert k["lang"] == "de"
    gd = G.load("de-en-b1")
    topic = gd.topics[0]
    assert [x["answer"] for x in k["grammar"][topic.id]] == [t.answer for t in topic.tasks]
    book = P.load("de-en-b1")
    ex = book.sets[0].exercises[0]
    assert k["phrases"][book.sets[0].id][ex.id]["answer"] == ex.answer
    assert k["families"] and all(d["answer"] for f in k["families"].values() for d in f.values())
    course = store.get_course(_settings(client), "de-en-b1")
    act = course.exam[0]
    keys = k["exam"][act.id]
    assert keys["version"] == act.version
    q = act.sections[0].questions[0]
    assert keys["keys"][q.id]["answer"] == q.answer
    assert client.get("/api/offline/keys/nope").status_code == 404


def test_guest_keys_only_for_what_a_guest_can_open(client):
    owner = client.get("/api/offline/keys/de-en-b1").json()
    guest = client.get("/api/offline/keys/de-en-b1", headers=GUEST).json()
    # Phrase sets wait for review: a guest gets none of their answers.
    assert owner["phrases"] and not guest["phrases"]
    assert set(guest["exam"]) <= set(owner["exam"])
    assert set(guest["grammar"]) <= set(owner["grammar"])


def test_key_answers_pass_the_server_check(client):
    """The app checks offline against the pack: the key's own answer must be right online too."""
    k = client.get("/api/offline/keys/de-en-b1").json()
    tid, tasks = next(iter(k["grammar"].items()))
    for i, t in enumerate(tasks):
        r = client.post(f"/api/courses/de-en-b1/grammar/{tid}/check", json={"task": i, "answer": t["answer"]}).json()
        assert r["correct"], (tid, i)
    sid, exs = next(iter(k["phrases"].items()))
    for eid, e in exs.items():
        r = client.post(f"/api/courses/de-en-b1/phrases/{sid}/check", json={"exercise": eid, "answer": e["answer"]})
        assert r.json()["correct"], (sid, eid)


def test_dictionary_pack(client):
    s = _settings(client)
    entry = {"word": "Haus", "pos": "noun", "lang_code": "de",
             "forms": [{"form": "Häuser", "tags": ["plural"]}], "senses": [{"glosses": ["house"]}]}
    B.build([json.dumps(entry).encode()], L.db_path(s, "de"), lang="de", source="test")
    r = client.post("/api/offline/dictionary", json={"lang": "de", "words": ["Häuser", "Haus", "Haus", "xyz"]})
    pack = r.json()
    assert set(pack["entries"]) == {"Häuser", "Haus"} and pack["missing"] == 1
    assert pack["entries"]["Häuser"]["entries"][0]["word"] == "Haus"
    assert client.post("/api/offline/dictionary", json={"lang": "fa", "words": ["x"]}).status_code == 404
    assert client.post("/api/offline/dictionary", json={"lang": "DE!", "words": []}).status_code == 422


def _card(client) -> str:
    return client.post("/api/cards", json={"lang": "de", "text": "verschieben", "meaning": "to postpone"}).json()["id"]


def test_offline_review_counts_from_when_it_was_answered(client):
    s = _settings(client)
    cid = _card(client)
    at = datetime.now(timezone.utc) - timedelta(days=2)
    r = client.post(f"/api/cards/{cid}/review",
                    json={"rating": 5, "drill": "recognise", "event_id": "off-1", "seconds": 30,
                          "reviewed_at": at.isoformat()})
    assert r.status_code == 200
    card = JsonRepository(s.data_dir, "flashcards", Flashcard).get(cid)
    assert abs((card.due_at - (at + timedelta(days=card.interval))).total_seconds()) < 5
    days = {d.day: d.seconds for d in store.load_activity(s)}
    assert days.get(at.astimezone().date()) == 30
    # The replay is ignored.
    again = client.post(f"/api/cards/{cid}/review", json={"rating": 1, "event_id": "off-1",
                                                          "reviewed_at": at.isoformat()}).json()
    assert again["interval_after"] == card.interval


def test_older_offline_review_does_not_undo_a_newer_one(client):
    s = _settings(client)
    cid = _card(client)
    repo = JsonRepository(s.data_dir, "flashcards", Flashcard)
    for i in range(2):
        client.post(f"/api/cards/{cid}/review", json={"rating": 5, "event_id": f"on-{i}"})
    before = repo.get(cid)
    old = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
    client.post(f"/api/cards/{cid}/review", json={"rating": 0, "event_id": "off-old", "reviewed_at": old})
    after = repo.get(cid)
    assert (after.interval, after.repetitions, after.due_at) == (before.interval, before.repetitions, before.due_at)


def test_times_are_clamped():
    now = datetime(2026, 12, 6, 12, tzinfo=timezone.utc)
    assert store.clamp_time(None) is None
    assert store.clamp_time(now + timedelta(days=1), now=now) == now
    assert store.clamp_time(now - timedelta(days=90), now=now) == now - store.REPLAY_WINDOW
    assert store.clamp_time(datetime(2026, 12, 5), now=now) == datetime(2026, 12, 5, tzinfo=timezone.utc)


def test_activity_and_completion_go_to_the_day_they_happened(client):
    s = _settings(client)
    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    day = yesterday.astimezone().date()
    client.post("/api/activity", json={"seconds": 120, "kind": "story", "event_id": "a1", "at": yesterday.isoformat()})
    client.post("/api/activity", json={"seconds": 60, "kind": "story", "event_id": "a2"})
    days = {d.day: d.seconds for d in store.load_activity(s)}
    assert days[day] == 120 and days[date.today()] == 60
    assert [d.day for d in store.load_activity(s)] == sorted(days)  # an older day is put in order
    course = client.get("/api/courses/de-en-b1").json()
    lesson = course["units"][0]["lessons"][0]["id"]
    body = {"results": [], "seconds": 300, "event_id": "l1", "at": yesterday.isoformat()}
    assert client.post(f"/api/courses/de-en-b1/lessons/{lesson}/complete", json=body).status_code == 200
    assert {d.day: d.seconds for d in store.load_activity(s)}[day] == 420


def test_use_it_self_check_replay_is_ignored(client):
    s = _settings(client)
    cid = _card(client)
    body = {"sentence": "Wir verschieben das Treffen.", "ok": True, "event_id": "u1"}
    first = client.post(f"/api/stages/use-it/{cid}/self", json=body).json()
    step = JsonRepository(s.data_dir, "flashcards", Flashcard).get(cid).step
    second = client.post(f"/api/stages/use-it/{cid}/self", json=body).json()
    assert JsonRepository(s.data_dir, "flashcards", Flashcard).get(cid).step == step
    assert second["step_after"] == first["step_after"]
