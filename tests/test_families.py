"""Wortfamilien in the Lab (ETYM): the data file and the API (words, cards through STAGE, drills, review)."""

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.course import families as F
from lingua_agent.models import Flashcard
from lingua_agent.srs import stages
from lingua_agent.storage import JsonRepository

GUEST = {"Tailscale-User-Login": "guest@example.test"}
ROOTS = ["stehen", "legen", "setzen", "stellen", "kommen", "gehen", "nehmen", "ziehen", "halten", "sprechen",
         "fallen", "schlagen"]


def test_book_has_the_twelve_roots_and_is_well_formed():
    book = F.load("de-en-b1")
    assert [f.root for f in book.families] == ROOTS
    for f in book.families:
        assert f.review == "pending" and f.intro and f.idea and f.english
        assert len(f.words) >= 7 and len(f.drills) >= 3 and any(w.exam for w in f.words), f.id
        for w in f.words:
            low = w.example.text.casefold()
            if w.pos == "verb":
                assert w.sep is not None, w.id
                prefix = w.lemma.casefold()[: len(w.lemma) - len(f.root)]
                assert w.lemma.casefold().endswith(f.root) and prefix in low, w.id
            else:
                assert w.lemma.casefold() in low, w.id
            assert w.example.text.endswith((".", "?", "!")) and w.example.gloss, w.id


def test_drill_validation():
    with pytest.raises(ValueError):
        F.Drill(id="x", sentence="no gap", gloss="", choices=["a", "b", "c"], answer="a")
    with pytest.raises(ValueError):
        F.Drill(id="x", sentence="a ___", gloss="", choices=["a", "b", "c"], answer="d")


@pytest.fixture
def client(tmp_settings, monkeypatch):
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(tmp_settings)) as c:
        yield c


def test_api_family_cards_drills_and_review(client):
    rows = client.get("/api/courses/de-en-b1/families").json()
    assert [r["root"] for r in rows] == ROOTS and rows[0]["exam_count"] >= 1
    assert client.get("/api/courses/de-en-b1/families", headers=GUEST).json() == []  # pending: owner only
    assert client.get("/api/courses/fa-en-a1/families").json() == []

    fam = client.get("/api/courses/de-en-b1/families/wf-stehen").json()
    assert fam["words"][0]["text"] == "aufstehen" and not fam["words"][0]["in_cards"]
    assert "answer" not in fam["drills"][0] and "why" not in fam["drills"][0]

    # + Card goes through STAGE at "exposed", tagged with its source; adding twice makes no second card.
    first = client.post("/api/courses/de-en-b1/families/wf-stehen/cards", json={"word": "verstehen"}).json()
    assert first["created"] and first["id"] == stages.word_card_id("de", "verstehen")
    again = client.post("/api/courses/de-en-b1/families/wf-stehen/cards", json={"word": "verstehen"}).json()
    assert not again["created"]
    card = JsonRepository(client.app.state.settings.data_dir, "flashcards", Flashcard).get(first["id"])
    assert card.back == "to understand" and "src:wortfamilien" in card.tags and card.examples
    assert stages.step_of(card) == "seen"
    words = client.get("/api/courses/de-en-b1/families/wf-stehen").json()["words"]
    assert next(w for w in words if w["id"] == "verstehen")["in_cards"]

    right = client.post("/api/courses/de-en-b1/families/wf-stehen/check",
                        json={"drill": "stehen-d1", "answer": "verstanden"}).json()
    assert right["correct"] and right["gloss"] and right["why"]
    wrong = client.post("/api/courses/de-en-b1/families/wf-stehen/check",
                        json={"drill": "stehen-d1", "answer": "bestanden"}).json()
    assert not wrong["correct"] and wrong["answer"] == "verstanden"
    done = client.post("/api/courses/de-en-b1/families/wf-stehen/complete",
                       json={"results": [{"item_id": "stehen-d1", "correct": True},
                                         {"item_id": "stehen-d2", "correct": False}],
                             "seconds": 30, "event_id": "evt-wf-1"}).json()
    assert done["score"] == 0.5
    assert client.get("/api/courses/de-en-b1/families").json()[0]["best_score"] == 0.5

    assert client.put("/api/courses/de-en-b1/families/wf-stehen/review", json={"review": "approved"}).status_code == 204
    guest = client.get("/api/courses/de-en-b1/families", headers=GUEST).json()
    assert [g["id"] for g in guest] == ["wf-stehen"]
    assert client.put("/api/courses/de-en-b1/families/wf-stehen/review", json={"review": "pending"},
                      headers=GUEST).status_code == 403
