"""DW slow news (NEWS): the feed (made-up fixture in DW's RSS shape), offline/changed-feed fallbacks, the
pasted text, and the drill (fake Codex) with its cards."""

from dataclasses import replace
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.news import drill as D
from lingua_agent.news import dw

FEED = (Path(__file__).parent / "fixtures" / "dw" / "feed.xml").read_text("utf-8")
GUEST = {"Tailscale-User-Login": "guest@example.test"}

# Made up for the test: a short text in the style of a slow news bulletin.
TEXT = """Die Stadt Beispielhausen baut eine neue Brücke über den Fluss.

Der Bürgermeister sagte am Freitag, die Bauarbeiten sollen im Frühjahr beginnen.
Viele Anwohner befürchten Lärm, andere freuen sich auf kürzere Wege zur Arbeit.

Das Wetter: Morgen ist es bewölkt, am Nachmittag regnet es."""


def test_parse_feed_takes_newest_and_cleans_links():
    ep = dw.parse_feed(FEED)
    assert ep.id == "90000002" and ep.title.startswith("04.12.2026")
    assert ep.page_url == "https://learngerman.dw.com/de/04-12-2026-test/a-90000002"  # https, no tracking
    assert ep.audio_url == "https://radiodownloaddw-a.akamaihd.net/test/90000002.mp3"
    assert ep.duration == "09:41"


@pytest.mark.parametrize("bad", ["<html><body>Neue Seite</body></html>", "not xml at all <",
                                 "<rss><channel><item><title>x</title></item></channel></rss>"])
def test_changed_feed_fails_gracefully(bad):
    with pytest.raises(dw.NewsUnavailable):
        dw.parse_feed(bad)


def test_latest_caches_and_falls_back_when_offline(tmp_settings):
    def offline():
        raise httpx.ConnectError("no network")

    with pytest.raises(dw.NewsUnavailable, match="offline"):
        dw.latest(tmp_settings, fetch=offline)
    first = dw.latest(tmp_settings, fetch=lambda: FEED)
    assert first.episode.id == "90000002" and not first.stale
    # Fresh cache: no fetch at all.
    assert dw.latest(tmp_settings, fetch=offline).episode.id == "90000002"
    stale = dw.latest(tmp_settings, refresh=True, fetch=offline)
    assert stale.stale and stale.episode.id == "90000002" and "last episode" in stale.note
    changed = dw.latest(tmp_settings, refresh=True, fetch=lambda: "<html/>")
    assert changed.stale and "changed" in changed.note
    # Only the feed's metadata is cached, in the data dir.
    assert (tmp_settings.data_dir / "news" / "dw" / "latest.json").exists()


def test_robots_is_respected(monkeypatch):
    dw._robots.clear()
    monkeypatch.setattr(dw, "_get", lambda url: "User-agent: *\nDisallow: /xml/\n")
    assert not dw.allowed_by_robots(dw.FEED_URL)
    with pytest.raises(dw.NewsUnavailable, match="robots"):
        dw._fetch_feed()
    dw._robots.clear()
    monkeypatch.setattr(dw, "_get", lambda url: "User-agent: GPTBot\nDisallow: /\n")
    assert dw.allowed_by_robots(dw.FEED_URL)
    dw._robots.clear()


def test_clean_text_paragraphs():
    assert dw.clean_text("  a  b \n\n\n c\r\nd ") == ["a b", "c", "d"]


def _draft():
    words = [D.NewWord(lemma=lemma, meaning=m, sentence=s) for lemma, m, s in [
        ("die Brücke", "bridge", "Die Stadt Beispielhausen baut eine neue Brücke über den Fluss."),
        ("der Bürgermeister", "mayor", "Der Bürgermeister sagte am Freitag, die Bauarbeiten sollen im Frühjahr beginnen."),
        ("die Bauarbeiten", "construction work", "Der Bürgermeister sagte am Freitag, die Bauarbeiten sollen im Frühjahr beginnen."),
        ("befürchten", "to fear", "Viele Anwohner befürchten Lärm, andere freuen sich auf kürzere Wege zur Arbeit."),
        ("der Anwohner", "resident", "Viele Anwohner befürchten Lärm, andere freuen sich auf kürzere Wege zur Arbeit."),
        ("sich freuen auf", "to look forward to", "Viele Anwohner befürchten Lärm, andere freuen sich auf kürzere Wege zur Arbeit."),
        ("bewölkt", "cloudy", "Morgen ist es bewölkt, am Nachmittag regnet es."),
        ("der Lärm", "noise", "Viele Anwohner befürchten Lärm, andere freuen sich auf kürzere Wege zur Arbeit."),
        ("die Brücke", "duplicate", "x"),
    ]]
    return D.DrillDraft(
        words=words,
        questions=[
            D.Question(question="Was baut die Stadt?", options=["Eine Schule", "Eine Brücke", "Einen Bahnhof"],
                       answer=1, evidence="Die Stadt Beispielhausen baut eine neue Brücke über den Fluss."),
            D.Question(question="Kaputt", options=["a", "b"], answer=5, evidence=""),
        ],
        cloze=[D.Cloze(sentence="Morgen ist es ___, am Nachmittag regnet es.", answer="bewölkt", hint="cloudy"),
               D.Cloze(sentence="No gap here.", answer="x", hint="")])


class FakeCodex:
    calls = 0
    last_model = "gpt-test"

    def __init__(self, settings):
        pass

    def generate_structured(self, prompt, schema, context=None):
        FakeCodex.calls += 1
        assert schema is D.DrillDraft and "<learner_text>" in prompt and "Beispielhausen" in prompt
        return _draft()


@pytest.fixture
def client(tmp_settings, monkeypatch):
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    monkeypatch.setattr(dw, "_fetch_feed", lambda: FEED)
    with TestClient(build_app(tmp_settings)) as c:
        yield c


def test_guests_get_nothing(client):
    st = client.get("/api/news/dw/status", headers=GUEST).json()
    assert not st["available"] and not st["drill"] and st["show_url"].startswith("https://www.dw.com/")
    assert client.get("/api/news/dw/latest", headers=GUEST).status_code == 403
    assert client.put("/api/news/dw/90000002/text", json={"text": TEXT}, headers=GUEST).status_code == 403
    assert client.post("/api/news/dw/90000002/drill", headers=GUEST).status_code == 403


def test_owner_flow_text_drill_cards(client, monkeypatch):
    assert client.get("/api/news/dw/status").json() == {
        "available": True, "drill": False, "show_url": dw.SHOW_URL}
    ep = client.get("/api/news/dw/latest").json()["episode"]
    assert ep["id"] == "90000002"
    assert client.get("/api/news/dw/90000002").json() == {"reading": None, "drill": None}
    assert client.put("/api/news/dw/90000001/text", json={"text": TEXT}).status_code == 409  # not the latest
    assert client.put("/api/news/dw/90000002/text", json={"text": "zu kurz"}).status_code == 422
    assert client.get("/api/news/dw/..%2Fx").status_code == 404
    reading = client.put("/api/news/dw/90000002/text", json={"text": TEXT}).json()
    assert len(reading["paragraphs"]) == 4 and reading["episode"]["page_url"].startswith("https://learngerman")

    # No Codex: a clear 503, nothing added.
    r = client.post("/api/news/dw/90000002/drill")
    assert r.status_code == 503 and "Codex" in r.json()["detail"]

    monkeypatch.setattr("lingua_agent.ai.codex_provider.available", lambda s: True)
    monkeypatch.setattr("lingua_agent.ai.codex_provider.CodexProvider", FakeCodex)
    client.app.state.settings = replace(client.app.state.settings, feedback_provider="codex")
    assert client.get("/api/news/dw/status").json()["drill"]
    drill = client.post("/api/news/dw/90000002/drill").json()
    assert len(drill["words"]) == 8  # duplicate lemma dropped
    assert len(drill["questions"]) == 1 and len(drill["cloze"]) == 1  # broken items dropped
    assert all(c["created"] for c in drill["cards"]) and drill["model"] == "gpt-test"
    again = client.post("/api/news/dw/90000002/drill").json()
    assert again["cached"] and FakeCodex.calls == 1
    assert client.get("/api/news/dw/90000002").json()["drill"]["episode_id"] == "90000002"

    due = client.get("/api/cards/due", params={"target": "de"}).json()
    news = [c for c in due if c["stage"] == "exposed"]  # STAGE: news words enter at "exposed"
    assert len(news) == 8 and {"Die Brücke", "die Brücke"} & {c["front"] for c in news}


def test_add_cards_at_stage_dedupes_and_tags(tmp_settings):
    w = D.NewWord(lemma="die Wahl", meaning="election", sentence="Die Wahl ist am Sonntag.")
    first = D.add_cards_at_stage(tmp_settings, [w])
    second = D.add_cards_at_stage(tmp_settings, [w.model_copy(update={"sentence": "Nach der Wahl."})])
    assert first[0].created and not second[0].created and first[0].id == second[0].id
    from lingua_agent.models import Flashcard
    from lingua_agent.storage import JsonRepository
    card = JsonRepository(tmp_settings.data_dir, "flashcards", Flashcard).get(first[0].id)
    assert card.examples == ["Nach der Wahl.", "Die Wahl ist am Sonntag."]
    from lingua_agent.srs.stages import source_of, stage_of
    assert stage_of(card) == "exposed" and "news" in source_of(card)
