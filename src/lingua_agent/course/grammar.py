"""Grammar lab: discover a pattern from examples, then the rule, then practice.

Topics are hand-written YAML (`course/data/grammar/<course>.yaml`). A topic is `draft` until the owner has
reviewed it; drafts are shown to the owner only. Answers are checked here, so the client never needs its own
normalisation: Persian in script (ZWNJ and diacritics optional) or transliteration; German with capitals and
ae/oe/ue/ss for ä/ö/ü/ß and a missing final full stop accepted with a gentle note; wrong capitals count as wrong,
with a note saying only the capitals were off.

Highlights (`hl`) are resolved here too, each to exactly one place in the example: see `marks`. So are the
word tiles a learner may build an answer from instead of typing (`Task.tiles`): see `make_tiles`.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

import difflib
import random
import re
import unicodedata

import yaml
from pydantic import BaseModel, Field, computed_field, model_validator

from .cloze import norm_fa

DATA = Path(__file__).parent / "data" / "grammar"


class Example(BaseModel):
    text: str
    tr: str | None = None
    gloss: str
    # Parts of `text` to highlight, one place each. `هست|م` marks the م of هستم (context before the bar);
    # `a|b|c` marks b between a and c. The same entry twice marks two places.
    hl: list[str] = Field(default_factory=list)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def marks(self) -> list[tuple[int, int]]:
        """[start, end) of each highlight, in UTF-16 code units (what the browser indexes by)."""
        return [(_u16(self.text, a), _u16(self.text, b)) for a, b in resolve_marks(self.text, self.hl)]


def _u16(text: str, i: int) -> int:
    return len(text[:i].encode("utf-16-le")) // 2


def _is_letter(ch: str) -> bool:
    return ch.isalnum() and ch not in "\u200c\u200d"


def _hl_parts(entry: str) -> tuple[str, str, str]:
    parts = entry.split("|")
    if len(parts) == 1:
        return "", parts[0], ""
    if len(parts) == 2:
        return parts[0], parts[1], ""
    return parts[0], "|".join(parts[1:-1]), parts[-1]


def hl_candidates(text: str, entry: str) -> list[tuple[int, int]]:
    """Where `entry` could mark, in order of preference: whole-word occurrences (with their context) first."""
    left, mid, right = _hl_parts(entry)
    whole = left + mid + right
    if not mid or not whole:
        return []
    found = [m.start() for m in re.finditer(f"(?={re.escape(whole)})", text)]
    spans = [(at + len(left), at + len(left) + len(mid)) for at in found]

    def bounded(at: int) -> bool:
        end = at + len(whole)
        return (at == 0 or not _is_letter(text[at - 1])) and (end == len(text) or not _is_letter(text[end]))

    words = [sp for at, sp in zip(found, spans, strict=True) if bounded(at)]
    return words + [sp for sp in spans if sp not in words]


def resolve_marks(text: str, hl: list[str]) -> list[tuple[int, int]]:
    """Each entry claims its first free candidate place; the result is sorted and never overlaps."""
    taken: list[tuple[int, int]] = []
    for entry in hl:
        for a, b in hl_candidates(text, entry):
            if all(b <= x or a >= y for x, y in taken):
                taken.append((a, b))
                break
    return sorted(taken)


class Tile(BaseModel):
    """A word to tap when building an answer, with its transliteration when the source gives one."""
    w: str
    tr: str | None = None


def aligned(text: str, tr: str | None) -> list[Tile]:
    """The words of `text`, each with its transliteration if `tr` has as many words."""
    words, trs = text.split(), (tr or "").split()
    return [Tile(w=w, tr=trs[i] if len(trs) == len(words) else None) for i, w in enumerate(words)]


class Sentence(BaseModel):
    text: str
    tr: str | None = None
    gloss: str | None = None


class Task(BaseModel):
    kind: Literal["predict", "transform", "choose"]
    prompt: str
    given: str | None = None          # a frame with ___ for the answer (predict / choose)
    from_: Sentence | None = Field(None, alias="from")   # the sentence to change (transform)
    answer: str
    answer_tr: str | None = None
    accept: list[str] = Field(default_factory=list)
    choices: list[str] = Field(default_factory=list)
    # The answer's words and a few look-alikes from the topic's other tasks, shuffled (filled in by the topic;
    # empty for choose tasks). Built answers are joined with spaces and checked like typed ones.
    tiles: list[Tile] = Field(default_factory=list)
    decoys: list[str] = Field(default_factory=list, exclude=True)   # wrong tiles to offer first (خانه for خانه‌ی)

    model_config = {"populate_by_name": True}


class Topic(BaseModel):
    id: str
    title: str
    title_fa: str = ""
    unit: str | None = None
    status: Literal["draft", "reviewed"] = "draft"
    intro: str = ""
    examples: list[Example]
    question: str
    choices: list[str]
    correct: int
    why: str = ""
    rule: str
    tasks: list[Task]
    # The pattern is only heard, not seen (ezafe): the transliteration stays on whatever the learner's hint toggle.
    needs_tr: bool = False

    @model_validator(mode="after")
    def _tiles(self) -> Topic:
        for i, task in enumerate(self.tasks):
            if task.kind != "choose" and not task.tiles:
                task.tiles = make_tiles(self, i)
        return self


N_DECOYS = 3


def _key(word: str) -> str:
    return norm_fa(word) if any("\u0600" <= ch <= "\u06ff" for ch in word) else word.casefold()


def make_tiles(topic: Topic, index: int) -> list[Tile]:
    """The answer's words plus up to N_DECOYS words from the topic's other answers, sentences and examples, the ones that
    look most like the answer's words first (هستند next to هستیم), shuffled the same way every time."""
    task = topic.tasks[index]
    words = aligned(task.answer, task.answer_tr)
    own = {_key(t.w) for t in words}
    source: list[Tile] = []
    for j, other in enumerate(topic.tasks):
        if j != index and other.kind != "choose":
            source += aligned(other.answer, other.answer_tr)
        if other.from_:
            source += aligned(other.from_.text, other.from_.tr)
    for ex in topic.examples:
        source += aligned(ex.text, ex.tr)
    pool: dict[str, Tile] = {}
    forced = [Tile(w=w) for w in task.decoys]
    for t in source:
        if _key(t.w) not in own and any(ch.isalpha() for ch in t.w):
            pool.setdefault(_key(t.w), t)

    def likeness(t: Tile) -> float:
        return max(difflib.SequenceMatcher(None, _key(t.w), w).ratio() for w in own)

    forced_keys = {_key(t.w) for t in forced}
    rest = [t for t in pool.values() if _key(t.w) not in forced_keys]
    decoys = (forced + sorted(rest, key=lambda t: (-likeness(t), t.w)))[:max(N_DECOYS, len(forced))]
    tiles = words + decoys
    random.Random(f"{topic.id}:{index}").shuffle(tiles)
    return tiles


class GrammarDef(BaseModel):
    course: str
    topics: list[Topic]


@lru_cache(maxsize=8)
def _load(path: str, mtime: float) -> GrammarDef:
    return GrammarDef.model_validate(yaml.safe_load(Path(path).read_text("utf-8")))


def load(course_id: str) -> GrammarDef | None:
    path = DATA / f"{course_id}.yaml"
    if not path.exists():
        return None
    return _load(str(path), path.stat().st_mtime)


def approvals_path(shared_dir: Path) -> Path:
    return shared_dir / "grammar_reviews.json"


def approvals(shared_dir: Path) -> dict[str, str]:
    """Topic id → status set by the owner in the app ("reviewed" / "draft"), overriding the YAML."""
    import json
    path = approvals_path(shared_dir)
    try:
        return json.loads(path.read_text("utf-8")) if path.exists() else {}
    except ValueError:
        return {}


def set_approval(shared_dir: Path, topic_id: str, status: str) -> None:
    import json
    data = approvals(shared_dir)
    data[topic_id] = status
    approvals_path(shared_dir).parent.mkdir(parents=True, exist_ok=True)
    approvals_path(shared_dir).write_text(json.dumps(data, indent=1), "utf-8")


def visible_titles(course_id: str, shared_dir: Path, owner: bool) -> dict[str, str]:
    """Topic id → title for the topics this learner may open (drafts only for the owner)."""
    gd = load(course_id)
    if gd is None:
        return {}
    reviewed = approvals(shared_dir)
    return {t.id: t.title for t in gd.topics if owner or reviewed.get(t.id, t.status) == "reviewed"}


def check(task: Task, given: str, lang: str = "fa") -> bool:
    return check_answer(task, given, lang)[0]


def check_answer(task: Task, given: str, lang: str = "fa") -> tuple[bool, str | None]:
    """(right, note): the note says what was let pass (capitals, umlaut spelling)."""
    given = given.strip()
    if not given:
        return False, None
    if task.kind == "choose":
        return given == task.answer, None
    if lang == "fa":
        if _check_fa(task, given):
            return True, None
        latin = any(ch.isascii() and ch.isalpha() for ch in given) and not any("\u0600" <= ch <= "\u06ff" for ch in given)
        return False, (LATIN_NOTE if latin else None)
    return _check_latin(task, given, lang)


LATIN_NOTE = "Answers are marked in Persian script. No Persian keyboard? Turn on Word tiles and tap the words."


def _check_fa(task: Task, given: str) -> bool:
    """Right if it matches the answer (or an accepted one) in Persian script; typed Latin is never marked right."""
    return any(norm_fa(given) == norm_fa(s) for s in [task.answer, *task.accept])


_QUOTES = str.maketrans({"’": "'", "‘": "'", "‚": "'", "„": '"', "“": '"', "”": '"', "«": '"', "»": '"',
                         "\u00a0": " ", "–": "-", "—": "-"})
_UMLAUT = {"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "Ä": "Ae", "Ö": "Oe", "Ü": "Ue", "ẞ": "SS"}


def _norm_latin(text: str) -> str:
    text = unicodedata.normalize("NFC", text).translate(_QUOTES)
    text = re.sub(r"\s+", " ", text).strip()
    return re.sub(r"\s+([,.;:!?])", r"\1", text)


def _fold_umlauts(text: str) -> str:
    return "".join(_UMLAUT.get(ch, ch) for ch in text)


# Leniencies for Latin-script answers, tried fewest first: (stop, capitals, umlauts).
_LENIENCY = sorted(((stop, caps, uml) for stop in (False, True) for caps in (False, True) for uml in (False, True)),
                   key=sum)


def _loosen(text: str, stop: bool, caps: bool, uml: bool) -> str:
    if stop:
        text = text.rstrip(".!?")
    if uml:
        text = _fold_umlauts(text)
    return text.casefold() if caps else text


def _check_latin(task: Task, given: str, lang: str) -> tuple[bool, str | None]:
    """German (and other Latin-script) answers: right if exact or close enough (with a note); capitals count."""
    g = _norm_latin(given)
    for stop, caps, uml in _LENIENCY:
        if uml and lang != "de":
            continue
        for ans in [task.answer, *task.accept]:
            a = _norm_latin(ans)
            if _loosen(g, stop, caps, uml) != _loosen(a, stop, caps, uml):
                continue
            mind = [w for w, on in (("the capitals", caps), ("the punctuation at the end", stop)) if on]
            if not (stop or caps or uml):
                return True, None
            if caps and _loosen(g, stop, False, uml) != _loosen(a, stop, False, uml):
                # Capitals count (Goethe Schreiben marks them): wrong, but say that only the capitals were off.
                return False, f"Only the capitals are off: {ans}"
            note = ("Accepted: ae, oe, ue and ss stand in for ä, ö, ü and ß. In the exam, write ä, ö, ü, ß. "
                    if uml else "")
            if mind:
                note += f"Mind {' and '.join(mind)}. "
            return True, f"{note}The answer: {ans}"
    return False, None
