"""How many German words do you know? An estimate from a frequency list, your cards and a yes/no check.

The list (course/data/freq/<lang>.tsv, CC BY-SA 4.0, see the README there) ranks the 10,000 most frequent
lemmas of film and TV subtitles. It is cut into frequency bands. In each band:

- **known from cards**: lemmas that match a card at passive or higher (exposed only means met once);
- **the check**: a sample of the band's other lemmas, each answered "I know it" or not, mixed with made-up
  words. The share of "yes" to real words (h) is corrected for guessing with the share of "yes" to made-up
  ones (f): p = (h − f) / (1 − f), the usual correction for yes/no vocabulary tests.

Band estimate = known from cards + p × the rest of the band. The range is a 90% interval from the sampling
error of h in every band and of f (shared by all bands, so it adds up across them, not in quadrature).
Without a check the figure is a floor: words on cards only.
"""

from __future__ import annotations

import json
import math
import random
import re
from datetime import datetime
from functools import lru_cache
from pathlib import Path

import yaml
from pydantic import BaseModel, Field

from ..config import Settings
from ..models.base import utcnow
from ..srs.stages import STAGES, stage_of, target_side, word_key
from ..srs.stages import cards_for as stage_cards

DATA = Path(__file__).resolve().parent.parent / "course" / "data" / "freq"
BANDS: tuple[tuple[int, int], ...] = ((1, 1000), (1001, 2000), (2001, 3000), (3001, 4000),
                                      (4001, 6000), (6001, 8000), (8001, 10000))
PER_BAND = 8          # real words sampled per band
PSEUDO = 12           # made-up words per check
Z90 = 1.645
MAX_CHECKS = 20
PREPS = {"an", "auf", "aus", "bei", "für", "in", "mit", "nach", "über", "um", "von", "vor", "zu", "gegen"}
KNOWN_STAGES = set(STAGES[1:])  # passive and up


class FreqWord(BaseModel):
    rank: int
    word: str
    pos: str


@lru_cache(maxsize=4)
def freq_list(lang: str) -> tuple[FreqWord, ...]:
    path = DATA / f"{lang}.tsv"
    if not path.exists():
        return ()
    out = []
    for line in path.read_text("utf-8").splitlines():
        if line.startswith("#") or not line.strip():
            continue
        rank, word, pos, _ = line.split("\t")
        out.append(FreqWord(rank=int(rank), word=word, pos=pos))
    return tuple(out)


@lru_cache(maxsize=4)
def pseudo_words(lang: str) -> tuple[str, ...]:
    path = DATA / f"{lang}-pseudo.yaml"
    if not path.exists():
        return ()
    return tuple((yaml.safe_load(path.read_text("utf-8")) or {}).get("words", []))


def available(lang: str) -> bool:
    return bool(freq_list(lang)) and len(pseudo_words(lang)) >= PSEUDO


def band_of(rank: int) -> int | None:
    return next((i for i, (lo, hi) in enumerate(BANDS) if lo <= rank <= hi), None)


def card_keys(text: str) -> set[str]:
    """Keys a card's word can match in the list: 'die Wohnung' → wohnung; 'sich kümmern um' → kümmern um, kümmern."""
    k = word_key(text)
    keys = {k}
    parts = k.split()
    if len(parts) == 2 and parts[1] in PREPS:
        keys.add(parts[0])
    return keys


def known_ranks(settings: Settings, lang: str, course_id: str | None = None) -> set[int]:
    """Ranks of list lemmas that a card at passive or higher covers."""
    keys: set[str] = set()
    for card in stage_cards(settings, lang, course_id):
        if stage_of(card) in KNOWN_STAGES:
            keys |= card_keys(target_side(card))
    return {w.rank for w in freq_list(lang) if w.word.casefold() in keys}


# ---- the check -----------------------------------------------------------------------------

class CheckItem(BaseModel):
    word: str


class CheckAnswer(BaseModel):
    word: str = Field(max_length=80)
    yes: bool


class CheckRecord(BaseModel):
    at: datetime = Field(default_factory=utcnow)
    # (rank, yes) for real words; rank 0 = a made-up word.
    answers: list[tuple[int, bool]]


def _checks_path(settings: Settings, lang: str) -> Path:
    if not re.fullmatch(r"[a-z]{2,3}", lang):
        raise ValueError(f"unsafe language code: {lang!r}")
    return settings.data_dir / "stats" / f"vocab-checks-{lang}.json"


def load_checks(settings: Settings, lang: str) -> list[CheckRecord]:
    path = _checks_path(settings, lang)
    if not path.exists():
        return []
    return [CheckRecord.model_validate(r) for r in json.loads(path.read_text("utf-8"))]


def _save_checks(settings: Settings, lang: str, checks: list[CheckRecord]) -> None:
    path = _checks_path(settings, lang)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps([c.model_dump(mode="json") for c in checks[-MAX_CHECKS:]], ensure_ascii=False,
                              indent=1), encoding="utf-8")
    tmp.replace(path)


def make_check(settings: Settings, lang: str, *, seed: int | None = None,
               course_id: str | None = None) -> list[CheckItem]:
    """PER_BAND words from each band that no card covers yet, and PSEUDO made-up words, shuffled together."""
    rng = random.Random(seed)
    known = known_ranks(settings, lang, course_id)
    words = freq_list(lang)
    picked: list[str] = []
    for lo, hi in BANDS:
        pool = [w.word for w in words[lo - 1:hi] if w.rank not in known]
        picked += rng.sample(pool, min(PER_BAND, len(pool)))
    picked += rng.sample(list(pseudo_words(lang)), PSEUDO)
    rng.shuffle(picked)
    return [CheckItem(word=w) for w in picked]


def record_check(settings: Settings, lang: str, answers: list[CheckAnswer]) -> CheckRecord:
    """Store a check. Words are looked up again here; anything not in the list or the made-up set is ignored."""
    rank = {w.word: w.rank for w in freq_list(lang)}
    fake = set(pseudo_words(lang))
    seen: set[str] = set()
    rows: list[tuple[int, bool]] = []
    for a in answers:
        if a.word in seen:
            continue
        seen.add(a.word)
        if a.word in fake:
            rows.append((0, a.yes))
        elif a.word in rank:
            rows.append((rank[a.word], a.yes))
    if not any(r == 0 for r, _ in rows) or not any(r > 0 for r, _ in rows):
        raise ValueError("Answer some of the words before finishing the check.")
    rec = CheckRecord(answers=rows)
    _save_checks(settings, lang, [*load_checks(settings, lang), rec])
    return rec


# ---- the estimate --------------------------------------------------------------------------

class Band(BaseModel):
    lo: int
    hi: int
    size: int
    cards: int                 # known from cards
    checked: int               # real words answered in the latest check
    yes: int
    known_share: float         # estimated share of the band known (cards + check), 0–1
    estimate: int


class Estimate(BaseModel):
    available: bool
    list_size: int = 0
    source: str = ""
    cards_known: int = 0       # list lemmas covered by cards at passive or higher
    estimate: int | None = None
    low: int | None = None
    high: int | None = None
    checked_at: datetime | None = None
    false_alarms: int = 0      # "yes" to made-up words in the latest check
    pseudo: int = 0
    guessing: bool = False     # too many yeses to made-up words to score the check
    bands: list[Band] = Field(default_factory=list)
    note: str = ""


SOURCE = ("10,000 most frequent words in German film and TV subtitles (FrequencyWords, OpenSubtitles 2018, "
          "CC BY-SA 4.0), as dictionary words")


def _smooth(k: int, n: int) -> float:
    return (k + 0.5) / (n + 1)


def estimate(settings: Settings, lang: str, course_id: str | None = None) -> Estimate:
    words = freq_list(lang)
    if not words:
        return Estimate(available=False, note="No frequency list for this language yet, so no estimate.")
    known = known_ranks(settings, lang, course_id)
    checks = load_checks(settings, lang)
    check = checks[-1] if checks else None
    fakes = [y for r, y in check.answers if r == 0] if check else []
    m, fa = len(fakes), sum(fakes)
    f = fa / m if m else 0.0
    guessing = bool(check) and f >= 0.5
    use_check = bool(check) and not guessing
    var_f = _smooth(fa, m) * (1 - _smooth(fa, m)) / m if m else 0.0

    bands: list[Band] = []
    total = 0.0
    var_h_sum = 0.0
    df_sum = 0.0   # d(total)/d(f), summed over bands: f's error is shared
    for lo, hi in BANDS:
        size = len([w for w in words[lo - 1:hi]])
        cards = len([r for r in known if lo <= r <= hi])
        answered = [y for r, y in (check.answers if use_check and check else []) if lo <= r <= hi and r not in known]
        n, k = len(answered), sum(answered)
        rest = size - cards
        if n:
            h = k / n
            p = min(1.0, max(0.0, (h - f) / (1 - f)))
            hs = _smooth(k, n)
            var_h_sum += (rest / (1 - f)) ** 2 * hs * (1 - hs) / n
            df_sum += rest * (h - 1) / (1 - f) ** 2
        else:
            p = 0.0
        est = cards + p * rest
        total += est
        bands.append(Band(lo=lo, hi=hi, size=size, cards=cards, checked=n, yes=k,
                          known_share=est / size if size else 0.0, estimate=round(est)))

    out = Estimate(available=True, list_size=len(words), source=SOURCE, cards_known=len(known), bands=bands,
                   checked_at=check.at if check else None, false_alarms=fa, pseudo=m, guessing=guessing)
    if use_check:
        sd = math.sqrt(var_h_sum + df_sum ** 2 * var_f)
        out.estimate = _round(total)
        out.low = max(len(known), _round(total - Z90 * sd))
        out.high = min(len(words), _round(total + Z90 * sd))
    out.note = _note(out)
    return out


def _round(x: float) -> int:
    return int(round(x / 50) * 50) if x >= 100 else int(round(x))


def _note(e: Estimate) -> str:
    if e.guessing:
        return (f"In the latest check you said yes to {e.false_alarms} of {e.pseudo} made-up words, so it can't "
                "tell knowing from guessing. Only say yes when you could give a meaning.")
    if e.estimate is None:
        return (f"From your cards alone you know at least {e.cards_known:,} of these words. The quick check "
                "(about 3 minutes) gives an estimate across the whole list.")
    return ("What this means: about how many of the 10,000 most common words you would recognise on their own "
            "(a meaning comes to mind). It's not how many you can use, and it leaves out rarer words, compounds "
            "and names, so your real total is higher. Subtitles are everyday spoken German; exam texts are a "
            "little more formal.")
