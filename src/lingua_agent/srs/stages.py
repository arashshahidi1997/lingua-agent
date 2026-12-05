"""Vocabulary stages: from passive exposure to active use.

Arash's four stages (2026-12-05) and the five steps behind them. A card's `step` is the highest step it has
shown; the drill Review asks is the one that would show the next step.

    stage         step         shown by                                  next drill
    exposed       seen         met in reading or listening               recognise (German → English)
    passive       recognised   recognise answered Good/Easy              recall (English → German)
    semi-active   recalled     recall answered Good/Easy                 cloze in a fresh sentence
    semi-active   used         cloze answered Good/Easy                  "use it": write a sentence (Today)
    active        produced     "use it" accepted (ChatGPT or self-check) maintenance: recall / cloze in turn

Promotion: Good or Easy on the card's next drill moves it one step up. Hard changes nothing.
Demotion: Again on a drill the card had already passed (a maintenance check) moves it one step down; Again
on the next drill only reschedules it (it can still do what it showed before). Never below `seen`.

Scheduling: one SM-2 schedule per card, not one per stage (docs/decisions.md D14). On a promotion the
interval is capped at PROMOTED_INTERVAL_DAYS so the harder drill comes back soon.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Literal

import yaml

from ..config import Settings
from ..ids import short_hash
from ..models.base import utcnow
from ..models.srs import CardDirection, CardType, ClozeContext, Flashcard
from ..storage import JsonRepository

STEPS: tuple[str, ...] = ("seen", "recognised", "recalled", "used", "produced")
STAGES: tuple[str, ...] = ("exposed", "passive", "semi-active", "active")
Stage = Literal["exposed", "passive", "semi-active", "active"]
Drill = Literal["recognise", "recall", "cloze", "use"]
DRILLS: tuple[str, ...] = ("recognise", "recall", "cloze", "use")

STAGE_OF_STEP = {"seen": "exposed", "recognised": "passive", "recalled": "semi-active",
                 "used": "semi-active", "produced": "active"}
# Adding a card at a stage puts it on that stage's first step.
ENTRY_STEP = {"exposed": "seen", "passive": "recognised", "semi-active": "recalled", "active": "produced"}
# The step a drill shows when it is passed.
DRILL_SHOWS = {"recognise": "recognised", "recall": "recalled", "cloze": "used", "use": "produced"}
NEXT_DRILL = {"seen": "recognise", "recognised": "recall", "recalled": "cloze", "used": "use"}

PROMOTED_INTERVAL_DAYS = 3
MAX_EXAMPLES = 3
DATA = Path(__file__).resolve().parent.parent / "course" / "data" / "stage"


# ---- the card's step ------------------------------------------------------------------

def derive_step(card: Flashcard) -> str:
    """The step of a card made before stages existed (the migration rule).

    Reading-help cards (German first) are `seen` until answered once, then `recognised`. Course, Talk and
    own-text cards (English first) were taught in a lesson before they became cards, so they start at
    `recognised` (their drill stays recall, as before) and count as `recalled` after two correct recalls in a row.
    """
    if card.direction == CardDirection.RECOGNITION:
        return "recognised" if card.repetitions >= 1 else "seen"
    return "recalled" if card.repetitions >= 2 else "recognised"


def step_of(card: Flashcard) -> str:
    return card.step if card.step in STEPS else derive_step(card)


def stage_of(card: Flashcard) -> str:
    return STAGE_OF_STEP[step_of(card)]


def migrate(settings: Settings) -> dict[str, int]:
    """Write the derived step into every card that has none. Returns how many cards went to each stage."""
    repo = JsonRepository(settings.data_dir, "flashcards", Flashcard)
    counts = dict.fromkeys(STAGES, 0)
    for card in repo.list():
        if card.step in STEPS:
            continue
        card.step = derive_step(card)
        repo.save(card)
        counts[STAGE_OF_STEP[card.step]] += 1
    return counts


# ---- the two sides of a card ------------------------------------------------------------

def target_side(card: Flashcard) -> str:
    """The word or phrase in the language being learned, without transliteration."""
    if card.target_text:
        return card.target_text
    if card.direction == CardDirection.RECOGNITION:
        return card.front
    return card.back.partition(" · ")[0]


def meaning_side(card: Flashcard) -> str:
    return card.back if card.direction == CardDirection.RECOGNITION else card.front


# ---- fresh sentences for the cloze ------------------------------------------------------

_LEADING = re.compile(r"^(der|die|das|sich|ein|eine)\s+", re.IGNORECASE)
_BLANK = re.compile(r"\{([^{}]+)\}")


def word_key(text: str) -> str:
    """'die Ausbildung' → 'ausbildung'; 'sich kümmern um' → 'kümmern um'; 'festhalten + Akk.' → 'festhalten'."""
    s = unicodedata.normalize("NFC", text).casefold().strip()
    s = re.split(r"\s*[+(/,;]", s)[0].strip()
    for _ in range(2):
        s = _LEADING.sub("", s)
    return s.strip(" .!?")


@lru_cache(maxsize=8)
def _bank(lang: str) -> dict[str, list[ClozeContext]]:
    path = DATA / f"{lang}.yaml"
    if not path.exists():
        return {}
    data = yaml.safe_load(path.read_text("utf-8")) or {}
    review = data.get("review", "pending")
    out: dict[str, list[ClozeContext]] = {}
    for entry in data.get("words", []):
        ctx = [ClozeContext(text=s["de" if lang == "de" else "text"], translation=s.get("en", ""),
                            source="authored", review=s.get("review", review))
               for s in entry.get("sentences", []) if len(_BLANK.findall(s.get("de") or s.get("text", ""))) == 1]
        key = word_key(entry["word"])
        out.setdefault(key, []).extend(ctx)
        head = key.split()[0] if key else key
        if head != key:
            out.setdefault(head, []).extend(ctx)
    return out


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", _BLANK.sub(r"\1", text)).strip().casefold()


def contexts_for(card: Flashcard) -> list[ClozeContext]:
    """Fresh sentences for this card: its own (generated) ones, then the authored bank.

    A sentence the card was met in (its examples) is not fresh and is left out.
    """
    seen = {_plain(e) for e in card.examples}
    pool = [*card.contexts, *_bank(card.target_language).get(word_key(target_side(card)), [])]
    out, keys = [], set()
    for c in pool:
        k = _plain(c.text)
        if len(_BLANK.findall(c.text)) == 1 and k not in seen and k not in keys:
            keys.add(k)
            out.append(c)
    return out


def cloze_for(card: Flashcard) -> dict | None:
    """The cloze to show now: the sentence split around its blank, turning through the card's sentences."""
    ctx = contexts_for(card)
    if not ctx:
        return None
    c = ctx[(card.repetitions + card.lapses) % len(ctx)]
    m = _BLANK.search(c.text)
    assert m is not None
    return {"before": c.text[:m.start()], "answer": m.group(1), "after": c.text[m.end():],
            "translation": c.translation, "source": c.source, "review": c.review}


# ---- drills and the rules -----------------------------------------------------------------

def drill_for(card: Flashcard) -> str:
    """What Review asks for this card now."""
    step = step_of(card)
    if step == "seen":
        return "recognise"
    if step == "recognised":
        return "recall"
    has_cloze = bool(contexts_for(card))
    if step == "recalled":
        return "cloze" if has_cloze else "recall"
    # used / produced: keep both directions of active recall alive, in turn. ("use" is Today's task.)
    if has_cloze and (card.repetitions % 2 == 0):
        return "cloze"
    return "recall"


def apply_answer(card: Flashcard, drill: str, rating: int, *, now: datetime | None = None) -> tuple[str, str]:
    """Move the card's step after an answer to `drill` (already scheduled by SM-2). Returns (before, after)."""
    now = now or utcnow()
    before = step_of(card)
    i = STEPS.index(before)
    shows = STEPS.index(DRILL_SHOWS[drill]) if drill in DRILL_SHOWS else -1
    after = before
    if rating >= 4 and shows == i + 1:
        after = STEPS[i + 1]
        # A harder drill from now on: see it again soon, whatever the old interval was.
        if card.interval > PROMOTED_INTERVAL_DAYS:
            card.interval = PROMOTED_INTERVAL_DAYS
            card.due_at = now + timedelta(days=PROMOTED_INTERVAL_DAYS)
    elif rating <= 2 and 0 <= shows <= i and i > 0:
        after = STEPS[i - 1]
    card.step = after
    return before, after


def promote_use(card: Flashcard, accepted: bool, *, now: datetime | None = None) -> tuple[str, str]:
    """A "use it" sentence: accepted lifts recalled/used to produced. Not accepted changes nothing."""
    before = step_of(card)
    card.last_use_at = now or utcnow()
    if accepted and STEPS.index(before) >= STEPS.index("recalled"):
        card.step = "produced"
    elif card.step is None:
        card.step = before
    return before, step_of(card)


# ---- adding cards (reading help, NEWS, Hören) ---------------------------------------------

def word_card_id(lang: str, text: str) -> str:
    """One card per word and language, whichever reader added it (LOOK's id scheme, kept)."""
    return f"card_look_{short_hash(lang, text.casefold().strip(), length=14)}"


def add_word_card(settings: Settings, *, lang: str, support: str, text: str, meaning: str,
                  sentence: str = "", stage: str = "exposed", source: str = "look",
                  kind: Literal["word", "phrase"] = "word") -> tuple[str, bool]:
    """Add a word or phrase met in reading or listening as a card at `stage` (German front, English back).

    Adding it again adds the sentence (up to three) and the source tag; the stage only ever goes up.
    Returns (card id, created).
    """
    if stage not in STAGES:
        raise ValueError(f"stage must be one of {', '.join(STAGES)}")
    text, meaning = text.strip(), meaning.strip()
    sentence = " ".join(sentence.split())
    if not text or not meaning:
        raise ValueError("text and meaning are required")
    repo = JsonRepository(settings.data_dir, "flashcards", Flashcard)
    cid = word_card_id(lang, text)
    tags = ["look", f"look:{kind}"] if source == "look" else [f"src:{source}", f"look:{kind}"]
    card = repo.get(cid)
    if card is not None:
        changed = False
        if sentence and sentence not in card.examples:
            card.examples = [sentence, *card.examples][:MAX_EXAMPLES]
            changed = True
        for t in tags:
            if t not in card.tags:
                card.tags.append(t)
                changed = True
        want = ENTRY_STEP[stage]
        if STEPS.index(want) > STEPS.index(step_of(card)):
            card.step = want
            changed = True
        if changed:
            repo.save(card)
        return cid, False
    repo.save(Flashcard(
        id=cid, front=text, back=meaning, target_text=text,
        source_language=support, target_language=lang,
        direction=CardDirection.RECOGNITION,
        card_type=CardType.VOCAB if kind == "word" else CardType.SENTENCE,
        examples=[sentence] if sentence else [], tags=tags, step=ENTRY_STEP[stage]))
    return cid, True


# ---- counts (Review, Today, STATS) --------------------------------------------------------

def source_of(card: Flashcard) -> str:
    """Where a card came from: `course:<id>`, `reading` (reading help), `src:<name>` (NEWS…), `talk`,
    `phrases` (Redemittel in the Lab), `own`."""
    for t in card.tags:
        if t.startswith("course:talk-"):  # Talk's words go in through a deck called talk-<lang> (course_routes)
            return "talk"
        if t.startswith("course:"):
            return t
    for t in card.tags:
        if t.startswith("src:"):
            return t
    if "look" in card.tags:
        return "reading"
    if any(t.startswith("talk") for t in card.tags):
        return "talk"
    if "phrase" in card.tags:
        return "phrases"
    return "own"


def cards_for(settings: Settings, target: str, course_id: str | None = None) -> list[Flashcard]:
    """A language's cards; with a course: that course's cards plus the language's cards from no course."""
    cards = [c for c in JsonRepository(settings.data_dir, "flashcards", Flashcard).list() if c.target_language == target]
    if course_id:
        cards = [c for c in cards if source_of(c) == f"course:{course_id}" or not source_of(c).startswith("course:")]
    return cards


def stage_counts(settings: Settings, target: str, course_id: str | None = None, *,
                 now: datetime | None = None) -> dict:
    """Cards per stage (all, and due now), also split by where they came from."""
    now = now or utcnow()
    total, due = dict.fromkeys(STAGES, 0), dict.fromkeys(STAGES, 0)
    by_source: dict[str, dict[str, int]] = {}
    for c in cards_for(settings, target, course_id):
        st = stage_of(c)
        total[st] += 1
        if c.due_at <= now:
            due[st] += 1
        by_source.setdefault(source_of(c), dict.fromkeys(STAGES, 0))[st] += 1
    return {"target": target, "course": course_id, "stages": list(STAGES),
            "total": total, "due": due, "by_source": by_source}
