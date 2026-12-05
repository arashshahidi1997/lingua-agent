"""German Library stories (LIBDE): provenance, the API, German fill-the-gaps, female narration, Talk prompts."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import cloze, store
from lingua_agent.course.talk import chatbot_prompt, prompt_format_note

# Spellings the modernisation should have removed (1857/1811 forms).
OLD_SPELLINGS = re.compile(r"\b(gieng|fieng|daß|wußte|mußte|seyn|sey|Thür|Thaler|Noth|Muth|jezt|thun|that)\b")


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    monkeypatch.delenv("LINGUA_TALK", raising=False)
    return TestClient(build_app(Settings.load(cwd=tmp_path)))


def _course(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    return store.get_course(Settings.load(cwd=tmp_path), "de-en-b1")


def test_library_stories_are_complete(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    course = _course(tmp_path, monkeypatch)
    stories = [s for s in course.stories if s.id.startswith("de-lib-")]
    assert 6 <= len(stories) <= 10
    for st in stories:
        assert st.unit == "" and st.level and st.intro and st.difficulty and st.review == "pending", st.id
        assert st.source and st.source.licence.startswith("Public domain") and st.source.changes, st.id
        assert st.source.url.startswith("https://de.wikisource.org/"), st.id
        assert all(ln.gloss.strip() for ln in st.lines), st.id
        for ln in st.lines:
            assert len(ln.text) <= 1000, (st.id, ln.id)  # Piper's limit
            assert not OLD_SPELLINGS.search(ln.text), (st.id, ln.text)
            assert not re.search(r"\d", ln.text), (st.id, ln.text)  # numbers written out for the audio
    # Kerstin narrates some, Thorsten the others.
    assert {st.speakers["narrator"].voice for st in stories} == {"female", "male"}


def test_library_api(client: TestClient):
    listed = client.get("/api/stories", params={"target": "de"}).json()
    lib = [s for s in listed if s["id"].startswith("de-lib-")]
    assert lib and all(s["unlocked"] and s["level"] and s["intro"] for s in lib)
    assert lib[0]["id"] == "de-lib-suesser-brei"  # easiest first
    one = client.get("/api/stories/de-lib-vor-dem-gesetz").json()
    assert one["source"]["author"] == "Franz Kafka" and one["source"]["year"] == "1915"
    assert one["review"] == "pending"
    # Persian stories carry no Library fields.
    fa = client.get("/api/stories", params={"target": "fa"}).json()
    assert fa and all(s["level"] == "" and s["review"] is None for s in fa)


def test_german_cloze(client: TestClient):
    for focus, kinds in [("verbs", {"verb"}), ("prepositions", {"preposition"}),
                         ("vocab", {"article", "connector"}), ("mixed", {"verb", "preposition", "article", "connector"})]:
        z = client.get("/api/stories/de-lib-kluger-richter/cloze", params={"focus": focus, "seed": 2}).json()
        gaps = [p["gap"] for ln in z["lines"] for p in ln["parts"] if p["gap"]]
        assert gaps and {g["kind"] for g in gaps} <= kinds, focus
    right = {g["id"]: g["answer"].upper() for ln in z["lines"] for p in ln["parts"] if (g := p["gap"])}
    ok = client.post("/api/stories/de-lib-kluger-richter/cloze/check",
                     json={"answers": right, "seed": 2, "focus": "mixed"}).json()
    assert ok["score"] == 1.0
    assert cloze.check("über", "ueber") and cloze.check("weiß", "weiss") and not cloze.check("der", "die")
    # A preposition closing the clause is a separable particle ("hört … auf."), not a gap.
    assert cloze.kind_of_de("auf") == "preposition"
    course = store.get_course(Settings.load(), "de-en-b1")
    brei = course.story("de-lib-suesser-brei")
    for seed in range(5):
        z = cloze.build(course, brei, focus="prepositions", seed=seed)
        for ln in z.lines:
            for i, p in enumerate(ln.parts):
                if p.gap and i + 1 < len(ln.parts) and (ln.parts[i + 1].text or "").startswith((".", ",")):
                    pytest.fail(f"particle made a gap: {p.gap.answer}")


def test_tts_female_voice_falls_back_without_extra(client: TestClient):
    # No Piper voice in the scratch dir: both requests are refused the same way, no crash on `voice`.
    assert client.get("/api/tts", params={"lang": "de", "text": "Hallo", "voice": "female"}).status_code == 404


def test_german_talk_prompts(client: TestClient, tmp_path: Path):
    scen = client.get("/api/scenarios", params={"target": "de"}).json()
    ids = [s["id"] for s in scen]
    assert len(ids) >= 9 and ids.index("de-b1-sprechen-1b") < ids.index("de-b1-sprechen-2")
    r = client.get("/api/scenarios/de-b1-sprechen-2b/prompt").json()
    text = r["prompt"]
    assert "intermediate learner (B1)" in text and "beginner" not in text
    assert "transliteration" not in text.lower()
    assert "Task rules" in text and "My task card" in text and "Sport im Verein" in text
    assert "Ich bin der Meinung" in text and text.count("\n- ") < 40  # its own phrases, not every unit word
    assert "Words and phrases to practise" in text and "Better:" in text and "did I complete the task" in text
    assert "German only" in r["format_note"] and "transliteration" not in r["format_note"]
    voice = client.get("/api/scenarios/de-b1-sprechen-2b/prompt", params={"voice": True}).json()
    assert "by voice" in voice["prompt"] and "transliteration" not in voice["prompt"]
    # Persian prompts keep their three-line format.
    course = store.get_course(Settings.load(cwd=tmp_path), "fa-en-a1")
    fa = chatbot_prompt(course, course.scenarios[0])
    assert "I'm a beginner (A1)" in fa and "transliteration in Latin letters" in fa and "Words I know" in fa
    assert "transliteration" in prompt_format_note(course)
