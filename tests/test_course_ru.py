"""Russian A1 (ru-en-a1): the first units, stress marks, letter audio and the course on the API."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lingua_agent.api.main import build_app
from lingua_agent.config import Settings
from lingua_agent.course import exercises as X
from lingua_agent.course import store

COURSE_FILE = Path(store.__file__).parent / "data" / "ru-en-a1.yaml"
ACUTE = "́"
VOWELS = "аеёиоуыэюя"
# The letters of the first alphabet unit: the familiar five, the seven false friends and eight new shapes.
ALPHABET_1 = set("акмотвенрсухбгдзилпф")


@pytest.fixture(scope="module")
def course():
    return store._load_file(COURSE_FILE)


def _is_letter(text: str) -> bool:
    return re.fullmatch("[А-ЯЁ][а-яё]", text) is not None


def _russian_texts(course) -> list[str]:
    texts = [item.text for _, lesson in course.lessons() for item in lesson.items if not _is_letter(item.text)]
    for story in course.stories:
        texts += [story.title, *(line.text for line in story.lines)]
    for sc in course.scenarios:
        texts += [sc.title_target, sc.opener.text, *(p.text for p in sc.useful)]
    return texts


def _stress_problems(text: str) -> list[str]:
    """Words of two or more syllables need exactly one stress mark (ё counts as one); one-syllable words none."""
    bad = []
    for word in re.findall(r"[а-яё́]+", text.lower()):
        syllables = sum(ch in VOWELS for ch in word)
        marks = word.count(ACUTE) + word.count("ё")
        if (syllables >= 2 and marks != 1) or (syllables < 2 and word.count(ACUTE)):
            bad.append(word)
        if re.search(f"[^{VOWELS}]{ACUTE}", word) or word.startswith(ACUTE):
            bad.append(f"{word} (mark not on a vowel)")
    return bad


def test_course_header_and_units(course):
    assert course.id == "ru-en-a1" and course.target == "ru" and course.support == "en" and course.level == "A1"
    assert [u.id for u in course.units][:2] == ["ru-u1", "ru-u2"]
    for unit in course.units:
        assert unit.review == "pending" and unit.story and unit.scenario, unit.id
        assert course.story(unit.story).review == "pending" and course.scenario(unit.scenario).review == "pending"
        for lesson in unit.lessons:
            assert 6 <= len(lesson.items) <= 12, lesson.id
            assert all(item.tr for item in lesson.items), f"{lesson.id}: transliteration missing"


def test_every_word_is_stress_marked(course):
    problems = {t: p for t in _russian_texts(course) if (p := _stress_problems(t))}
    assert not problems


def test_transliteration_marks_stress_too(course):
    """tr carries an accent where the text does (máma), so the two agree on the stressed syllable."""
    for _, lesson in course.lessons():
        for item in lesson.items:
            if ACUTE in item.text:
                assert re.search("[áéíóúý]", item.tr), f"{item.id}: {item.tr}"


def test_letters_have_a_sound_to_play_and_no_word_order_tiles(course):
    unit = course.unit("ru-u1")
    letters = [i for lesson in unit.lessons for i in lesson.items if _is_letter(i.text)]
    assert len(letters) == 20
    assert {i.text[1] for i in letters} == ALPHABET_1
    assert all(i.say and len(i.say) <= 2 for i in letters)
    assert all(len(X.words(i.text)) == 1 for i in letters)  # "Аа", not "А а": no word-order exercise for a letter


def test_alphabet_unit_reads_only_its_letters(course):
    """The reading words and the story of the first alphabet unit use only the twenty letters it teaches."""
    unit = course.unit("ru-u1")
    texts = [i.text for lesson in unit.lessons for i in lesson.items]
    texts += [line.text for line in course.story(unit.story).lines]
    used = {ch for t in texts for ch in t.lower() if "а" <= ch <= "я" or ch == "ё"}
    assert used <= ALPHABET_1, sorted(used - ALPHABET_1)


def test_normalize_tr_ignores_stress_accents():
    assert X.normalize_tr("molokó") == X.normalize_tr("moloko") == "moloko"
    assert X.normalize_tr("salâm") == "salam"


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("LINGUA_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LINGUA_AI_PROVIDER", "mock")
    return TestClient(build_app(Settings.load(cwd=tmp_path)))


def test_russian_course_on_the_path(client: TestClient):
    courses = client.get("/api/courses", params={"target": "ru"}).json()
    assert [c["id"] for c in courses] == ["ru-en-a1"]
    course = client.get("/api/courses/ru-en-a1").json()
    assert [u["title"] for u in course["units"]][:2] == ["The alphabet I", "Hello"]
    assert course["next_lesson"]["lesson_id"] == "ru-u1-l1"

    session = client.get("/api/courses/ru-en-a1/lessons/ru-u1-l1/session").json()
    intro = next(ex for ex in session["exercises"] if ex["kind"] == "intro")
    assert intro["item"]["text"] == "Аа" and intro["item"]["say"] == "а"
    story = client.get("/api/stories/s-ru-u2-na-ty").json()
    assert story["speakers"]["anna"]["voice"] == "female" and story["lines"][0]["text"].startswith("Здра́вствуйте")
    quiz = client.get("/api/courses/ru-en-a1/units/ru-u2/quiz")
    assert quiz.status_code == 200 and quiz.json()["exercises"]
