"""The Origin panel (ETYM): where a German word comes from, what it is made of, and its word family.

Everything here is read from the local Wiktionary index (`etym` and `parts` tables, see build.py) and a small
authored table of German affixes (`data/affixes-de.yaml`, original wording). No model is involved; the
"Tell me the story" text is separate (story.py).

- `source`: inherited (Germanic) / borrowed from Latin, French … / formed in German, from the first etymology
  template; the chain of older forms; English cognates; the PIE root.
- `parts`: the word split into prefix + root + suffix with what each part does. Wiktionary's own analysis
  (ver- + stehen, bestellen + -ung) is expanded one level down (Bestellung = be- + stellen + -ung). Without
  one, the app tries the affix table against the index and says the split is its own guess.
- `root` and `family`: the base word the word was formed from (Bestellung → bestellen → stellen) and the
  words formed from that root, from the parts table and Wiktionary's derived/related terms.
- `links`: Your Daily German (site search), DWDS (with Pfeifer's etymological dictionary), Etymonline (for
  the English cognate) and the Wiktionary page itself (the source, CC BY-SA).
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

import yaml
from pydantic import BaseModel, Field

from ..config import Settings
from . import lookup as L

AFFIX_FILE = Path(__file__).parent / "data" / "affixes-de.yaml"
MAX_FAMILY = 36
MAX_DEPTH = 3

GERMANIC = {"gem-pro", "gmw-pro", "goh", "gmh", "gml", "osx", "odt", "dum", "nl", "nds", "gsw", "bar", "yi",
            "gmq-pro", "gme-pro", "ang", "enm", "non", "got"}
LATIN = {"la", "la-lat", "la-vul", "la-med", "la-ecc", "la-new", "la-late", "la-cla", "ML.", "LL.", "VL.",
         "NL.", "itc-pro"}
FRENCH = {"fr", "frm", "fro", "xno", "frc"}
GREEK = {"grc", "el", "gkm", "grc-koi"}
LANG_NAMES = {"gmh": "Middle High German", "goh": "Old High German", "gml": "Middle Low German",
              "nds": "Low German", "nl": "Dutch", "dum": "Middle Dutch", "gem-pro": "Proto-Germanic",
              "gmw-pro": "Proto-West Germanic", "la": "Latin", "la-lat": "Late Latin", "la-vul": "Vulgar Latin",
              "la-med": "Medieval Latin", "la-new": "New Latin", "ML.": "Medieval Latin", "LL.": "Late Latin",
              "NL.": "New Latin", "fr": "French", "frm": "Middle French", "fro": "Old French", "grc": "Ancient Greek",
              "el": "Greek", "it": "Italian", "en": "English", "es": "Spanish", "pt": "Portuguese",
              "ar": "Arabic", "tr": "Turkish", "cs": "Czech", "pl": "Polish", "ru": "Russian", "yi": "Yiddish",
              "he": "Hebrew", "fa": "Persian", "hu": "Hungarian", "ja": "Japanese", "sla-pro": "Proto-Slavic"}
GROUP_LABEL = {"germanic": "Germanic", "latin": "Latin", "french": "French", "greek": "Greek",
               "english": "English", "formed": "Formed in German", "other": "Other languages"}
FURTHER = re.compile(r"\b(?:from|of) (?:Late |Medieval |Vulgar |Classical |New |Old |Middle )?(Latin|French|"
                     r"Ancient Greek|Greek|Italian)\b")


# ---- the affix table ----------------------------------------------------------------------------------------

class Affix(BaseModel):
    form: str
    kind: str                       # prefix | suffix | interfix
    separable: bool | str | None = None
    idea: str = ""
    does: str = ""
    makes: str = ""
    english: str = ""
    origin: str = "germanic"
    examples: list[str] = Field(default_factory=list)

    @property
    def core(self) -> str:
        return self.form.strip("-").casefold()


@lru_cache(maxsize=1)
def affixes() -> dict[str, Affix]:
    """form ("ver-", "-ung") → Affix."""
    data = yaml.safe_load(AFFIX_FILE.read_text("utf-8"))
    return {a["form"]: Affix(**a) for a in data["affixes"]}


def _affix(text: str, *, last: bool) -> Affix | None:
    """The affix a part of Wiktionary's analysis stands for: "ver-", "-ung", or a bare "unter" before a root."""
    table = affixes()
    t = text.strip()
    if t in table:
        return table[t]
    if t.endswith("-") or t.startswith("-"):
        return None
    if not last and f"{t.casefold()}-" in table:
        return table[f"{t.casefold()}-"]
    return None


# ---- the answer ---------------------------------------------------------------------------------------------

class Part(BaseModel):
    text: str                       # "ver-", "stehen", "-ung"
    kind: str                       # prefix | suffix | interfix | root
    meaning: str = ""               # affix: its idea; root: its first English sense
    does: str = ""                  # affix: what it does to the word
    makes: str = ""                 # suffix: what comes out
    separable: bool | str | None = None
    english: str = ""
    origin: str = ""


class FamilyWord(BaseModel):
    word: str
    pos: str
    pos_label: str
    article: str | None = None
    gloss: str = ""


class Link(BaseModel):
    label: str
    url: str
    note: str = ""


class Source(BaseModel):
    group: str                      # germanic | latin | french | greek | english | formed | other
    label: str                      # "inherited, back through Middle High German" (the chip shows the group)
    further: str | None = None      # "Latin" when the text says the older form came from Latin


class Origin(BaseModel):
    word: str
    pos: str
    available: bool                 # the index has etymology data (built with ETYM)
    gloss: str = ""                 # the word's first English sense
    found: bool = False             # this word has an etymology or an analysis
    text: str = ""                  # Wiktionary's etymology, cleaned
    source: Source | None = None
    chain: list[str] = Field(default_factory=list)
    english: list[str] = Field(default_factory=list)
    english_of: str | None = None   # the word the cognates belong to (this word or its root)
    pie_root: str | None = None
    parts: list[Part] = Field(default_factory=list)
    parts_guessed: bool = False     # split by the app's affix table, not by Wiktionary
    base: str | None = None         # the word it was made from, when that is not the root (bestellen)
    root: str | None = None         # the root the family hangs on (stellen)
    root_source: Source | None = None
    family: list[FamilyWord] = Field(default_factory=list)
    links: list[Link] = Field(default_factory=list)
    attribution: str = ""
    affix_note: str = "Affix notes: lingua-agent (original, CC BY 4.0)"


def _has_etym(db: L._Db) -> bool:
    return db.meta.get("etym") is not None


def _etym(conn, word: str, pos: str | None = None) -> tuple[str, dict] | None:
    rows = conn.execute("SELECT pos, text, info FROM etym WHERE word = ?", (word,)).fetchall()
    if not rows and word[:1].isupper():
        rows = conn.execute("SELECT pos, text, info FROM etym WHERE word = ?", (word.lower(),)).fetchall()
    if not rows:
        return None
    best = next((r for r in rows if r[0] == pos), None) or max(rows, key=lambda r: len(r[2]) + len(r[1]))
    return best[1], json.loads(best[2])


def _entry_row(conn, word: str):
    """(word, pos, gender, senses JSON) of the best entry for an exact lemma, or None."""
    rows = conn.execute("SELECT word, pos, gender, senses FROM entries WHERE word = ?", (word,)).fetchall()
    if not rows:
        return None
    return max(rows, key=lambda r: len(r[3]))


def _gloss(conn, word: str) -> str:
    row = _entry_row(conn, word)
    if not row:
        return ""
    senses = json.loads(row[3])
    return (senses[0]["g"] if senses else "")[:90]


def _group(code: str) -> str:
    if code in GERMANIC:
        return "germanic"
    if code in LATIN or code.startswith("la-"):
        return "latin"
    if code in FRENCH:
        return "french"
    if code in GREEK:
        return "greek"
    if code in ("en", "enm"):
        return "english"
    return "other"


def _source(info: dict, text: str) -> Source | None:
    code, kind = info.get("o"), info.get("k")
    if not code:
        if info.get("p") or info.get("b"):
            return Source(group="formed", label="Formed in German from its parts")
        return None
    group = _group(code)
    name = LANG_NAMES.get(code) or (info.get("ch") or [""])[0].rsplit(" ", 1)[0] or "another language"
    if kind == "inh":
        label = f"inherited, back through {name}" if group == "germanic" else f"Inherited from {name}"
    elif kind == "bor":
        label = f"Borrowed from {name}"
    elif kind == "cal":
        label = f"A loan translation of {name}"
    else:
        label = f"From {name}"
    further = None
    if group == "germanic" and (m := FURTHER.search(text or "")):
        further = m.group(1)
    if group == "germanic" and kind == "der":
        label = f"from {name}"
    return Source(group=group, label=label, further=further)


def _root_part(conn, word: str) -> Part:
    return Part(text=word, kind="root", meaning=_gloss(conn, word))


def _affix_part(a: Affix, text: str) -> Part:
    kind = a.kind
    return Part(text=a.form, kind=kind, meaning=a.idea,
                does=a.does, makes=a.makes, separable=a.separable, english=a.english, origin=a.origin)


def _split(conn, word: str, depth: int = 0, seen: frozenset[str] = frozenset()) -> list[Part] | None:
    """Wiktionary's analysis of `word`, with a single-root base expanded (bestellen + -ung → be- + stellen + -ung)."""
    seen = seen | {word.casefold()}
    found = _etym(conn, word)
    parts = (found[1].get("p") if found else None) or []
    if len(parts) < 2:
        return None
    out: list[Part] = []
    for i, text in enumerate(parts):
        a = _affix(text, last=i == len(parts) - 1)
        if a:
            out.append(_affix_part(a, text))
            continue
        if text.startswith("-") or text.endswith("-"):
            out.append(Part(text=text, kind="suffix" if text.startswith("-") else "prefix"))
            continue
        sub = _split(conn, text, depth + 1, seen) if depth < MAX_DEPTH - 1 and text.casefold() not in seen else None
        roots = [p.text.casefold() for p in sub or [] if p.kind == "root"]
        if sub and len(roots) == 1 and roots[0] not in seen and len(roots[0]) < len(text):
            out.extend(sub)
        else:
            out.append(_root_part(conn, text))
    return out


def _exists(conn, word: str) -> str | None:
    """The lemma as indexed (case as in the index) when `word` is an entry, else None."""
    for w in dict.fromkeys([word, word.lower(), word[:1].upper() + word[1:]]):
        if conn.execute("SELECT 1 FROM entries WHERE word = ? LIMIT 1", (w,)).fetchone():
            return w
    return None


def _guess(conn, word: str) -> list[Part] | None:
    """Split by the affix table when Wiktionary gives no analysis: a suffix whose stem (+en) is a word, then a
    prefix whose rest is a word. Only splits where the remaining base is in the index."""
    table = affixes()
    folded = word.casefold()
    suffix: Affix | None = None
    base = word
    for a in sorted((a for a in table.values() if a.kind == "suffix"), key=lambda a: -len(a.core)):
        if folded.endswith(a.core) and len(folded) - len(a.core) >= 3:
            stem = word[: len(word) - len(a.core)]
            hit = next((w for c in (stem + "en", stem + "n", stem) if (w := _exists(conn, c))), None)
            if hit and hit.casefold() != folded:
                suffix, base = a, hit
                break
    prefix: Affix | None = None
    for a in sorted((a for a in table.values() if a.kind == "prefix"), key=lambda a: -len(a.core)):
        bf = base.casefold()
        if bf.startswith(a.core) and len(bf) - len(a.core) >= 3:
            rest = _exists(conn, base[len(a.core):])
            if rest:
                prefix, base = a, rest
                break
    if not suffix and not prefix:
        return None
    out = [_affix_part(prefix, prefix.form)] if prefix else []
    out.append(_root_part(conn, base))
    if suffix:
        out.append(_affix_part(suffix, suffix.form))
    return out


def root_of(conn, word: str, depth: int = 0) -> str:
    """The base a word was formed from, followed down while there is exactly one (Bestellung → stellen)."""
    found = _etym(conn, word)
    if not found or depth >= 4:
        return word
    info = found[1]
    cands = [info["b"]] if info.get("b") else [p for i, p in enumerate(info.get("p") or [])
                                                if not p.startswith("-") and not p.endswith("-")
                                                and not _affix(p, last=i == len(info["p"]) - 1)]
    if len(cands) != 1 or not _exists(conn, cands[0]) or cands[0].casefold() == word.casefold():
        return word
    return root_of(conn, _exists(conn, cands[0]) or cands[0], depth + 1)


def family(conn, root: str, exclude: str, limit: int = MAX_FAMILY) -> list[FamilyWord]:
    """Words formed from `root`: the parts table (one level, plus suffix derivations of those), and Wiktionary's
    derived and related terms. Only single words that are entries in the index."""
    stem = _stem(root)
    first = [r[0] for r in conn.execute("SELECT word FROM parts WHERE part = ?", (root.casefold(),))]
    found = _etym(conn, root)
    if found:
        # "related terms" can be merely related in meaning (schreiben: lesen): keep those sharing the stem.
        first += found[1].get("d", []) + [r for r in found[1].get("r", []) if stem in r.casefold()]
    words = list(dict.fromkeys(first))
    second: list[str] = []
    for w in words[:80]:
        for (x,) in conn.execute("SELECT word FROM parts WHERE part = ?", (w.casefold(),)):
            if len(x) <= len(w) + 5:          # suffix derivations (bestellen → Bestellung), not long compounds
                second.append(x)
    candidates = list(dict.fromkeys([root, *words, *second]))
    endings = {"", "e", "en", "er", "t", "ung", "s"} | {a.core for a in affixes().values() if a.kind == "suffix"}
    endings |= {e + "s" for e in endings} | {"e" + e for e in endings}
    prefixes = {a.core for a in affixes().values() if a.kind == "prefix" and a.core not in ("un", "ur", "ge")}
    out: list[tuple[tuple, FamilyWord]] = []
    for w in candidates:
        if w.casefold() == exclude.casefold() or " " in w or w.startswith("-") or w.endswith("-") or "-" in w:
            continue
        row = _entry_row(conn, w)
        if not row:
            continue
        word, pos, gender, senses = row
        s = json.loads(senses)
        article = L.ARTICLES.get(gender) if gender and "," not in gender else None
        if any(lab in ("vulgar", "derogatory") for lab in (s[0].get("l", []) if s else [])):
            continue
        wf = word.casefold()
        # Prefix verbs (anstehen), prefixed nouns and adjectives (Zustand, Bestellung), short derivations
        # (Stellung, freundlich), then compounds.
        rf = root.casefold()
        kind = 0 if wf.endswith(rf) and wf[: len(wf) - len(rf)] in prefixes \
            else 1 if wf.startswith(stem) and wf[len(stem):] in endings \
            else 2 if any(wf.startswith(p) for p in prefixes) \
            else 3 if wf.endswith(rf) else 4
        rank = (0 if w == root else 1, kind, 0 if w in words else 1, len(word), -len(s))
        out.append((rank, FamilyWord(word=word, pos=pos, pos_label=L.POS_LABEL.get(pos, pos), article=article,
                                     gloss=(s[0]["g"] if s else "")[:70])))
    out.sort(key=lambda x: x[0])
    # A balanced family: prefix verbs alone would fill the list (stellen has forty), so each part of speech
    # gets its share; the panel groups them.
    quota = {"verb": limit // 2, "noun": limit * 3 // 8}
    taken: dict[str, int] = {}
    picked: list[FamilyWord] = []
    for _, f in out:
        group = f.pos if f.pos in quota else "other"
        if taken.get(group, 0) < quota.get(group, limit - sum(quota.values())):
            taken[group] = taken.get(group, 0) + 1
            picked.append(f)
    return picked


def _stem(word: str) -> str:
    """The stem a family shares: stehen → steh, stellen → stell, Freund → freund."""
    w = word.casefold()
    for end in ("eln", "ern", "en", "n"):
        if w.endswith(end) and len(w) - len(end) >= 3:
            return w[: len(w) - len(end)]
    return w


def links(word: str, english: list[str]) -> list[Link]:
    q = quote(word)
    out = [Link(label="Your Daily German", url=f"https://www.yourdailygerman.com/?s={q}",
                note="word families explained as a story (site search)"),
           Link(label="DWDS", url=f"https://www.dwds.de/wb/{q}", note="German dictionary with Pfeifer's etymology"),
           Link(label="Wiktionary", url=f"https://en.wiktionary.org/wiki/{q}#German", note="the source of the etymology")]
    for e in english[:1]:
        out.insert(2, Link(label="Etymonline", url=f"https://www.etymonline.com/word/{quote(e)}",
                           note=f"the English cognate “{e}”"))
    return out


def origin(settings: Settings, lang: str, word: str, pos: str | None = None) -> Origin | None:
    """The Origin panel for a lemma; None when no dictionary is installed."""
    db = L._open(L.db_path(settings, lang))
    if db is None:
        return None
    word = word.strip()[:60]
    out = Origin(word=word, pos=pos or "", available=_has_etym(db), attribution=db.meta.get("attribution", ""),
                 links=links(word, []))
    if not out.available or not word:
        return out
    conn = db.conn
    found = _etym(conn, word, pos)
    text, info = found if found else ("", {})
    parts = _split(conn, word) or []
    guessed = False
    if not parts:
        parts = _guess(conn, word) or []
        guessed = bool(parts)
    root = root_of(conn, word)
    if root == word and guessed:
        roots = [p.text for p in parts if p.kind == "root"]
        root = root_of(conn, roots[0]) if len(roots) == 1 else word
    base = info.get("b") or next((p for i, p in enumerate(info.get("p") or [])
                                  if not p.startswith("-") and not p.endswith("-")
                                  and not _affix(p, last=i == len(info["p"]) - 1)), None)
    out.found = bool(text or info or parts)
    out.gloss = _gloss(conn, word)
    out.text = text
    out.source = _source(info, text)
    out.chain = info.get("ch", [])
    out.english = info.get("en", [])
    out.english_of = word if out.english else None
    out.pie_root = info.get("root")
    out.parts = parts
    out.parts_guessed = guessed
    out.root = root if root.casefold() != word.casefold() else None
    out.base = base if base and out.root and base.casefold() != root.casefold() else None
    if out.root:
        rf = _etym(conn, root)
        if rf:
            out.root_source = _source(rf[1], rf[0])
            if not out.english and rf[1].get("en"):
                out.english, out.english_of = rf[1]["en"], root
            if not out.pie_root:
                out.pie_root = rf[1].get("root")
    out.family = family(conn, root, exclude=word)
    out.links = links(word, out.english)
    return out
