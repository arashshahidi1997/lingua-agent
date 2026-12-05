"""Build the lemma frequency list behind the vocabulary estimate (STATS).

    .venv/bin/python tools/build_freq.py de_50k.txt path/to/dict/de.sqlite [--top 10000]

Input 1 is Hermit Dave's FrequencyWords list for German, 2018 edition (word forms from OpenSubtitles, one
"form count" pair per line):
https://github.com/hermitdave/FrequencyWords/blob/master/content/2018/de/de_50k.txt
Its content is CC BY-SA 4.0 (the repository's code is MIT).

Input 2 is the app's own word index (`lingua-agent dict build de`, from Wiktionary via kaikki.org,
CC BY-SA 4.0). It turns forms into lemmas ("geht" → gehen) and drops what is not a German word
(names, English, typos, clipped forms), since the vocabulary estimate counts dictionary words.

Output: src/lingua_agent/course/data/freq/de.tsv, the most frequent lemmas with their summed form counts,
under CC BY-SA 4.0 (share-alike from both inputs). See the README in that folder.
"""

from __future__ import annotations

import argparse
import re
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "lingua_agent" / "course" / "data" / "freq"
SKIP_POS = {"name", "character", "symbol", "prefix", "suffix", "infix", "interfix", "circumfix", "affix",
            "punct", "romanization", "proverb", "abbrev", "phrase", "contraction"}
FUNCTION_POS = {"pron", "article", "det", "prep", "conj", "adv", "particle", "intj", "num"}
FRINGE = re.compile(r"ungrammatical|obsolete|dialect|nonstandard|archaic|misspelling|alternative", re.I)
WORD = re.compile(r"^[a-zäöüß]+(?:-[a-zäöüß]+)?$")

HEADER = """\
# German lemma frequency list for the lingua vocabulary estimate (STATS).
# Source: Hermit Dave, FrequencyWords (OpenSubtitles 2018, de_50k), CC BY-SA 4.0,
#   https://github.com/hermitdave/FrequencyWords
# Forms mapped to lemmas with Wiktionary (English edition) via kaikki.org, CC BY-SA 4.0.
# This file: CC BY-SA 4.0. Built by tools/build_freq.py. Columns: rank, lemma, part of speech, count.
"""


def build(freq_path: Path, dict_path: Path, top: int) -> tuple[list[tuple[str, str, int]], float]:
    forms: list[tuple[str, int]] = []
    for line in freq_path.read_text("utf-8").splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1].isdigit():
            forms.append((parts[0].casefold(), int(parts[1])))
    rank = {f: i for i, (f, _) in enumerate(forms)}

    conn = sqlite3.connect(f"file:{dict_path}?mode=ro", uri=True)
    lemma_rows: dict[str, list[tuple[str, str, int]]] = defaultdict(list)   # key → [(word, pos, senses)]
    for word, key, pos, senses in conn.execute("SELECT word, key, pos, senses FROM entries"):
        if pos not in SKIP_POS:
            # Weight: number of senses, but a usage note like "Ungrammatical" or "obsolete" counts for little.
            weight = senses.count('"g":') if not FRINGE.search(senses[:120]) else 0
            lemma_rows[key].append((word, pos, weight))
    form_of: dict[str, list[tuple[str, int]]] = defaultdict(list)       # form key → [(lemma key, explicit)]
    for key, word, pos, explicit in conn.execute("SELECT key, word, pos, explicit FROM forms WHERE rest = ''"):
        lk = word.casefold()
        if pos not in SKIP_POS and lk in lemma_rows:
            form_of[key].append((lk, explicit))

    counts: dict[str, int] = defaultdict(int)
    total = mapped = 0
    for form, n in forms:
        total += n
        if not WORD.match(form) or len(form) < 2 and form not in {"a", "o"}:
            continue
        cands = [c for c in form_of.get(form, []) if c[0] != form]
        # Of the lemmas this is a form of, the one that is itself most frequent ("geht" → gehen), explicit first.
        best = min(cands, key=lambda c: (rank.get(c[0], 10**9), -c[1]))[0] if cands else None
        if form in lemma_rows:
            lemma = form
            if best is not None:
                r, rb = rank[form], rank.get(best, 10**9)
                noun_only = all(p == "noun" for _, p, _ in lemma_rows[form])
                # "habe" is haben, not the rare noun Habe; "Haus" stays Haus (hausen is rare); "des" → das.
                if rb <= r or (noun_only and rb <= 3 * r + 50):
                    lemma = best
        elif best is not None:
            lemma = best
        else:
            continue
        counts[lemma] += n
        mapped += n

    ranked = sorted(counts.items(), key=lambda kv: -kv[1])[:top]
    out = []
    for key, n in ranked:
        rows = lemma_rows[key]
        # One display word per key: a function word first ("ich", "weg"), else the entry with the most senses
        # ("Sonne", not the dialect pronoun "sonne").
        top = max(r[2] for r in rows)
        word, pos, _ = max(rows, key=lambda r: (r[1] in FUNCTION_POS and 3 * r[2] > top, r[2], r[0] == key))
        out.append((word, pos, n))
    return out, mapped / total if total else 0.0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("freq", type=Path)
    ap.add_argument("dict", type=Path)
    ap.add_argument("--top", type=int, default=10_000)
    ap.add_argument("--lang", default="de")
    args = ap.parse_args()
    rows, coverage = build(args.freq, args.dict, args.top)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{args.lang}.tsv"
    with path.open("w", encoding="utf-8") as f:
        f.write(HEADER)
        for i, (word, pos, n) in enumerate(rows, 1):
            f.write(f"{i}\t{word}\t{pos}\t{n}\n")
    print(f"{path}: {len(rows)} lemmas; {coverage:.1%} of the corpus tokens mapped to dictionary words")


if __name__ == "__main__":
    main()
