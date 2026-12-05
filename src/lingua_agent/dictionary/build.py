"""Build the word index from a kaikki.org Wiktionary extract (roadmap Phase 6b).

The source is kaikki.org's extract of the *English* Wiktionary's entries for one language, so meanings are
in English. It is streamed: download → gunzip → one JSON line at a time → SQLite. The raw extract (1.1 GB
for German) is never written to disk; the index keeps only what the reading popover needs:

- `entries`: one row per word + part of speech with gender, genitive/plural (nouns), principal parts
  (verbs), comparison (adjectives), the first IPA and up to six English senses (with a usage label and one
  example for the first three).
- `forms`: inflected form → lemma, from the lemma's inflection table and from Wiktionary's "form of" entries
  ("Häusern: dative plural of Haus"). A multi-word form ("fängt an") is keyed on its main word with the rest
  kept, so the lookup can recognise a separable verb when the rest is in the same sentence.
- `etym` (ETYM): the entry's etymology text (cleaned of the "Etymology tree" block) and what its templates say:
  where the word came from (inherited, borrowed from Latin/French …), the chain of older forms, English
  cognates, the PIE root, the parts it was formed from (ver- + stehen) and Wiktionary's derived/related terms.
- `parts`: root word → words formed from it, from those templates, for the word family.

The etym and parts tables came later (meta `etym` = 1); an index built before them still serves lookups, the
Origin panel then asks for a re-download. They do not change `SCHEMA_VERSION`.

Wiktionary content is CC BY-SA 4.0 (and GFDL); `ATTRIBUTION` is stored in the index and shown with every
lookup.
"""

from __future__ import annotations

import gzip
import json
import re
import sqlite3
from collections.abc import Iterable, Iterator
from pathlib import Path

SOURCES = {
    "de": "https://kaikki.org/dictionary/German/kaikki.org-dictionary-German.jsonl.gz",
}
ATTRIBUTION = ("Wiktionary (English edition), via kaikki.org (Ylönen, Wiktextract) · CC BY-SA 4.0 "
               "· https://en.wiktionary.org")
SCHEMA_VERSION = 2

SKIP_POS = {"name", "character", "symbol", "prefix", "suffix", "infix", "interfix", "circumfix",
            "affix", "punct", "romanization", "proverb"}
# Usage labels worth showing next to a sense (register, region, grammar the learner needs).
LABELS = ["informal", "colloquial", "formal", "slang", "vulgar", "derogatory", "humorous", "figuratively",
          "dated", "archaic", "rare", "regional", "Austria", "Switzerland", "Southern-Germany",
          "Northern-Germany", "transitive", "intransitive", "reflexive", "impersonal", "with-dative",
          "with-accusative", "with-genitive", "separable", "inseparable"]
# Inflection tags in display order; only these make up a form's note.
NOTE_TAGS = ["first-person", "second-person", "third-person", "nominative", "accusative", "dative",
             "genitive", "singular", "plural", "present", "preterite", "past", "subjunctive-i",
             "subjunctive-ii", "imperative", "participle", "infinitive", "zu", "comparative", "superlative"]
NOTE_TEXT = {"first-person": "1st person", "second-person": "2nd person", "third-person": "3rd person",
             "subjunctive-i": "subjunctive I", "subjunctive-ii": "subjunctive II", "zu": "zu-"}
SKIP_FORM_TAGS = {"table-tags", "inflection-template", "auxiliary", "includes-article", "diminutive",
                  "obsolete", "archaic", "romanization", "class", "error-unknown-tag"}
# Words a multi-word form is not keyed on (articles, pronouns, auxiliaries, "am", "zu").
FUNCTION_WORDS = {"am", "der", "die", "das", "des", "dem", "den", "ein", "eine", "einen", "einem", "einer",
                  "eines", "zu", "sich", "mich", "dich", "uns", "euch", "haben", "sein", "werden", "ich",
                  "du", "er", "sie", "es", "wir", "ihr", "man", "hat", "ist", "wird"}
AUXILIARIES = {"haben", "sein", "werden", "hat", "ist", "wird", "habe", "bin", "werde", "würde", "worden"}
MAX_SENSES = 6
GENDERS = {"masculine": "m", "feminine": "f", "neuter": "n"}

DDL = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
CREATE TABLE entries (
    id INTEGER PRIMARY KEY,
    word TEXT NOT NULL,
    key TEXT NOT NULL,          -- casefolded word
    pos TEXT NOT NULL,
    gender TEXT,                -- "m", "f", "n" or combinations like "m,n"
    genitive TEXT,
    plural TEXT,
    ipa TEXT,
    extra TEXT,                 -- JSON: verb principal parts or adjective comparison
    senses TEXT NOT NULL        -- JSON list of {g: gloss, l: [labels], ex: [de, en]}
);
CREATE TABLE notes (id INTEGER PRIMARY KEY, note TEXT UNIQUE NOT NULL);
CREATE TABLE forms (
    key TEXT NOT NULL,          -- casefolded form (main word of a multi-word form)
    word TEXT NOT NULL,         -- the lemma
    pos TEXT NOT NULL,
    rest TEXT NOT NULL,         -- other words of a multi-word form, space-separated, casefolded
    note INTEGER,               -- notes.id
    explicit INTEGER NOT NULL,  -- 1: Wiktionary has a "form of" page for it (ranks above table forms)
    PRIMARY KEY (key, word, pos, rest)
) WITHOUT ROWID;
CREATE TABLE etym (
    word TEXT NOT NULL,
    pos TEXT NOT NULL,
    text TEXT NOT NULL,         -- Wiktionary etymology text, cleaned
    info TEXT NOT NULL          -- JSON, see etym_info()
);
CREATE TABLE parts (
    part TEXT NOT NULL,         -- casefolded root word ("stehen")
    word TEXT NOT NULL,         -- a word formed from it ("verstehen")
    PRIMARY KEY (part, word)
) WITHOUT ROWID;
"""
ETYM_VERSION = 1


def fold(s: str) -> str:
    return s.casefold()


def stream_lines(url: str, *, timeout: float = 60) -> Iterator[bytes]:
    """The extract's JSON lines, decompressed on the fly; nothing is written to disk."""
    import httpx

    with httpx.stream("GET", url, follow_redirects=True, timeout=timeout) as r:
        r.raise_for_status()
        raw = _IterReader(r.iter_bytes(1 << 20))
        with gzip.GzipFile(fileobj=raw) as gz:  # type: ignore[arg-type]
            yield from gz


class _IterReader:
    """A minimal file object over an iterator of byte chunks, for GzipFile."""

    def __init__(self, chunks: Iterable[bytes]):
        self._it = iter(chunks)
        self._buf = b""
        self.read_bytes = 0

    def readable(self) -> bool:
        return True

    def read(self, n: int = -1) -> bytes:
        while n < 0 or len(self._buf) < n:
            try:
                chunk = next(self._it)
            except StopIteration:
                break
            self.read_bytes += len(chunk)
            self._buf += chunk
        if n < 0:
            out, self._buf = self._buf, b""
        else:
            out, self._buf = self._buf[:n], self._buf[n:]
        return out


def _note(tags: Iterable[str]) -> str:
    present = set(tags)
    return " ".join(NOTE_TEXT.get(t, t) for t in NOTE_TAGS if t in present)


def _head_forms(entry: dict) -> list[dict]:
    """Forms from the headword line (no `source`): genitive, plural, principal parts, comparison."""
    return [f for f in entry.get("forms") or [] if not f.get("source")]


def _first(forms: list[dict], *want: str) -> str | None:
    for f in forms:
        tags = set(f.get("tags") or [])
        if all(w in tags for w in want) and f.get("form") and f["form"] != "-":
            return f["form"]
    return None


def _gender(entry: dict) -> str | None:
    found: list[str] = []
    for s in entry.get("senses") or []:
        for t in s.get("tags") or []:
            g = GENDERS.get(t)
            if g and g not in found:
                found.append(g)
    if not found:
        for h in entry.get("head_templates") or []:
            if h.get("name") == "de-noun":
                first = str((h.get("args") or {}).get("1", "")).split(",")[0]
                found = [g for g in first.split("/") if g in ("m", "f", "n")]
    return ",".join(found) or None


def _ipa(entry: dict) -> str | None:
    for snd in entry.get("sounds") or []:
        if snd.get("ipa"):
            return snd["ipa"]
    return None


def _sense(s: dict, with_example: bool) -> dict | None:
    glosses = s.get("glosses") or s.get("raw_glosses")
    if not glosses:
        return None
    gloss = glosses[-1] if len(glosses) > 1 else glosses[0]  # nested senses: the most specific gloss
    out: dict = {"g": gloss}
    tags = set(s.get("tags") or [])
    labels = [t for t in LABELS if t in tags]
    if labels:
        out["l"] = labels
    if with_example:
        for ex in s.get("examples") or []:
            en = ex.get("english") or ex.get("translation")
            if ex.get("text") and en and len(ex["text"]) <= 160:
                out["ex"] = [ex["text"], en]
                break
    return out


def _is_form_of(s: dict) -> bool:
    """Inflected forms and alternative/obsolete spellings: they point at a lemma instead of meaning."""
    tags = s.get("tags") or []
    return bool(s.get("form_of") or s.get("alt_of")) or "form-of" in tags or "alt-of" in tags


def _form_rows(entry: dict) -> Iterator[tuple[str, str, str, str, str, int]]:
    """(key, lemma, pos, rest, note, explicit) for every inflected form this entry contributes."""
    word, pos = entry["word"], entry["pos"]
    for s in entry.get("senses") or []:
        if not _is_form_of(s):
            continue
        gloss = (s.get("glosses") or [""])[0]
        for target in [*(s.get("form_of") or []), *(s.get("alt_of") or [])]:
            lemma = target.get("word")
            if lemma and lemma != word:
                note = re.sub(r"\s+of\s+\S.*$", "", gloss) if " of " in gloss else ""
                if note.casefold() in ("", "inflection", "form"):  # "inflection of der:" says nothing
                    note = _note(s.get("tags") or [])
                for row in _keyed(word, lemma, pos, note[:60]):
                    yield (*row, 1)
    is_adj = pos == "adj"
    for f in entry.get("forms") or []:
        form = (f.get("form") or "").strip()
        tags = set(f.get("tags") or [])
        if not form or form == word or form == "-" or tags & SKIP_FORM_TAGS:
            continue
        if f.get("source") and "conjugation" not in f["source"] and "declension" not in f["source"] \
                and "inflection" not in f["source"]:
            continue
        for row in _keyed(form, word, pos, "" if is_adj else _note(tags)):
            yield (*row, 0)


def _keyed(form: str, lemma: str, pos: str, note: str) -> Iterator[tuple[str, str, str, str, str]]:
    tokens = [t for t in re.split(r"\s+", form.strip()) if t]
    if not tokens or len(tokens) > 3 or any(len(t) > 40 for t in tokens):
        return
    if len(tokens) == 1:
        yield fold(tokens[0]), lemma, pos, "", note
        return
    if any(fold(t) in AUXILIARIES for t in tokens):
        return  # compound tenses ("hat angefangen"): the participle alone is indexed already
    main = [i for i, t in enumerate(tokens) if fold(t) not in FUNCTION_WORDS]
    if not main:
        return
    rest = " ".join(fold(t) for i, t in enumerate(tokens) if i != main[0])
    yield fold(tokens[main[0]]), lemma, pos, rest, note


# ---- etymology (ETYM) ---------------------------------------------------------------------------------------

# Templates that name an older form or a source word: kind of link → template names.
CHAIN_TEMPLATES = {"inh": {"inh", "inh+", "inherited"}, "der": {"der", "der+", "derived", "uder"},
                   "bor": {"bor", "bor+", "borrowed", "lbor", "ubor", "slbor", "learned borrowing"},
                   "cal": {"cal", "calque", "clq"}}
AFFIX_TEMPLATES = {"af", "affix", "compound", "com", "com+", "surf", "surface analysis", "confix", "blend"}
BASE_TEMPLATES = {"verbal noun of", "deverbal", "back-form", "clipping"}
MAX_CHAIN = 6
MAX_RELATED = 60


def clean_etymology(text: str) -> str:
    """Drop the "Etymology tree" / "PIE word" blocks (bare "Language form" lines) kaikki puts before the prose."""
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    if len(lines) <= 1:
        return lines[0] if lines else ""
    keep = [ln for ln in lines if ln not in ("Etymology tree", "PIE word")
            and (re.search(r'[.,;:(“”"]', ln) or len(ln.split()) > 6 or "+" in ln)]
    return "\n".join(keep or lines[-1:])


def _args(t: dict) -> list[str]:
    a = t.get("args") or {}
    return [str(a[str(i)]).strip() for i in range(1, 12) if str(i) in a and str(a[str(i)]).strip()]


def _template_parts(t: dict, lang: str) -> list[str] | None:
    """The parts a word was formed from, hyphens marking affixes ("ver-", "stehen"), or None."""
    name = t.get("name") or ""
    args = _args(t)
    if not args or args[0] != lang:
        return None
    rest = args[1:]
    if name in ("prefix", "pre") and len(rest) >= 2:
        return [p if p.endswith("-") else p + "-" for p in rest[:-1]] + [rest[-1]]
    if name in ("suffix", "suf") and len(rest) >= 2:
        return [rest[0]] + [p if p.startswith("-") else "-" + p for p in rest[1:]]
    if name in AFFIX_TEMPLATES and len(rest) >= 2:
        return rest
    if name == "ety" and rest and rest[0] in (":af", ":affix", ":compound", ":surf") and len(rest) >= 3:
        return [p.split(":", 1)[-1] if ":" in p and not p.startswith(":") else p for p in rest[1:]]
    return None


def _chain_kind(name: str) -> str | None:
    for kind, names in CHAIN_TEMPLATES.items():
        if name in names:
            return kind
    return None


def etym_info(entry: dict) -> dict:
    """What an entry's etymology templates and term lists say, compactly:

    o: language code of the first source (gmh, la, fr …), k: inh/der/bor/cal, ch: chain of older forms
    ("Middle High German hërze"), en: English cognates, root: PIE root, p: parts (["ver-", "stehen"]),
    b: base word (Abfahrt → abfahren), d: derived terms, r: related terms. Empty keys are left out.
    """
    lang = entry.get("lang_code") or ""
    info: dict = {}
    chain: list[str] = []
    en: list[str] = []
    for t in entry.get("etymology_templates") or []:
        name = t.get("name") or ""
        args = _args(t)
        kind = _chain_kind(name)
        if kind and len(args) >= 3 and args[0] == lang:
            if "o" not in info:
                info["o"], info["k"] = args[1], kind
            exp = (t.get("expansion") or "").strip()
            exp = re.sub(r"^(Borrowed|Learned borrowing|Calque|Inherited|Derived)( from| of)? ", "", exp, flags=re.I)
            if exp and exp not in chain and len(exp) < 80:
                chain.append(exp)
        elif name == "ety" and len(args) >= 3 and args[1] in (":inh", ":bor", ":der", ":lbor", ":bor+"):
            src = args[2]
            if ":" in src and "o" not in info:
                info["o"], info["k"] = src.split(":", 1)[0], {":inh": "inh", ":der": "der"}.get(args[1], "bor")
        elif name in ("cog", "cognate", "ncog", "noncog") and len(args) >= 2 and args[0] == "en":
            if args[1] not in en and name in ("cog", "cognate"):
                en.append(args[1])
        elif name == "root" and len(args) >= 3 and args[1] == "ine-pro" and "root" not in info:
            info["root"] = args[2]
        elif name in BASE_TEMPLATES and len(args) >= 2 and args[0] == lang and "b" not in info:
            info["b"] = args[1]
        if "p" not in info and (parts := _template_parts(t, lang)):
            info["p"] = parts[:5]
    if chain:
        info["ch"] = chain[:MAX_CHAIN]
    if en:
        info["en"] = en[:4]
    for key, field in (("d", "derived"), ("r", "related")):
        words = [d["word"] for d in entry.get(field) or [] if isinstance(d, dict) and d.get("word")
                 and " " not in d["word"].strip() and len(d["word"]) <= 40]
        if words:
            info[key] = list(dict.fromkeys(words))[:MAX_RELATED]
    return info


def etym_rows(entry: dict) -> tuple[tuple[str, str, str, str] | None, list[tuple[str, str]]]:
    """(etym row or None, parts rows) for an entry."""
    word, pos = entry.get("word") or "", entry.get("pos") or ""
    text = clean_etymology(entry.get("etymology_text") or "")
    info = etym_info(entry)
    row = (word, pos, text[:2000], json.dumps(info, ensure_ascii=False, separators=(",", ":"))) \
        if text or info else None
    roots = [p for p in info.get("p", []) if not p.startswith("-") and not p.endswith("-")]
    if "b" in info:
        roots.append(info["b"])
    links = [(fold(r), word) for r in dict.fromkeys(roots) if r and r != word and " " not in r]
    # Wiktionary's "derived terms" of a word are formed from it too.
    links += [(fold(word), d) for d in info.get("d", []) if d != word]
    return row, links


def entry_row(entry: dict) -> dict | None:
    """The `entries` row for a lemma, or None (form-of-only entries, names, symbols)."""
    pos = entry.get("pos") or ""
    if pos in SKIP_POS or not entry.get("word"):
        return None
    real = [s for s in entry.get("senses") or [] if not _is_form_of(s)]
    senses = [x for i, s in enumerate(real) if (x := _sense(s, with_example=i < 3))][:MAX_SENSES]
    if not senses:
        return None
    head = _head_forms(entry)
    extra: dict = {}
    genitive = plural = gender = None
    if pos == "noun":
        gender = _gender(entry)
        genitive = _first(head, "genitive")
        plural = _first(head, "plural")
    elif pos == "verb":
        for key, tags in (("pres3", ("present", "third-person")), ("past", ("past",)),
                          ("pp", ("participle", "past"))):
            if (v := _first(head, *tags)) is not None:
                extra[key] = v
        aux = [f["form"] for f in entry.get("forms") or [] if "auxiliary" in (f.get("tags") or [])
               and f.get("form") in ("haben", "sein")]
        if aux:
            extra["aux"] = "/".join(dict.fromkeys(aux))
    elif pos in ("adj", "adv"):
        for key, tag in (("comp", "comparative"), ("sup", "superlative")):
            if (v := _first(head, tag)) is not None:
                extra[key] = v
    return {"word": entry["word"], "key": fold(entry["word"]), "pos": pos, "gender": gender,
            "genitive": genitive, "plural": plural, "ipa": _ipa(entry),
            "extra": json.dumps(extra, ensure_ascii=False) if extra else None,
            "senses": json.dumps(senses, ensure_ascii=False, separators=(",", ":"))}


def build(lines: Iterable[bytes | str], out: Path, *, lang: str, source: str = "",
          progress=None) -> dict:
    """Index `lines` (kaikki JSONL) into a fresh SQLite file at `out` (written to `out.part` first)."""
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_suffix(out.suffix + ".part")
    part.unlink(missing_ok=True)
    db = sqlite3.connect(part)
    db.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;" + DDL)
    notes: dict[str, int] = {}
    n_lines = n_entries = 0
    for raw in lines:
        n_lines += 1
        try:
            entry = json.loads(raw)
        except ValueError:
            continue
        if entry.get("lang_code") != lang:
            continue
        row = entry_row(entry)
        if row is not None:
            db.execute("INSERT INTO entries (word, key, pos, gender, genitive, plural, ipa, extra, senses) "
                       "VALUES (:word, :key, :pos, :gender, :genitive, :plural, :ipa, :extra, :senses)", row)
            n_entries += 1
        if entry.get("pos") in SKIP_POS:
            continue
        if row is not None:
            erow, links = etym_rows(entry)
            if erow:
                db.execute("INSERT INTO etym VALUES (?, ?, ?, ?)", erow)
            if links:
                db.executemany("INSERT OR IGNORE INTO parts VALUES (?, ?)", links)
        rows = []
        for key, lemma, pos, rest, note, explicit in _form_rows(entry):
            nid = None
            if note:
                nid = notes.get(note)
                if nid is None:
                    nid = notes[note] = len(notes) + 1
                    db.execute("INSERT INTO notes (id, note) VALUES (?, ?)", (nid, note))
            rows.append((key, lemma, pos, rest, nid, explicit))
        if rows:
            # The same form from a "form of" page and from a table: keep the page's note and flag.
            db.executemany("INSERT INTO forms VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET "
                           "note = CASE WHEN excluded.explicit > explicit OR note IS NULL "
                           "THEN coalesce(excluded.note, note) ELSE note END, "
                           "explicit = max(explicit, excluded.explicit)", rows)
        if progress and n_lines % 20000 == 0:
            progress(n_lines, n_entries)
    db.execute("CREATE INDEX entries_key ON entries (key)")
    db.execute("CREATE INDEX entries_word ON entries (word)")
    db.execute("CREATE INDEX etym_word ON etym (word)")
    n_forms = db.execute("SELECT count(*) FROM forms").fetchone()[0]
    meta = {"schema": str(SCHEMA_VERSION), "lang": lang, "source": source, "attribution": ATTRIBUTION,
            "entries": str(n_entries), "forms": str(n_forms), "etym": str(ETYM_VERSION)}
    db.executemany("INSERT INTO meta VALUES (?, ?)", meta.items())
    db.commit()
    db.execute("VACUUM")
    db.close()
    part.replace(out)
    return {"lines": n_lines, "entries": n_entries, "forms": n_forms, "bytes": out.stat().st_size}
