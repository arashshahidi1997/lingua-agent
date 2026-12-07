"""Check that the app's offline answer checking matches the server's (OFF, docs/adr/0001-offline-first.md).

Builds cases from every Grammar Lab task, phrase exercise and Wortfamilien drill of the German and Persian
courses (right answers, capitals, umlaut spellings, Arabic ي/ك, ZWNJ, transliteration, wrong answers), marks
them with the Python checkers, then runs web/src/lib/offline-check.ts on them with Node (type stripping, no
build) and reports any case where the verdict or the note differs.

    PYTHONPATH=src python tools/offline_check_parity.py      # needs node >= 22.6
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from lingua_agent.course import families as F
from lingua_agent.course import grammar as G
from lingua_agent.course import phrases as P

ROOT = Path(__file__).resolve().parents[1]
COURSES = ["de-en-b1", "fa-en-a1"]


def variants(a: str, tr: str | None = None) -> set[str]:
    out = {a, a.lower(), a.upper(), a + ".", " " + a + "  ", a.replace(" ", "  "), "xyz", a[:-1] or a,
           a.replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss"),
           a.replace("ی", "ي").replace("ک", "ك"), a.replace(" ", "‌")}
    if tr:
        out |= {tr, tr.upper(), tr.replace("a", "â"), tr.replace(" ", "-")}
    return out


def cases() -> list[dict]:
    out: list[dict] = []
    for cid in COURSES:
        lang = cid.split("-")[0]
        if gd := G.load(cid):
            for t in gd.topics:
                for task in t.tasks:
                    key = {"kind": task.kind, "answer": task.answer, "answer_tr": task.answer_tr,
                           "accept": task.accept, "mode": task.mode}
                    for g in variants(task.answer, task.answer_tr) | set(task.accept) | set(task.choices):
                        ok, note = G.check_answer(task, g, lang)
                        out.append({"k": "g", "lang": lang, "task": key, "given": g, "ok": ok, "note": note})
        if book := P.load(cid):
            for s in book.sets:
                for e in s.exercises:
                    key = {"kind": e.kind, "answer": e.answer, "accept": e.accept, "choices": e.choices, "why": e.why}
                    for g in variants(e.answer) | set(e.accept) | set(e.choices):
                        ok, note = P.check(e, g, lang)
                        out.append({"k": "p", "lang": lang, "ex": key, "given": g, "ok": ok, "note": note})
        if fb := F.load(cid):
            for f in fb.families:
                for d in f.drills:
                    for g in set(d.choices) | {" " + d.answer + " "}:
                        out.append({"k": "f", "d": {"answer": d.answer, "gloss": d.gloss, "why": d.why},
                                    "given": g, "ok": F.check(d, g)})
    return out


RUNNER = """
import { readFileSync } from 'node:fs'
const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'))
let bad = 0
for (const c of cases) {
  let ok: boolean, note: string | null = null
  if (c.k === 'g') [ok, note] = checkGrammar(c.task, c.given, c.lang)
  else if (c.k === 'p') [ok, note] = checkPhrase(c.ex, c.given, c.lang)
  else ok = checkDrill(c.d, c.given)
  if (ok !== c.ok || (c.k !== 'f' && (note ?? null) !== (c.note ?? null))) {
    bad++
    if (bad <= 10) console.log(JSON.stringify({ case: c, ok, note }))
  }
}
console.log(`${cases.length} cases, ${bad} mismatches`)
process.exit(bad ? 1 : 0)
"""


def pure_module() -> str:
    """offline-check.ts without its imports and IndexedDB parts: the checkers alone."""
    src = (ROOT / "web/src/lib/offline-check.ts").read_text("utf-8")
    src = re.sub(r"^import .*\n", "", src, flags=re.M)
    src = re.sub(r"\nconst packKey[^\n]*\n|\nconst cache = [^\n]*\n", "\n", src)
    src = re.sub(r"\nexport async function (savePack|loadPack|dropPack)\(.*?\n}\n", "\n", src, flags=re.S)
    return "type ExamKey = any; type ExamSubmission = any; type ExamAttempt = any\n" + src + RUNNER


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        data = Path(tmp) / "cases.json"
        data.write_text(json.dumps(cases(), ensure_ascii=False), "utf-8")
        script = Path(tmp) / "parity.ts"
        script.write_text(pure_module(), "utf-8")
        return subprocess.call(["node", "--experimental-strip-types", "--no-warnings", str(script), str(data)])


if __name__ == "__main__":
    sys.exit(main())
