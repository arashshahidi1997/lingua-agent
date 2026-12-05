"""Redemittel in the Lab: the phrase data, its links, checking, review, progress and cards."""

import re

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import phrases as P
from lingua_agent.course import store

ROOT = "/api/courses/de-en-b1"
GUEST = {"Tailscale-User-Login": "guest@example.test"}
FUNCTIONS = {"rm-meinung", "rm-zustimmen", "rm-vorschlagen", "rm-reagieren", "rm-planen", "rm-brief-privat",
             "rm-brief-formell", "rm-register"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(Settings.load(cwd=tmp_path))) as c:
        yield c


def book() -> P.PhraseBook:
    b = P.load("de-en-b1")
    assert b is not None
    return b


def test_sets_cover_the_functions_pending_review():
    b = book()
    ids = {s.id for s in b.sets}
    assert FUNCTIONS <= ids
    for s in b.sets:
        assert s.review == "pending"
        assert len(s.phrases) >= 5 and len(s.exercises) >= 4, s.id
        assert {e.kind for e in s.exercises} >= {"gap"}, s.id
    assert {e.kind for s in b.sets for e in s.exercises} == {"gap", "register", "order"}
    assert {"formal", "informal"} <= {p.level for s in b.sets for p in s.phrases}
    assert {s.id for s in b.sets if s.exam} == {"rm-planen", "rm-praesentieren", "rm-feedback"}


def test_examples_are_sentences_and_use_their_phrase():
    for s in book().sets:
        for p in s.phrases:
            ex = p.example.text
            assert ex[0].isupper() and ex[-1] in ".!?" or ex.endswith("Grüßen") or ex.endswith("Grüße"), p.id
            # Every fixed word of the phrase (outside the … slots, any of its / variants) occurs in the example.
            variants = [v for v in p.text.split(" / ")]
            words = lambda v: [w for w in re.findall(r"[\wäöüÄÖÜß]+", v) if len(w) > 3]  # noqa: E731
            assert any(all(w.lower() in ex.lower() for w in words(v)) for v in variants), (p.id, ex)
            assert "…" not in p.say and "/" not in p.say, p.id


def test_links_point_at_real_tasks_and_scenarios(tmp_settings):
    course = store.get_course(tmp_settings, "de-en-b1")
    assert course is not None
    writing = {t.id for t in course.writing}
    talk = {s.id for s in course.scenarios}
    links = P.links_of(book())
    assert set(links["writing"]) <= writing and set(links["talk"]) <= talk
    assert set(links["writing"]) == writing          # every Schreiben task has phrases
    assert {"de-b1-sprechen-1", "de-b1-sprechen-2", "de-b1-sprechen-3"} <= set(links["talk"])


def test_order_parts_are_scrambled_deterministically():
    for s in book().sets:
        for e in s.exercises:
            if e.kind == "order":
                assert e.shuffled() != e.parts and sorted(e.shuffled()) == sorted(e.parts)
                assert e.shuffled() == e.shuffled()
                assert P.check(e, " ".join(e.parts))[0]
                assert not P.check(e, " ".join(e.shuffled()))[0]


def test_check_typed_gap_uses_german_leniency():
    ex = next(e for s in book().sets for e in s.exercises if e.id == "plan-x1")
    assert P.check(ex, "kümmert") == (True, None)
    ok, note = P.check(ex, "kuemmert")
    assert ok and note and "ä, ö, ü, ß" in note
    ex = next(e for s in book().sets for e in s.exercises if e.id == "zust-x2")
    assert P.check(ex, " teilweise ")[0] and P.check(ex, "zum Teil")[0]
    assert not P.check(ex, "Teilweise")[0]  # capitals count
    assert not P.check(ex, "")[0]
    choose = next(e for s in book().sets for e in s.exercises if e.id == "vor-x2")
    assert P.check(choose, "dem")[0] and not P.check(choose, "den")[0]


def test_bad_exercise_shapes_are_rejected():
    with pytest.raises(ValueError):
        P.Exercise(id="x", kind="gap", situation="s", lines=[P.Line(text="no gap here")], answer="a")
    with pytest.raises(ValueError):
        P.Exercise(id="x", kind="register", situation="s", choices=["a", "b"], answer="c")
    with pytest.raises(ValueError):
        P.Exercise(id="x", kind="order", situation="s", parts=["a", "b"])


def test_api_owner_sees_pending_guest_after_approval(client):
    sets = client.get(f"{ROOT}/phrases").json()
    assert len(sets) == len(book().sets) and all(s["review"] == "pending" for s in sets)
    assert client.get(f"{ROOT}/phrases", headers=GUEST).json() == []
    assert client.get(f"{ROOT}/phrases/rm-planen", headers=GUEST).status_code == 404
    assert client.put(f"{ROOT}/phrases/rm-planen/review", json={"review": "approved"}, headers=GUEST).status_code == 403
    assert client.put(f"{ROOT}/phrases/rm-planen/review", json={"review": "approved"}).status_code == 204
    guest = client.get(f"{ROOT}/phrases", headers=GUEST).json()
    assert [s["id"] for s in guest] == ["rm-planen"] and guest[0]["exam"]


def test_api_set_hides_answers_and_links_tasks(client):
    data = client.get(f"{ROOT}/phrases/rm-brief-formell").json()
    assert {(link["kind"], link["id"]) for link in data["used_in"]} == {
        ("writing", "schreiben-vermieterin"), ("writing", "schreiben-kurs")}
    assert all("answer" not in e and "why" not in e for e in data["exercises"])
    order = next(e for e in data["exercises"] if e["kind"] == "order")
    assert order["parts"] and order["parts"] != ["Ich möchte Sie bitten,", "mir", "das Formular", "per E-Mail",
                                                 "zu schicken."]
    assert data["phrases"][0]["level"] == "formal" and data["phrases"][0]["say"]
    talk = client.get(f"{ROOT}/phrases/rm-planen").json()["used_in"]
    assert [link["id"] for link in talk] == ["de-b1-sprechen-1"]
    links = client.get(f"{ROOT}/phrase-links").json()
    assert {s["id"] for s in links["writing"]["schreiben-kurs"]} >= {"rm-brief-formell", "rm-register"}
    assert links["talk"]["de-b1-sprechen-2"][0]["title"]


def test_api_check_complete_and_cards(client):
    r = client.post(f"{ROOT}/phrases/rm-meinung/check", json={"exercise": "meinung-x1", "answer": "Ich finde, dass"})
    body = r.json()
    assert not body["correct"] and body["answer"] == "Meiner Meinung nach" and body["why"]
    assert client.post(f"{ROOT}/phrases/rm-meinung/check", json={"exercise": "nope", "answer": "x"}).status_code == 404
    done = client.post(f"{ROOT}/phrases/rm-meinung/complete", json={
        "results": [{"item_id": "a", "correct": True}, {"item_id": "b", "correct": False}], "event_id": "e1"}).json()
    assert done["score"] == 0.5
    summary = next(s for s in client.get(f"{ROOT}/phrases").json() if s["id"] == "rm-meinung")
    assert summary["done"] and summary["best_score"] == 0.5

    first = client.post(f"{ROOT}/phrases/rm-meinung/cards", json={"phrase": "meinung-nach"}).json()
    again = client.post(f"{ROOT}/phrases/rm-meinung/cards", json={"phrase": "meinung-nach"}).json()
    assert first["created"] and not again["created"] and first["id"] == again["id"]
    phrase = next(p for p in client.get(f"{ROOT}/phrases/rm-meinung").json()["phrases"] if p["id"] == "meinung-nach")
    assert phrase["in_cards"]
    card = next(c for c in client.get("/api/cards/due").json() if c["id"] == first["id"])
    assert card["front"] == "Meiner Meinung nach …" and card["back"] == "In my opinion …"
    assert client.post(f"{ROOT}/phrases/rm-meinung/cards", json={"phrase": "nope"}).status_code == 404


def test_no_phrases_for_other_courses(client):
    assert client.get("/api/courses/fa-en-a1/phrases").status_code == 404
    assert client.get("/api/courses/fa-en-a1/phrase-links").json() == {"writing": {}, "talk": {}}
