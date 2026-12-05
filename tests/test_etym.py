"""Origin panel (ETYM): etymology in the index, word breakdown, family, links, and "Tell me the story"."""

import json
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.dictionary import build as B
from lingua_agent.dictionary import etymology as E
from lingua_agent.dictionary import lookup as L
from lingua_agent.dictionary import story as ST

GUEST = {"Tailscale-User-Login": "guest@example.test"}


def _e(word, pos, gloss, **kw):
    return {"word": word, "pos": pos, "lang_code": "de", "senses": [{"glosses": [gloss]}], **kw}


ENTRIES = [
    _e("stellen", "verb", "to put, to place",
       etymology_text="From Middle High German stellen, from Old High German stellen, from Proto-West Germanic "
                      "*stalljan (“to put”), from Proto-Indo-European *stel-.",
       etymology_templates=[
           {"name": "inh", "args": {"1": "de", "2": "gmh", "3": "stellen"}, "expansion": "Middle High German stellen"},
           {"name": "inh", "args": {"1": "de", "2": "goh", "3": "stellen"}, "expansion": "Old High German stellen"},
           {"name": "root", "args": {"1": "de", "2": "ine-pro", "3": "*stel-"}, "expansion": ""}],
       derived=[{"word": "Stelle"}, {"word": "an die Stelle treten"}]),
    _e("bestellen", "verb", "to order",
       etymology_text="From Middle High German bestellen. Equivalent to be- + stellen.",
       etymology_templates=[
           {"name": "inh", "args": {"1": "de", "2": "gmh", "3": "bestellen"}, "expansion": "Middle High German bestellen"},
           {"name": "prefix", "args": {"1": "de", "2": "be", "3": "stellen"}, "expansion": "be- + stellen"}]),
    _e("vorstellen", "verb", "to introduce",
       etymology_templates=[{"name": "af", "args": {"1": "de", "2": "vor", "3": "stellen"}, "expansion": ""}]),
    _e("Bestellung", "noun", "order", etymology_text="From bestellen + -ung.",
       etymology_templates=[{"name": "suffix", "args": {"1": "de", "2": "bestellen", "3": "ung"}, "expansion": ""}],
       related=[{"word": "Aufstellung"}, {"word": "Lieferung"}]),
    {"word": "Stelle", "pos": "noun", "lang_code": "de", "senses": [{"glosses": ["place, spot"], "tags": ["feminine"]}]},
    _e("Herz", "noun", "heart",
       etymology_text="PIE word\n *ḱḗr\nEtymology tree\nProto-Germanic *hertô\nGerman Herz\n"
                      "From Middle High German hërze, from Old High German hërza.\nCognate with English heart.",
       etymology_templates=[
           {"name": "inh", "args": {"1": "de", "2": "gmh", "3": "hërze"}, "expansion": "Middle High German hërze"},
           {"name": "cog", "args": {"1": "en", "2": "heart"}, "expansion": "English heart"}]),
    _e("Universität", "noun", "university", etymology_text="Borrowed from Latin ūniversitās.",
       etymology_templates=[{"name": "bor+", "args": {"1": "de", "2": "la", "3": "ūniversitās"},
                             "expansion": "Borrowed from Latin ūniversitās"}]),
    _e("lösen", "verb", "to solve"),
    _e("Lösung", "noun", "solution"),     # no etymology: the app's own split
    _e("Haus", "noun", "house"),
]


@pytest.fixture
def settings(tmp_settings):
    lines = [json.dumps(e, ensure_ascii=False).encode() for e in ENTRIES]
    B.build(lines, L.db_path(tmp_settings, "de"), lang="de", source="test")
    return tmp_settings


def test_clean_etymology_drops_the_tree_block():
    text = B.clean_etymology(ENTRIES[5]["etymology_text"])
    assert text.startswith("From Middle High German hërze") and "Etymology tree" not in text
    assert "Proto-Germanic *hertô\n" not in text and text.endswith("English heart.")
    assert B.clean_etymology("vorstellen + -ung") == "vorstellen + -ung"


def test_etym_info_reads_the_templates():
    info = B.etym_info(ENTRIES[1])
    assert info["o"] == "gmh" and info["k"] == "inh" and info["p"] == ["be-", "stellen"]
    assert B.etym_info(ENTRIES[3])["p"] == ["bestellen", "-ung"]
    assert B.etym_info(ENTRIES[5])["en"] == ["heart"]
    uni = B.etym_info(ENTRIES[6])
    assert (uni["o"], uni["k"], uni["ch"]) == ("la", "bor", ["Latin ūniversitās"])
    assert B.etym_info(ENTRIES[0])["d"] == ["Stelle"]  # multi-word phrases left out


def test_breakdown_expands_the_base_and_explains_each_part(settings):
    o = E.origin(settings, "de", "Bestellung", "noun")
    assert o.available and o.found and o.gloss == "order"
    assert [(p.text, p.kind) for p in o.parts] == [("be-", "prefix"), ("stellen", "root"), ("-ung", "suffix")]
    be, root, ung = o.parts
    assert be.separable is False and be.meaning and root.meaning == "to put, to place"
    assert "feminine" in ung.makes
    assert (o.root, o.base) == ("stellen", "bestellen")
    assert o.source.group == "formed" and o.root_source.group == "germanic"
    assert o.pie_root == "*stel-"  # from the root


def test_family_comes_from_the_root(settings):
    o = E.origin(settings, "de", "Bestellung", "noun")
    words = [f.word for f in o.family]
    assert {"stellen", "bestellen", "vorstellen", "Stelle"} <= set(words) and "Bestellung" not in words
    assert words[0] == "stellen"
    stelle = next(f for f in o.family if f.word == "Stelle")
    assert stelle.article == "die" and stelle.gloss == "place, spot"
    # A merely related word without the stem (Lieferung) stays out.
    assert "Lieferung" not in words


def test_bare_prefix_and_source_labels(settings):
    vor = E.origin(settings, "de", "vorstellen", "verb")
    assert [(p.text, p.kind) for p in vor.parts] == [("vor-", "prefix"), ("stellen", "root")]
    herz = E.origin(settings, "de", "Herz", "noun")
    assert herz.source.group == "germanic" and herz.english == ["heart"] and herz.english_of == "Herz"
    assert any(link.label == "Etymonline" and link.url.endswith("/heart") for link in herz.links)
    uni = E.origin(settings, "de", "Universität", "noun")
    assert uni.source.group == "latin" and uni.source.label == "Borrowed from Latin"


def test_guessed_split_without_wiktionary_analysis(settings):
    o = E.origin(settings, "de", "Lösung", "noun")
    assert o.parts_guessed and [p.text for p in o.parts] == ["lösen", "-ung"] and o.root == "lösen"
    plain = E.origin(settings, "de", "Haus", "noun")
    assert not plain.found and not plain.parts
    assert [link.label for link in plain.links] == ["Your Daily German", "DWDS", "Wiktionary"]
    assert "yourdailygerman.com/?s=Haus" in plain.links[0].url and plain.links[1].url.endswith("/wb/Haus")


def test_affix_table_is_well_formed():
    table = E.affixes()
    assert len(table) >= 50
    for form, a in table.items():
        assert a.kind in ("prefix", "suffix", "interfix") and a.idea and a.does, form
        assert form.endswith("-") if a.kind == "prefix" else form.startswith("-"), form
        assert a.origin in ("germanic", "latin", "french", "greek"), form
    assert table["ver-"].separable is False and table["auf-"].separable is True
    assert table["über-"].separable == "both"


def test_old_index_without_etym_asks_for_a_redownload(tmp_settings):
    path = L.db_path(tmp_settings, "de")
    B.build([json.dumps(ENTRIES[-1]).encode()], path, lang="de")
    import sqlite3
    db = sqlite3.connect(path)
    db.execute("DELETE FROM meta WHERE key = 'etym'")
    db.commit()
    db.close()
    o = E.origin(tmp_settings, "de", "Haus")
    assert o is not None and not o.available and o.links
    assert L.lookup(tmp_settings, "de", "Haus").entries[0].word == "Haus"  # lookups still work


@pytest.fixture
def client(settings, monkeypatch):
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(settings)) as c:
        yield c


class FakeCodex:
    calls = 0
    last_model = "gpt-test"

    def __init__(self, settings):
        pass

    def generate_structured(self, prompt, schema, context=None):
        FakeCodex.calls += 1
        assert schema is ST.StoryDraft and "<dictionary>" in prompt
        assert "From bestellen + -ung." in prompt  # grounded in the Wiktionary text
        return ST.StoryDraft(title="Putting things in place", story="Picture a post …",
                             words=[ST.FamilyNote(word="bestellen", note="to put an order in place")],
                             hook="stellen puts things upright.", sources_note="history from Wiktionary")


def test_api_origin_and_story(client, monkeypatch):
    r = client.get("/api/look/origin", params={"lang": "de", "word": "Bestellung", "pos": "noun"}).json()
    assert r["root"] == "stellen" and not r["story"] and not r["story_cached"]
    assert client.get("/api/look/origin", params={"lang": "it", "word": "casa"}).status_code == 404

    monkeypatch.setattr("lingua_agent.ai.codex_provider.available", lambda s: True)
    monkeypatch.setattr("lingua_agent.ai.codex_provider.CodexProvider", FakeCodex)
    FakeCodex.calls = 0
    body = {"lang": "de", "word": "Bestellung", "pos": "noun", "gloss": "order"}
    assert client.post("/api/look/story", json=body).status_code == 503 and FakeCodex.calls == 0

    client.app.state.settings = replace(client.app.state.settings, feedback_provider="codex")
    assert client.get("/api/look/origin", params={"lang": "de", "word": "Bestellung", "pos": "noun"}).json()["story"]
    out = client.post("/api/look/story", json=body).json()
    assert out["title"] == "Putting things in place" and not out["cached"] and FakeCodex.calls == 1
    assert client.post("/api/look/story", json=body).json()["cached"] and FakeCodex.calls == 1
    # Guests can't ask, but a saved story is there for them to read.
    assert client.post("/api/look/story", json={**body, "word": "Herz"}, headers=GUEST).status_code == 503
    params = {"lang": "de", "word": "Bestellung", "pos": "noun"}
    assert client.get("/api/look/origin", params=params, headers=GUEST).json()["story_cached"]
    assert client.get("/api/look/story", params=params, headers=GUEST).json()["cached"]
    assert client.get("/api/look/story", params={**params, "word": "Herz"}).status_code == 404
