"""Reading help: the kaikki index (build + lookup), the phrase explainer and reading-help cards."""

import json
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.dictionary import build as B
from lingua_agent.dictionary import explain as X
from lingua_agent.dictionary import lookup as L

GUEST = {"Tailscale-User-Login": "guest@example.test"}

ENTRIES = [
    {"word": "Haus", "pos": "noun", "lang_code": "de", "sounds": [{"ipa": "[haʊ̯s]"}],
     "forms": [{"form": "Hauses", "tags": ["genitive"]}, {"form": "Häuser", "tags": ["plural"]},
               {"form": "Häuschen", "tags": ["diminutive", "neuter"]},
               {"form": "strong", "source": "declension", "tags": ["table-tags"]},
               {"form": "Hause", "tags": ["dative", "singular"], "source": "declension"}],
     "senses": [{"glosses": ["house, building"], "tags": ["neuter", "strong"],
                 "examples": [{"text": "In dem Haus haben wir gewohnt.", "english": "We lived in that house."}]},
                {"glosses": ["home (in various phrases)"], "tags": ["neuter"]}]},
    {"word": "Häusern", "pos": "noun", "lang_code": "de",
     "senses": [{"glosses": ["dative plural of Haus"], "tags": ["form-of", "dative", "plural"],
                 "form_of": [{"word": "Haus"}]}]},
    {"word": "anfangen", "pos": "verb", "lang_code": "de", "sounds": [{"ipa": "/ˈanˌfaŋən/"}],
     "forms": [{"form": "fängt an", "tags": ["present", "singular", "third-person"]},
               {"form": "fing an", "tags": ["past"]},
               {"form": "angefangen", "tags": ["participle", "past"]},
               {"form": "haben", "tags": ["auxiliary"]},
               {"form": "fängt an", "tags": ["indicative", "present", "singular", "third-person"],
                "source": "conjugation"},
               {"form": "hat angefangen", "tags": ["perfect", "third-person"], "source": "conjugation"}],
     "senses": [{"glosses": ["to begin; to commence"], "tags": ["intransitive"]}]},
    {"word": "fangen", "pos": "verb", "lang_code": "de",
     "forms": [{"form": "fängt", "tags": ["indicative", "present", "singular", "third-person"],
                "source": "conjugation"}],
     "senses": [{"glosses": ["to catch"], "tags": ["transitive"]}]},
    {"word": "gut", "pos": "adj", "lang_code": "de",
     "forms": [{"form": "besser", "tags": ["comparative"]}, {"form": "am besten", "tags": ["superlative"]},
               {"form": "der gute", "tags": ["includes-article"], "source": "declension"}],
     "senses": [{"glosses": ["good"]}]},
    {"word": "Gut", "pos": "noun", "lang_code": "de",
     "senses": [{"glosses": ["estate, farm"], "tags": ["neuter"]}, {"glosses": ["goods"], "tags": ["neuter"]}]},
    {"word": "Hauß", "pos": "noun", "lang_code": "de",
     "senses": [{"glosses": ["obsolete form of Haus"], "tags": ["alt-of", "obsolete"], "alt_of": [{"word": "Haus"}]}]},
    {"word": "Berlin", "pos": "name", "lang_code": "de", "senses": [{"glosses": ["Berlin"]}]},
    {"word": "house", "pos": "noun", "lang_code": "en", "senses": [{"glosses": ["Haus"]}]},
]


@pytest.fixture
def settings(tmp_settings):
    lines = [json.dumps(e, ensure_ascii=False).encode() for e in ENTRIES] + [b"not json"]
    stats = B.build(lines, L.db_path(tmp_settings, "de"), lang="de", source="test")
    assert stats["entries"] == 5  # Häusern (form-of only), the name and the English entry are not entries
    return tmp_settings


def test_index_keeps_noun_details_and_skips_noise(settings):
    db = L._open(L.db_path(settings, "de")).conn
    keys = {r[0] for r in db.execute("SELECT key FROM forms")}
    assert {"häusern", "hause", "fängt", "angefangen", "besten"} <= keys
    assert not keys & {"häuschen", "strong", "haben", "der", "gute"}  # diminutive, table tags, aux, article
    assert L.info(settings, "de")["attribution"].startswith("Wiktionary")


def test_lookup_noun_and_inflected_form(settings):
    haus = L.lookup(settings, "de", "Haus", context="Das Haus ist alt.").entries[0]
    assert (haus.article, haus.genitive, haus.plural, haus.ipa) == ("das", "Hauses", "Häuser", "[haʊ̯s]")
    assert haus.senses[0].example_en == "We lived in that house."
    old = L.lookup(settings, "de", "Hauß").entries
    assert [(e.word, e.form_note) for e in old] == [("Haus", "obsolete form")]
    form = L.lookup(settings, "de", "Häusern,", context="In den Häusern brennt Licht.").entries[0]
    assert (form.word, form.form, form.form_note) == ("Haus", "Häusern", "dative plural")


def test_separable_verb_needs_its_particle_after_the_verb(settings):
    first = L.lookup(settings, "de", "fängt", context="Der Kurs fängt morgen um neun an.").entries
    assert first[0].word == "anfangen" and first[0].separable
    alone = L.lookup(settings, "de", "fängt", context="Die Katze fängt eine Maus.").entries
    assert [e.word for e in alone] == ["fangen"]
    before = L.lookup(settings, "de", "fängt", context="An der Tür fängt sie den Ball.").entries
    assert [e.word for e in before] == ["fangen"]
    # "an" after the verb but not closing the clause is a preposition, not the particle.
    mid = L.lookup(settings, "de", "fängt", context="Sie fängt an der Tür den Ball.").entries
    assert [e.word for e in mid] == ["fangen"]


def test_capital_letter_mid_sentence_prefers_the_noun(settings):
    assert L.lookup(settings, "de", "gut", context="Das ist gut.").entries[0].pos == "adj"
    assert L.lookup(settings, "de", "Gut", context="Wir besuchen das Gut.").entries[0].pos == "noun"
    assert L.lookup(settings, "de", "Gut", context="Gut, dann gehen wir.").entries[0].pos == "noun"  # most senses
    best = L.lookup(settings, "de", "besten", context="Das schmeckt am besten.").entries[0]
    assert best.word == "gut" and best.extra["comp"] == "besser"


def test_no_index_means_none(tmp_settings):
    assert L.lookup(tmp_settings, "de", "Haus") is None
    assert not L.available(tmp_settings, "de")


@pytest.fixture
def client(settings, monkeypatch):
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(settings)) as c:
        yield c


def test_api_status_and_word(client):
    st = client.get("/api/look/status", params={"lang": "de"}).json()
    assert st["dictionary"] and st["entries"] == 5 and not st["explain"]
    assert not client.get("/api/look/status", params={"lang": "it"}).json()["dictionary"]
    r = client.get("/api/look/word", params={"lang": "de", "word": "Häuser", "context": "Zwei Häuser."})
    assert r.json()["entries"][0]["word"] == "Haus"
    assert client.get("/api/look/word", params={"lang": "it", "word": "casa"}).status_code == 404


def test_cards_dedupe_keep_sentences_and_undo(client):
    body = {"kind": "word", "lang": "de", "text": "das Haus", "meaning": "house", "sentence": "Das  Haus ist alt."}
    first = client.post("/api/look/cards", json=body).json()
    assert first["created"]
    again = client.post("/api/look/cards", json={**body, "sentence": "Ein Haus am See."}).json()
    assert again == {"id": first["id"], "created": False}
    due = client.get("/api/cards/due", params={"target": "de"}).json()
    card = next(c for c in due if c["id"] == first["id"])
    assert card["direction"] == "recognition" and card["front"] == "das Haus" and card["back"] == "house"
    assert card["example"] == "Ein Haus am See."
    assert client.delete(f"/api/look/cards/{first['id']}").status_code == 204
    assert client.delete(f"/api/look/cards/{first['id']}").status_code == 404
    assert client.delete("/api/look/cards/card_123").status_code == 404  # only reading-help cards

    made = client.post("/api/look/cards", json=body).json()
    client.post(f"/api/cards/{made['id']}/review", json={"rating": 4})
    assert client.delete(f"/api/look/cards/{made['id']}").status_code == 409


def _draft():
    return X.ExplainDraft(base_form="anfangen", meaning="The course starts.", literal="The course catches on",
                          parts=[X.Part(text="fängt", gloss="catches"), X.Part(text="an", gloss="on")],
                          grammar=["Separable verb: the prefix goes to the end."], register_note="neutral",
                          example="Wann fängt der Film an?", example_translation="When does the film start?")


class FakeCodex:
    calls = 0
    error: Exception | None = None
    last_model = "gpt-test"

    def __init__(self, settings):
        pass

    def generate_structured(self, prompt, schema, context=None):
        FakeCodex.calls += 1
        assert "<learner_text>" in prompt and "fängt … an" in prompt and schema is X.ExplainDraft
        if FakeCodex.error:
            raise FakeCodex.error
        return _draft()


def test_explain_owner_only_cached_no_fallback(client, monkeypatch):
    monkeypatch.setattr("lingua_agent.ai.codex_provider.available", lambda s: True)
    monkeypatch.setattr("lingua_agent.ai.codex_provider.CodexProvider", FakeCodex)
    FakeCodex.calls, FakeCodex.error = 0, None
    body = {"lang": "de", "phrase": "fängt … an", "context": "Der Kurs fängt morgen an."}
    # Not configured: a short message, no model.
    r = client.post("/api/look/explain", json=body)
    assert r.status_code == 503 and FakeCodex.calls == 0

    client.app.state.settings = replace(client.app.state.settings, feedback_provider="codex")
    assert client.get("/api/look/status", params={"lang": "de"}).json()["explain"]
    assert not client.get("/api/look/status", params={"lang": "de"}, headers=GUEST).json()["explain"]
    out = client.post("/api/look/explain", json=body).json()
    assert out["base_form"] == "anfangen" and out["provider"] == "ChatGPT (Codex)" and not out["cached"]
    assert client.post("/api/look/explain", json=body).json()["cached"] and FakeCodex.calls == 1
    # Another sentence is another question.
    FakeCodex.error = RuntimeError("timed out")
    r = client.post("/api/look/explain", json={**body, "context": "Wann fängt es an?"})
    assert r.status_code == 503 and "couldn’t explain" in r.json()["detail"]
    assert client.post("/api/look/explain", json={**body, "context": "x"}, headers=GUEST).status_code == 503
