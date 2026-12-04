"""Look a word up in the local Wiktionary index: lemma, part of speech, gender/plural, IPA, English senses.

`lookup(settings, "de", "Häusern", context="…")` finds entries for the word itself and for the lemmas it is
an inflected form of, then ranks them: a separable verb whose particle is in the same sentence ("fängt … an"
→ anfangen) first, then case-aware matches (a capitalised word mid-sentence is most likely a noun), then the
entry with the most senses. No model is involved.
"""

from __future__ import annotations

import json
import re
import sqlite3
import threading
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, Field

from ..config import Settings
from .build import SCHEMA_VERSION

ARTICLES = {"m": "der", "f": "die", "n": "das"}
POS_LABEL = {"noun": "noun", "verb": "verb", "adj": "adjective", "adv": "adverb", "prep": "preposition",
             "conj": "conjunction", "pron": "pronoun", "det": "determiner", "article": "article",
             "num": "numeral", "intj": "interjection", "particle": "particle", "contraction": "contraction",
             "phrase": "phrase", "postp": "postposition", "prep_phrase": "prepositional phrase"}
_WORD = re.compile(r"[\w'’-]+", re.UNICODE)


class Sense(BaseModel):
    gloss: str
    labels: list[str] = Field(default_factory=list)
    example: str | None = None
    example_en: str | None = None


class Entry(BaseModel):
    word: str
    pos: str
    pos_label: str
    gender: str | None = None
    article: str | None = None      # der/die/das for nouns with one gender
    genitive: str | None = None
    plural: str | None = None
    ipa: str | None = None
    extra: dict[str, str] = Field(default_factory=dict)
    senses: list[Sense]
    form: str | None = None         # the looked-up form, when it is not the lemma itself
    form_note: str | None = None    # e.g. "dative plural"
    separable: bool = False         # matched as a separated verb ("fängt … an")


class LookupResult(BaseModel):
    query: str
    entries: list[Entry]
    attribution: str


def db_path(settings: Settings, lang: str) -> Path:
    return settings.shared_data_dir / "dict" / f"{lang}.sqlite"


@dataclass
class _Db:
    conn: sqlite3.Connection
    meta: dict[str, str]
    mtime: float


_cache: dict[Path, _Db] = {}
_lock = threading.Lock()


def _open(path: Path) -> _Db | None:
    if not path.exists():
        return None
    mtime = path.stat().st_mtime
    with _lock:
        db = _cache.get(path)
        if db is None or db.mtime != mtime:
            conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, check_same_thread=False)
            meta = dict(conn.execute("SELECT key, value FROM meta").fetchall())
            if meta.get("schema") != str(SCHEMA_VERSION):
                conn.close()
                return None
            db = _cache[path] = _Db(conn, meta, mtime)
        return db


def info(settings: Settings, lang: str) -> dict[str, str] | None:
    db = _open(db_path(settings, lang))
    return dict(db.meta) if db else None


def available(settings: Settings, lang: str) -> bool:
    return _open(db_path(settings, lang)) is not None


def _clean(word: str) -> str:
    m = _WORD.search(word.strip())
    return m.group(0).strip("'’-") if m else ""


def _tokens(text: str) -> list[str]:
    return [t.casefold() for t in _WORD.findall(text or "")]


def _particle(token: str, after: str) -> bool:
    """A separated verb particle closes its clause: "fängt morgen an." but not "ging nach Hause"."""
    return re.search(rf"(?<![\w-]){re.escape(token)}(?=\s*(?:[.,;:!?)\"“”»«–—]|$))", after,
                     re.IGNORECASE) is not None


def _sentence_start(context: str, word: str) -> bool:
    """True when `word` opens its sentence in `context` (then its capital letter says nothing)."""
    if not context:
        return True
    i = context.find(word)
    if i < 0:
        return True
    before = context[:i].rstrip(" \t\"„“‚‘'»«(–—-")
    return not before or before[-1] in ".!?:\n"


def _entry(row: sqlite3.Row | tuple, *, form: str | None = None, note: str | None = None,
           separable: bool = False) -> Entry:
    word, pos, gender, genitive, plural, ipa, extra, senses = row
    raw = json.loads(senses)
    article = ARTICLES.get(gender) if gender and "," not in gender else None
    return Entry(word=word, pos=pos, pos_label=POS_LABEL.get(pos, pos), gender=gender, article=article,
                 genitive=genitive, plural=plural, ipa=ipa, extra=json.loads(extra) if extra else {},
                 senses=[Sense(gloss=s["g"], labels=s.get("l", []),
                               example=(s.get("ex") or [None, None])[0],
                               example_en=(s.get("ex") or [None, None])[1]) for s in raw],
                 form=form, form_note=note, separable=separable)


_COLS = "word, pos, gender, genitive, plural, ipa, extra, senses"


def lookup(settings: Settings, lang: str, word: str, *, context: str = "", limit: int = 3) -> LookupResult | None:
    """Entries for `word` (any inflected form), best first; None when no index is installed."""
    db = _open(db_path(settings, lang))
    if db is None:
        return None
    q = _clean(word)
    if not q:
        return LookupResult(query=word, entries=[], attribution=db.meta.get("attribution", ""))
    key = q.casefold()
    ctx = _tokens(context)
    at = context.casefold().find(key)
    after = context[at + len(key):] if at >= 0 else ""
    capital = q[:1].isupper() and not _sentence_start(context, q)
    lower = q[:1].islower()

    scored: list[tuple[tuple, Entry]] = []
    seen: set[tuple[str, str]] = set()

    def add(entry: Entry, score: tuple) -> None:
        k = (entry.word, entry.pos)
        if k in seen:
            return
        seen.add(k)
        scored.append((score, entry))

    def case_fit(pos: str) -> int:
        if capital:
            return 1 if pos == "noun" else 0
        if lower:
            return 0 if pos == "noun" else 1
        return 0

    conn = db.conn
    for row in conn.execute(f"SELECT {_COLS} FROM entries WHERE key = ?", (key,)):
        exact = row[0] == q or (not capital and row[0] == q.lower()) or (row[0] == q.capitalize() and capital)
        add(_entry(row), (0, case_fit(row[1]), 1 if exact else 0, 1, len(json.loads(row[7]))))

    form_rows = conn.execute(
        "SELECT f.word, f.pos, f.rest, n.note, f.explicit FROM forms f LEFT JOIN notes n ON n.id = f.note "
        "WHERE f.key = ?", (key,)).fetchall()
    for lemma, pos, rest, note, explicit in form_rows:
        separable = bool(rest)
        if separable and not all(_particle(t, after) if pos == "verb" else t in ctx for t in rest.split()):
            continue
        rows = conn.execute(f"SELECT {_COLS} FROM entries WHERE word = ? AND pos = ?", (lemma, pos)).fetchall() \
            or conn.execute(f"SELECT {_COLS} FROM entries WHERE word = ?", (lemma,)).fetchall()
        for row in rows:
            entry = _entry(row, form=q, note=note, separable=separable)
            add(entry, (1 if separable else 0, case_fit(row[1]), 0, explicit, len(entry.senses)))

    scored.sort(key=lambda x: x[0], reverse=True)
    return LookupResult(query=q, entries=[e for _, e in scored[:limit]],
                        attribution=db.meta.get("attribution", ""))
