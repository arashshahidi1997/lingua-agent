"""A drill from a news text: new words into Review, a few comprehension questions, cloze sentences.

Built by ChatGPT through Codex (the feedback provider), owner only, no local-model fallback, like the phrase
explainer. Cached next to the pasted text in `${data_dir}/news/dw/<episode>/drill.json`.

Cards go in through `add_cards_at_stage()`: STAGE (card stages exposed / passive / semi-active / active) was
not on main when this was written, so the stage is recorded as a tag and the function is the one place to
point at STAGE's add-at-stage API when the two meet.
"""

from __future__ import annotations

import json
import re
import time

from pydantic import BaseModel, Field

from ..config import Settings
from ..ids import short_hash
from ..models import Flashcard
from ..models.srs import CardDirection, CardType
from ..storage import JsonRepository
from . import dw

NEW_WORD_STAGE = "exposed"
WORDS = (8, 12)
QUESTIONS = (3, 5)
CLOZES = (3, 5)
GAP = "___"


class DrillUnavailable(RuntimeError):
    pass


class NewWord(BaseModel):
    lemma: str = Field(description="Dictionary form; nouns with their article ('die Wahl'), verbs as infinitive")
    meaning: str = Field(description="Short English meaning as used in the text")
    sentence: str = Field(description="The sentence from the text it appears in, copied exactly")


class Question(BaseModel):
    question: str = Field(description="A comprehension question in German")
    options: list[str] = Field(description="Three or four short German answer options")
    answer: int = Field(description="0-based index of the correct option")
    evidence: str = Field(description="The sentence from the text that answers it, copied exactly")


class Cloze(BaseModel):
    sentence: str = Field(description="A sentence from the text with one word or short chunk replaced by ___")
    answer: str = Field(description="The words that were removed, exactly as in the text")
    hint: str = Field(description="A short English hint: meaning or grammar of the gap")


class DrillDraft(BaseModel):
    words: list[NewWord]
    questions: list[Question]
    cloze: list[Cloze]


class AddedCard(BaseModel):
    id: str
    lemma: str
    created: bool


class Drill(DrillDraft):
    episode_id: str
    cards: list[AddedCard] = []
    provider: str
    model: str | None = None
    latency_seconds: float = 0
    cached: bool = False


def available(settings: Settings, owner: bool) -> bool:
    if not owner or settings.feedback_provider != "codex":
        return False
    from ..ai.codex_provider import available as codex_available
    return codex_available(settings)


def prompt(reading: dw.Reading) -> str:
    text = "\n\n".join(reading.paragraphs)
    return f"""Build a short study drill for an adult learner of German preparing for the Goethe-Zertifikat B1
(support language English) from today's slow-spoken news text below.

<learner_text>
{reading.episode.title}

{text}
</learner_text>

Return:
- words: {WORDS[0]}-{WORDS[1]} useful words or fixed phrases from the text that a B1 learner probably doesn't
  know yet but will meet again (no names, no numbers, nothing below A2). lemma = dictionary form (nouns with
  der/die/das, verbs as infinitive, reflexive with sich, separable verbs plain); meaning = short English
  meaning as used here; sentence = the sentence from the text, copied exactly.
- questions: {QUESTIONS[0]}-{QUESTIONS[1]} multiple-choice comprehension questions in plain B1 German, one per news
  item where possible, each with 3-4 short options, exactly one correct (answer = its 0-based index), and
  evidence = the sentence that answers it, copied exactly.
- cloze: {CLOZES[0]}-{CLOZES[1]} sentences copied from the text with one word or short chunk replaced by {GAP}
  (prefer B1 grammar: verb position, case endings, prepositions, connectors, and the new words); answer =
  the removed words exactly; hint = a short English hint."""


def _clean(draft: DrillDraft) -> DrillDraft:
    words, seen = [], set()
    for w in draft.words:
        key = w.lemma.casefold().strip()
        if key and w.meaning.strip() and key not in seen:
            seen.add(key)
            words.append(w)
    questions = [q for q in draft.questions
                 if q.question.strip() and 2 <= len(q.options) <= 5 and 0 <= q.answer < len(q.options)]
    cloze = [c for c in draft.cloze if c.sentence.count(GAP) == 1 and c.answer.strip()]
    if len(words) < 3 or not questions or not cloze:
        raise DrillUnavailable("ChatGPT’s drill came back incomplete; try again.")
    return DrillDraft(words=words[:WORDS[1]], questions=questions[:QUESTIONS[1]], cloze=cloze[:CLOZES[1]])


def news_card_id(lang: str, lemma: str) -> str:
    return f"card_news_{short_hash(lang, lemma.casefold().strip(), length=14)}"


def add_cards_at_stage(settings: Settings, words: list[NewWord], *, stage: str = NEW_WORD_STAGE,
                       lang: str = "de", support: str = "en", source: str = "") -> list[AddedCard]:
    """Add the words to the learner's Review cards at `stage`.

    The single seam for STAGE: replace the body with STAGE's add-at-stage call when it lands; until then the
    stage is kept as a `stage:<name>` tag on a plain recognition card. A word already carded (from an
    earlier drill) gets the new sentence as an example instead of a second card.
    """
    repo = JsonRepository(settings.data_dir, "flashcards", Flashcard)
    out = []
    for w in words:
        cid = news_card_id(lang, w.lemma)
        sentence = re.sub(r"\s+", " ", w.sentence).strip()
        card = repo.get(cid)
        if card is not None:
            if sentence and sentence not in card.examples:
                card.examples = [sentence, *card.examples][:3]
                repo.save(card)
            out.append(AddedCard(id=cid, lemma=w.lemma, created=False))
            continue
        repo.save(Flashcard(
            id=cid, front=w.lemma.strip(), back=w.meaning.strip(), target_text=w.lemma.strip(),
            source_language=support, target_language=lang, direction=CardDirection.RECOGNITION,
            card_type=CardType.VOCAB, examples=[sentence] if sentence else [],
            tags=["news", f"news:{source}" if source else "news:dw", f"stage:{stage}"]))
        out.append(AddedCard(id=cid, lemma=w.lemma, created=True))
    return out


def _path(settings: Settings, episode_id: str):
    return dw.reading_path(settings, episode_id).with_name("drill.json")


def load(settings: Settings, episode_id: str) -> Drill | None:
    path = _path(settings, episode_id)
    if not path.exists():
        return None
    try:
        return Drill.model_validate_json(path.read_text("utf-8")).model_copy(update={"cached": True})
    except ValueError:
        return None


def build(settings: Settings, owner: bool, episode_id: str) -> Drill:
    reading = dw.load_reading(settings, episode_id)
    if reading is None:
        raise ValueError("Paste the episode’s text first.")
    cached = load(settings, episode_id)
    if cached is not None:
        return cached
    if not available(settings, owner):
        raise DrillUnavailable("The drill needs ChatGPT through Codex, which isn’t set up here.")
    from ..ai.codex_provider import CodexProvider
    started = time.monotonic()
    try:
        provider = CodexProvider(settings)
        draft = _clean(provider.generate_structured(prompt(reading), DrillDraft))
    except DrillUnavailable:
        raise
    except Exception as exc:  # noqa: BLE001 - any failure: a short message, no fallback model
        raise DrillUnavailable(f"ChatGPT couldn’t build the drill just now ({str(exc)[:120]}).") from exc
    cards = add_cards_at_stage(settings, draft.words, source="dw")
    drill = Drill(**draft.model_dump(), episode_id=episode_id, cards=cards, provider="ChatGPT (Codex)",
                  model=provider.last_model, latency_seconds=round(time.monotonic() - started, 1))
    path = _path(settings, episode_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(drill.model_dump(), ensure_ascii=False, indent=1), encoding="utf-8")
    return drill
