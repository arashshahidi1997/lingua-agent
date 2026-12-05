"""Vocabulary stages: exposed → passive → semi-active → active (srs/stages.py, api/stage_routes.py)."""

from dataclasses import replace
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.models import Flashcard
from lingua_agent.models.base import utcnow
from lingua_agent.models.srs import CardDirection, CardType, ReviewEvent
from lingua_agent.srs import stages
from lingua_agent.srs import use_it as U
from lingua_agent.storage import JsonRepository

GUEST = {"Tailscale-User-Login": "guest@example.test"}


def _repo(s):
    return JsonRepository(s.data_dir, "flashcards", Flashcard)


def _course_card(s, cid="card_c1", text="کتاب", gloss="book", reps=0, target="fa", course="fa-en-a1"):
    card = Flashcard(id=cid, front=gloss, back=f"{text} · ketâb", target_text=text, target_tr="ketâb",
                     source_language="en", target_language=target, direction=CardDirection.PRODUCTION,
                     card_type=CardType.VOCAB, repetitions=reps, tags=[f"course:{course}", "learned"])
    return _repo(s).save(card)


@pytest.fixture
def client(tmp_settings, monkeypatch):
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(tmp_settings)) as c:
        yield c


def _settings(client):
    return client.app.state.settings


# ---- migration --------------------------------------------------------------------------

def test_migration_keeps_old_cards_working(tmp_settings):
    """Cards from before stages: reading-help cards start exposed, course cards passive (or semi-active)."""
    _course_card(tmp_settings, "card_new")
    _course_card(tmp_settings, "card_old", reps=3)
    look, _ = stages.add_word_card(tmp_settings, lang="de", support="en", text="anfangen", meaning="to begin")
    raw = _repo(tmp_settings).get(look)
    raw.step = None  # as LOOK made it
    _repo(tmp_settings).save(raw)

    cards = {c.id: c for c in _repo(tmp_settings).list()}
    assert stages.stage_of(cards["card_new"]) == "passive" and stages.drill_for(cards["card_new"]) == "recall"
    assert stages.stage_of(cards["card_old"]) == "semi-active"
    assert stages.stage_of(cards[look]) == "exposed" and stages.drill_for(cards[look]) == "recognise"
    # Persian has no sentence bank: a semi-active Persian card keeps being asked as recall.
    assert stages.drill_for(cards["card_old"]) == "recall"

    moved = stages.migrate(tmp_settings)
    assert moved == {"exposed": 1, "passive": 1, "semi-active": 1, "active": 0}
    assert all(c.step for c in _repo(tmp_settings).list())
    assert stages.migrate(tmp_settings) == dict.fromkeys(stages.STAGES, 0)


# ---- the rules --------------------------------------------------------------------------

def _german(s, text="sich beschweren", meaning="to complain", stage="exposed"):
    cid, _ = stages.add_word_card(s, lang="de", support="en", text=text, meaning=meaning,
                                  sentence="Er hat sich gestern beschwert.", stage=stage, source="news")
    return _repo(s).get(cid)


def test_promotion_one_step_per_good_answer(tmp_settings):
    card = _german(tmp_settings)
    path = []
    for _ in range(3):
        drill = stages.drill_for(card)
        before, after = stages.apply_answer(card, drill, 4)
        path.append((drill, stages.STAGE_OF_STEP[after]))
    assert path == [("recognise", "passive"), ("recall", "semi-active"), ("cloze", "semi-active")]
    assert stages.step_of(card) == "used"
    # Hard changes nothing; Again on the next drill only reschedules.
    rec = _german(tmp_settings, text="vergleichen", meaning="to compare", stage="passive")
    assert stages.apply_answer(rec, "recall", 3) == ("recognised", "recognised")
    assert stages.apply_answer(rec, "recall", 1) == ("recognised", "recognised")
    # Again on something it had shown: one step down, never below seen.
    assert stages.apply_answer(rec, "recognise", 1) == ("recognised", "seen")
    assert stages.apply_answer(rec, "recognise", 1) == ("seen", "seen")


def test_promotion_caps_the_interval(tmp_settings):
    card = _german(tmp_settings, stage="passive")
    card.interval, card.due_at = 20, utcnow() + timedelta(days=20)
    stages.apply_answer(card, "recall", 5)
    assert card.interval == stages.PROMOTED_INTERVAL_DAYS
    assert card.due_at <= utcnow() + timedelta(days=stages.PROMOTED_INTERVAL_DAYS, minutes=1)


def test_use_it_makes_active_and_demotion_steps_back(tmp_settings):
    card = _german(tmp_settings, stage="semi-active")
    assert stages.promote_use(card, False) == ("recalled", "recalled")
    assert stages.promote_use(card, True) == ("recalled", "produced")
    assert stages.stage_of(card) == "active"
    assert stages.drill_for(card) in ("cloze", "recall")
    assert stages.apply_answer(card, "recall", 1) == ("produced", "used")
    # Not before recall: an exposed word cannot jump to active.
    early = _german(tmp_settings, text="zuverlässig", meaning="reliable")
    assert stages.promote_use(early, True) == ("seen", "seen")


def test_cloze_uses_a_fresh_authored_sentence(tmp_settings):
    card = _german(tmp_settings, stage="semi-active")
    assert stages.drill_for(card) == "cloze"
    cz = stages.cloze_for(card)
    assert cz and cz["answer"] in ("beschwert", "beschweren") and cz["source"] == "authored"
    assert cz["review"] == "pending" and cz["translation"]
    # The sentence the word was read in is never the cloze.
    card.examples = ["Herr Krause hat sich beim Vermieter über die kaputte Heizung beschwert."]
    texts = [c.text for c in stages.contexts_for(card)]
    assert len(texts) == 1 and "Kellner" in texts[0]
    assert stages.word_key("sich kümmern um") == "kümmern um"
    assert stages.word_key("die Ausbildung") == "ausbildung"
    assert stages.word_key("festhalten + Akk.") == "festhalten"


def test_bank_is_well_formed():
    bank = stages._bank("de")
    assert len({k for k in bank if " " not in k}) >= 35
    for ctx in bank.values():
        for c in ctx:
            assert c.text.count("{") == 1 and c.translation and c.review == "pending"


# ---- adding (NEWS) and counts (STATS) ------------------------------------------------------

def test_add_card_at_stage_and_counts(client):
    s = _settings(client)
    _course_card(s, "card_de1", text="die Wohnung", gloss="flat", target="de", course="de-en-b1")
    body = {"lang": "de", "text": "die Ausbildung", "meaning": "training", "sentence": "Sie macht eine Ausbildung.",
            "source": "news"}
    first = client.post("/api/cards", json=body).json()
    assert first["created"] and first["stage"] == "exposed"
    # The same word from reading help is the same card; it never goes down.
    look = client.post("/api/look/cards", json={"kind": "word", "lang": "de", "text": "die Ausbildung",
                                                "meaning": "training", "sentence": "Die Ausbildung dauert."}).json()
    assert look["id"] == first["id"] and not look["created"]
    up = client.post("/api/cards", json={**body, "stage": "semi-active"}).json()
    assert up["stage"] == "semi-active"
    assert client.post("/api/cards", json={**body, "stage": "exposed"}).json()["stage"] == "semi-active"
    card = _repo(s).get(first["id"])
    assert {"src:news", "look"} <= set(card.tags) and len(card.examples) == 2
    assert client.post("/api/cards", json={**body, "stage": "fluent"}).status_code == 422

    out = client.get("/api/cards/stages", params={"target": "de"}).json()
    assert out["total"] == {"exposed": 0, "passive": 1, "semi-active": 1, "active": 0}
    assert out["due"]["semi-active"] == 1
    assert out["by_source"]["src:news"]["semi-active"] == 1
    assert out["by_source"]["course:de-en-b1"]["passive"] == 1
    other = client.get("/api/cards/stages", params={"target": "de", "course": "other"}).json()
    assert other["total"]["passive"] == 0 and other["total"]["semi-active"] == 1  # course-less cards count
    assert stages.stage_counts(s, "fa")["total"] == dict.fromkeys(stages.STAGES, 0)


def test_due_by_stage_and_review_moves_stage(client):
    s = _settings(client)
    cid = client.post("/api/cards", json={"lang": "de", "text": "verschieben", "meaning": "to postpone"}).json()["id"]
    _course_card(s)
    due = client.get("/api/cards/due", params={"target": "de", "stage": "exposed"}).json()
    assert [c["id"] for c in due] == [cid]
    c = due[0]
    assert c["drill"] == "recognise" and c["target"] == "verschieben" and c["meaning"] == "to postpone"
    assert client.get("/api/cards/due", params={"stage": "nope"}).status_code == 422
    fa = client.get("/api/cards/due", params={"target": "fa"}).json()[0]
    assert fa["stage"] == "passive" and fa["drill"] == "recall" and fa["target"] == "کتاب" and fa["meaning"] == "book"

    r = client.post(f"/api/cards/{cid}/review", json={"rating": 4, "drill": "recognise", "event_id": "e1"}).json()
    assert r["stage_before"] == "exposed" and r["stage_after"] == "passive"
    assert r["card"]["drill"] == "recall"
    r = client.post(f"/api/cards/{cid}/review", json={"rating": 5, "drill": "recall"}).json()
    assert r["stage_after"] == "semi-active" and r["card"]["drill"] == "cloze"
    assert r["card"]["cloze"]["answer"] in ("verschieben", "verschoben")
    # An offline replay (no drill, as old clients queue it) does not move it twice.
    again = client.post(f"/api/cards/{cid}/review", json={"rating": 4, "event_id": "e1"}).json()
    assert again["card"]["stage"] == "semi-active"
    events = JsonRepository(s.data_dir, "reviews", ReviewEvent).list()
    assert {(e.drill, e.step_before, e.step_after) for e in events} == {
        ("recognise", "seen", "recognised"), ("recall", "recognised", "recalled")}


# ---- use it -----------------------------------------------------------------------------

class FakeCodex:
    calls: list[str] = []
    verdict = "good"
    last_model = "gpt-test"

    def __init__(self, settings, **kw):
        pass

    def generate_structured(self, prompt, schema, context=None):
        FakeCodex.calls.append(schema.__name__)
        if schema is U.UseItDraft:
            assert "<learner_sentence>" in prompt and "verschieben" in prompt
            return U.UseItDraft(uses_word=True, verdict=FakeCodex.verdict, corrected="Wir verschieben das Fest.",
                                feedback="Good: the verb is in second position.")
        return U.ContextDraft(sentences=[
            U.ClozeSentence(text="Wir wollen im Mai {umziehen}.", translation="We want to move in May."),
            U.ClozeSentence(text="Kein Wort zum Füllen.", translation="No gap."),
        ])


def test_use_it_self_check_without_model(client):
    s = _settings(client)
    assert client.get("/api/stages/use-it", params={"target": "de"}).json()["card"] is None
    cid = client.post("/api/cards", json={"lang": "de", "text": "verschieben", "meaning": "to postpone",
                                          "stage": "semi-active"}).json()["id"]
    task = client.get("/api/stages/use-it", params={"target": "de"}).json()
    assert task["card"]["id"] == cid and task["checker"] == "self" and task["candidates"] == 1
    assert any("verb" in x for x in task["checklist"]) and task["example"]["source"] == "authored"
    body = {"sentence": "Wir verschieben das Treffen."}
    assert client.post(f"/api/stages/use-it/{cid}", json=body).status_code == 503
    out = client.post(f"/api/stages/use-it/{cid}/self", json={**body, "ok": True}).json()
    assert out["accepted"] and out["checker"] == "self" and out["stage_after"] == "active"
    # One a day: today's word is shown as done.
    task = client.get("/api/stages/use-it", params={"target": "de"}).json()
    assert task["card"] is None and task["done"]["id"] == cid
    assert _repo(s).get(cid).step == "produced"


def test_use_it_model_owner_only(client, monkeypatch):
    monkeypatch.setattr("lingua_agent.ai.codex_provider.available", lambda s: True)
    monkeypatch.setattr("lingua_agent.ai.codex_provider.CodexProvider", FakeCodex)
    client.app.state.settings = replace(_settings(client), feedback_provider="codex")
    FakeCodex.calls, FakeCodex.verdict = [], "almost"
    cid = client.post("/api/cards", json={"lang": "de", "text": "verschieben", "meaning": "to postpone",
                                          "stage": "semi-active"}).json()["id"]
    assert client.get("/api/stages/use-it", params={"target": "de"}).json()["checker"] == "model"
    assert client.get("/api/stages/use-it", params={"target": "de"}, headers=GUEST).json()["checker"] == "self"
    body = {"sentence": "Wir verschiebt das Fest."}
    gid = client.post("/api/cards", json={"lang": "de", "text": "verschieben", "meaning": "to postpone",
                                          "stage": "semi-active"}, headers=GUEST).json()["id"]
    assert client.post(f"/api/stages/use-it/{gid}", json=body, headers=GUEST).status_code == 503  # guests: no Codex
    out = client.post(f"/api/stages/use-it/{cid}", json=body).json()
    assert not out["accepted"] and out["verdict"] == "almost" and out["stage_after"] == "semi-active"
    assert out["provider"] == "ChatGPT (Codex)" and out["corrected"]
    FakeCodex.verdict = "good"
    assert client.post(f"/api/stages/use-it/{cid}", json={"sentence": "Wir verschieben das Fest."}).json()["accepted"]


def test_promotion_to_recalled_fetches_fresh_sentences(client, monkeypatch):
    monkeypatch.setattr("lingua_agent.ai.codex_provider.available", lambda s: True)
    monkeypatch.setattr("lingua_agent.ai.codex_provider.CodexProvider", FakeCodex)
    client.app.state.settings = replace(_settings(client), feedback_provider="codex")
    FakeCodex.calls = []
    cid = client.post("/api/cards", json={"lang": "de", "text": "umziehen", "meaning": "to move house",
                                          "stage": "passive"}).json()["id"]
    r = client.post(f"/api/cards/{cid}/review", json={"rating": 4, "drill": "recall"}).json()
    assert r["stage_after"] == "semi-active"
    assert FakeCodex.calls == ["ContextDraft"]
    card = _repo(_settings(client)).get(cid)
    assert [c.text for c in card.contexts] == ["Wir wollen im Mai {umziehen}."]
    assert card.contexts[0].source == "model" and card.contexts[0].review == "pending"
