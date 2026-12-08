"""Stats (STATS): stages by source, the vocabulary estimate and strength per skill."""

from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.course import exam, store
from lingua_agent.course.models import CourseProgress
from lingua_agent.course.talk import TalkMessage, TalkSession, TalkTurn
from lingua_agent.models import Flashcard
from lingua_agent.models.base import utcnow
from lingua_agent.models.srs import CardDirection, CardType, ReviewEvent
from lingua_agent.srs import stages
from lingua_agent.stats import skills as K
from lingua_agent.stats import vocab as V
from lingua_agent.storage import JsonRepository


@pytest.fixture
def client(tmp_settings, monkeypatch):
    monkeypatch.setenv("LINGUA_OWNER_LOGINS", "")
    with TestClient(build_app(tmp_settings)) as c:
        yield c


def _s(client):
    return client.app.state.settings


def _card(s, cid, text, *, step="recognised", tags=("course:de-en-b1",), lang="de"):
    card = Flashcard(id=cid, front="meaning", back=text, target_text=text, source_language="en",
                     target_language=lang, direction=CardDirection.PRODUCTION, card_type=CardType.VOCAB,
                     tags=list(tags), step=step)
    JsonRepository(s.data_dir, "flashcards", Flashcard).save(card)
    return card


# ---- the frequency list -----------------------------------------------------------------

def test_frequency_list_is_lemmas_with_licence():
    words = V.freq_list("de")
    assert len(words) == 10_000 and words[0].rank == 1
    top = {w.word for w in words[:300]}
    assert {"ich", "haben", "gehen", "Haus", "Zeit", "Frau"} <= top
    assert "Habe" not in top and "habe" not in top   # forms go to their lemma
    head = (V.DATA / "de.tsv").read_text("utf-8").splitlines()[:5]
    assert any("CC BY-SA 4.0" in line for line in head)


def test_pseudo_words_are_not_in_the_list():
    fake = V.pseudo_words("de")
    assert len(fake) >= V.PSEUDO
    real = {w.word.casefold() for w in V.freq_list("de")}
    assert not {f.casefold() for f in fake} & real


def test_card_keys_strip_articles_and_prepositions():
    assert V.card_keys("die Wohnung") == {"wohnung"}
    assert "kümmern" in V.card_keys("sich kümmern um")


# ---- the estimate --------------------------------------------------------------------------

def test_without_a_check_the_estimate_is_a_floor_from_cards(client):
    s = _s(client)
    _card(s, "c1", "die Zeit")
    _card(s, "c2", "das Haus")
    _card(s, "c3", "die Frau", step="seen")   # exposed only: not counted as known
    e = V.estimate(s, "de", "de-en-b1")
    assert e.available and e.cards_known == 2 and e.estimate is None
    assert "at least 2" in e.note
    assert e.bands[0].cards == 2


def _answer_check(s, *, real_yes_upto: int, fake_yes: int):
    items = V.make_check(s, "de", seed=1)
    rank = {w.word: w.rank for w in V.freq_list("de")}
    fake = set(V.pseudo_words("de"))
    answers, fy = [], 0
    for it in items:
        if it.word in fake:
            answers.append(V.CheckAnswer(word=it.word, yes=fy < fake_yes))
            fy += 1
        else:
            answers.append(V.CheckAnswer(word=it.word, yes=rank[it.word] <= real_yes_upto))
    return items, answers


def test_check_samples_every_band_and_pseudo_words(client):
    s = _s(client)
    items = V.make_check(s, "de", seed=3)
    fake = set(V.pseudo_words("de"))
    assert len(items) == V.PER_BAND * len(V.BANDS) + V.PSEUDO
    assert sum(i.word in fake for i in items) == V.PSEUDO
    ranks = {w.word: w.rank for w in V.freq_list("de")}
    bands = [V.band_of(ranks[i.word]) for i in items if i.word not in fake]
    assert all(bands.count(b) == V.PER_BAND for b in range(len(V.BANDS)))


def test_estimate_with_a_check_corrects_for_guessing(client):
    s = _s(client)
    _, answers = _answer_check(s, real_yes_upto=3000, fake_yes=0)
    V.record_check(s, "de", answers)
    e = V.estimate(s, "de")
    assert e.estimate == 3000 and e.low is not None and e.high is not None and e.low <= 3000 <= e.high
    # A band known in part (about half of 1001–2000): a yes to 3 of the 12 made-up words lowers its share,
    # and the range widens.
    _, answers = _answer_check(s, real_yes_upto=1500, fake_yes=0)
    V.record_check(s, "de", answers)
    a = V.estimate(s, "de")
    _, answers = _answer_check(s, real_yes_upto=1500, fake_yes=3)
    V.record_check(s, "de", answers)
    b = V.estimate(s, "de")
    assert b.false_alarms == 3 and a.estimate is not None and b.estimate is not None
    assert b.estimate < a.estimate and b.bands[1].known_share < a.bands[1].known_share
    assert (b.high or 0) - (b.low or 0) > (a.high or 0) - (a.low or 0)


def test_too_much_guessing_is_not_scored(client):
    s = _s(client)
    _, answers = _answer_check(s, real_yes_upto=10_000, fake_yes=8)
    V.record_check(s, "de", answers)
    e = V.estimate(s, "de")
    assert e.guessing and e.estimate is None and "made-up" in e.note


def test_check_api_round_trip(client):
    r = client.get("/api/stats/vocab-check", params={"target": "de"})
    assert r.status_code == 200
    items = r.json()["items"]
    body = {"answers": [{"word": i["word"], "yes": True} for i in items[:40]]
            + [{"word": "Quatschwortxyz", "yes": True}]}   # unknown words are ignored
    r = client.post("/api/stats/vocab-check", params={"target": "de"}, json=body)
    assert r.status_code == 200, r.text
    assert r.json()["checked_at"] is not None
    assert client.post("/api/stats/vocab-check", params={"target": "de"}, json={"answers": []}).status_code == 422
    assert client.get("/api/stats/vocab-check", params={"target": "fa"}).status_code == 404


# ---- stages by source ----------------------------------------------------------------------

def test_stats_stages_by_source_include_talk_and_phrases(client):
    s = _s(client)
    _card(s, "c1", "die Zeit")
    _card(s, "c2", "der Termin", tags=("course:talk-de", "talk"))
    _card(s, "c3", "Ich bin der Meinung", tags=("phrase", "phrase:meinung"))
    stages.add_word_card(s, lang="de", support="en", text="die Ausbildung", meaning="training", source="news")
    r = client.get("/api/stats", params={"target": "de", "support": "en"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["course"]["id"] == "de-en-b1" and out["course"]["exam"]
    labels = {row["source"]: row["label"] for row in out["stages"]["sources"]}
    assert labels["talk"] == "Talk" and labels["phrases"] == "Redemittel" and labels["src:news"] == "News"
    assert labels["course:de-en-b1"].startswith("Course")
    assert out["stages"]["total"]["passive"] == 3 and out["stages"]["total"]["exposed"] == 1


def test_persian_stats_work_without_an_estimate(client):
    s = _s(client)
    _card(s, "f1", "کتاب", tags=("course:fa-en-a1",), lang="fa")
    r = client.get("/api/stats", params={"target": "fa", "support": "en"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["vocab"]["available"] is False
    assert out["skills"]["pass_mark"] is None
    assert out["stages"]["total"]["passive"] == 1


# ---- skills -----------------------------------------------------------------------------------

def _course(s, cid="de-en-b1"):
    return next(c for c in store.load_courses(s) if c.id == cid)


def test_skills_say_too_little_data_when_empty(client):
    out = K.skill_stats(_s(client), _course(_s(client)))
    assert out.pass_mark == 0.6
    assert [x.skill for x in out.skills] == ["lesen", "hoeren", "schreiben", "sprechen", "grammatik", "wortschatz"]
    assert all(x.score is None and not x.enough and x.note for x in out.skills)


def test_skills_from_exam_lab_talk_and_reviews(client):
    s = _s(client)
    course = _course(s)
    reading = next(a for a in course.exam if a.kind != "drill" and any(
        set(q.skills) & {"gist", "detail", "matching", "stance"} for sec in a.sections for q in sec.questions))
    items = []
    for sec in reading.sections:
        for i, q in enumerate(sec.questions):
            items.append(exam.ItemResult(section_id=sec.id, question_id=q.id, skills=q.skills, selected="x",
                                         answer=q.answer, correct=i % 2 == 0, evidence="", explanation=""))
    prog = exam.Progress(attempts=[exam.Attempt(id=uuid4(), activity_id=reading.id, version=1, elapsed_seconds=60,
                                                pacing_seconds=None, items=items)])
    store.save_exam_progress(s, course.id, prog)

    cp = CourseProgress(course_id=course.id)
    store.record(cp.grammar, "g-connectors", 0.5, 10)
    store.record(cp.grammar, "g-connectors", 0.9, 10)
    store.save_progress(s, cp)
    assert len(cp.grammar["g-connectors"].history) == 2

    def turn(correction=None):
        return TalkMessage(role="assistant", content="…", turn=TalkTurn(text="…", correction=correction))
    msgs = []
    for i in range(12):
        msgs += [TalkMessage(role="user", content="Hallo"), turn("Fix" if i < 3 else None)]
    talk = JsonRepository(s.data_dir, "talk", TalkSession)
    # An exam course counts assessed Sprechen tasks (SPRECH), not the turns-without-a-correction proxy.
    talk.save(TalkSession(id="t1", course_id=course.id, target="de", support="en", messages=msgs))
    for i, score in enumerate((0.7, 0.8)):
        talk.save(TalkSession(id=f"t{i + 2}", course_id=course.id, scenario_id="de-b1-sprechen-1", target="de",
                              support="en", messages=msgs[:8], ended=True,
                              summary={"completed": True, "assessment": {"score": score}}))
    card = _card(s, "c1", "die Zeit")
    now = utcnow()
    for i in range(40):
        JsonRepository(s.data_dir, "reviews", ReviewEvent).save(ReviewEvent(
            id=f"r{i}", card_id=card.id, rating=4 if i % 4 else 1, reviewed_at=now - timedelta(days=i % 3),
            interval_before=0, interval_after=1, ease_before=2.5, ease_after=2.5,
            repetitions_before=0, repetitions_after=1))

    out = {x.skill: x for x in K.skill_stats(s, course).skills}
    lesen = out["lesen"]
    assert lesen.score is not None and lesen.exam_score == lesen.score and lesen.exam_n > 0
    lab = next(x for x in out["grammatik"].sources if x.source == "grammar")
    assert lab.score == pytest.approx(0.7) and lab.n == 20 and out["grammatik"].enough
    assert out["sprechen"].score == pytest.approx(0.75) and out["sprechen"].enough
    assert [x.source for x in out["sprechen"].sources] == ["speaking"] and out["sprechen"].exam_score is None
    assert out["wortschatz"].score == pytest.approx(0.75) and out["wortschatz"].enough
    assert out["wortschatz"].trend and out["hoeren"].score is None
    assert out["schreiben"].note.startswith("No self-reviewed")


def test_old_records_without_history_still_count(client):
    s = _s(client)
    cp = CourseProgress.model_validate({"course_id": "de-en-b1", "grammar": {
        "g-connectors": {"best_score": 0.8, "attempts": 2, "completed_at": utcnow().isoformat()}}})
    store.save_progress(s, cp)
    out = {x.skill: x for x in K.skill_stats(s, _course(s)).skills}
    assert out["grammatik"].score == pytest.approx(0.8)
