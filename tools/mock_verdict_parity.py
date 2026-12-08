"""Check that the app's mock-exam verdict (web/src/lib/mock-verdict.ts) matches the server's (stats/mocks.py).

The app works out the verdict itself for a result logged with no connection (MOCK, OFF), so the two must say
the same thing. Builds results for every named set and both "other" formats (all modules, some missing,
scores around 60% and 70%, decimals), describes them with Python, runs the TS file on them with Node (type
stripping, no build) and reports any difference in the module bands, the verdict or the pass-rule text.

    PYTHONPATH=src python tools/mock_verdict_parity.py      # needs node >= 22.6
"""

from __future__ import annotations

import itertools
import json
import random
import subprocess
import sys
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path

from lingua_agent.stats import mocks as M

ROOT = Path(__file__).resolve().parents[1]
SHARES = [0, 0.3, 0.595, 0.6, 0.65, 0.695, 0.7, 0.705, 0.85, 1]


def cases() -> list[dict]:
    rng = random.Random(7)
    kinds = [(k, None, "") for k in M.KINDS if k != "other"] + [("other", "goethe", "Book 2"), ("other", "telc", "T")]
    out: list[dict] = []
    for kind, fmt, name in kinds:
        f = M.KINDS[kind][1] or fmt
        assert f is not None
        mods = M.MODULES[f]
        for n in range(1, len(mods) + 1):
            for subset in itertools.combinations(mods, n):
                for _ in range(6):
                    modules = []
                    for m, *_, mx in subset:
                        pts = round(rng.choice(SHARES) * mx * 2) / 2 if rng.random() < 0.8 else rng.randint(0, int(mx))
                        modules.append({"module": m, "points": pts, "max": mx})
                    rng.shuffle(modules)
                    body = M.MockIn(kind=kind, name=name, format=fmt, taken_on=date(2026, 12, 1), modules=modules)
                    now = datetime(2026, 12, 1, tzinfo=timezone.utc)
                    rec = M.MockRecord(**body.model_dump(), id="mock_parity", created_at=now, updated_at=now)
                    py = M.describe(rec)
                    raw = {"kind": kind, "name": name, "format": fmt, "taken_on": "2026-12-01", "modules": modules,
                           "timed": False, "note": "", "id": "mock_parity", "created_at": "x", "updated_at": "x"}
                    out.append({"in": raw, "want": {
                        "title": py.title, "format": py.format,
                        "bands": [[r.module, r.band, r.skill, r.label] for r in py.results],
                        "verdict": py.verdict.model_dump()}})
    return out


RUNNER = """
import { readFileSync } from 'node:fs'
const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'))
let bad = 0
for (const c of cases) {
  const r = describeMock(c.in)
  const got = { title: r.title, format: r.format, bands: r.results.map((x) => [x.module, x.band, x.skill, x.label]),
    verdict: r.verdict }
  if (JSON.stringify(got) !== JSON.stringify(c.want)) {
    bad++
    if (bad <= 5) console.log(JSON.stringify({ in: c.in, want: c.want, got }, null, 1))
  }
}
console.log(`${cases.length} cases, ${bad} mismatches`)
process.exit(bad ? 1 : 0)
"""


def main() -> int:
    src = (ROOT / "web/src/lib/mock-verdict.ts").read_text("utf-8")
    with tempfile.TemporaryDirectory() as tmp:
        data = Path(tmp) / "cases.json"
        data.write_text(json.dumps(cases(), ensure_ascii=False), "utf-8")
        script = Path(tmp) / "parity.ts"
        script.write_text(src + RUNNER, "utf-8")
        return subprocess.call(["node", "--experimental-strip-types", "--no-warnings", str(script), str(data)])


if __name__ == "__main__":
    sys.exit(main())
