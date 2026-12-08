"""Check that the app's settings merge matches the server's (PREFS, docs/adr/0002-synced-settings.md).

Builds cases for `resolve` and `merge_on_load` (src/lingua_agent/prefs.py), runs the same cases through
web/src/lib/prefs-merge.ts with Node (type stripping, no build) and reports any difference, and checks
that both sides sync the same keys with the same value checks.

    PYTHONPATH=src python tools/prefs_parity.py      # needs node >= 22.6
"""

from __future__ import annotations

import itertools
import json
import random
import subprocess
import sys
import tempfile
from pathlib import Path

from lingua_agent import prefs as P

ROOT = Path(__file__).resolve().parents[1]

DEFAULTS = {"pair": {"source": "en", "target": "fa", "support": "en"}, "recentPairs": [], "script": "both",
            "showGloss": False, "voice": "auto", "rate": 1, "dailyGoal": 10, "showStreak": False,
            "fastTrack": False, "lookWords": True, "lookExplain": True, "lookAutoAdd": False,
            "talkChatgpt": False, "tutorNotes": True, "grammarTiles": False, "grammarTr": True}

# Values each key may take in a case, valid and not (a newer build's value, a wrong type).
SAMPLES = {
    "pair": [DEFAULTS["pair"], {"source": "en", "target": "de", "support": "en"},
             {"target": "de", "support": "en", "source": "en"}, {"source": "en"}, "de"],
    "recentPairs": [[], [DEFAULTS["pair"]], [{"source": "en", "target": "de", "support": "en"}], [1]],
    "script": ["both", "script", "tr", "latin"],
    "voice": ["auto", "browser", "off", "piper"],
    "rate": [1, 0.75, 1.5, True],
    "dailyGoal": [5, 10, 20, 7, "10"],
}
BOOLS = [True, False, 1, None]
TIMES = [None, P.LEGACY_AT, 1000, 2000, 2000, 3000]


def sample(rng: random.Random, key: str):
    return rng.choice(SAMPLES.get(key, BOOLS))


def cases() -> list[dict]:
    rng = random.Random(20261209)
    out: list[dict] = []
    keys = list(P.SYNCED)
    # resolve: every combination of present/absent, same/different value, earlier/equal/later time
    for a_at, b_at in itertools.product([None, 1, 1000, 2000], repeat=2):
        for same in (True, False):
            a = None if a_at is None else {"value": True, "at": a_at}
            b = None if b_at is None else {"value": True if same else False, "at": b_at}
            out.append({"k": "r", "a": a, "b": b})
    # merge_on_load: random devices against random server copies
    for _ in range(3000):
        values = {k: (sample(rng, k) if rng.random() < 0.4 else DEFAULTS[k]) for k in keys}
        values = {k: v for k, v in values.items() if k in P.SYNCED and P.SYNCED[k](v)}  # the app holds valid values
        stamps = {k: at for k in keys if (at := rng.choice(TIMES)) is not None and rng.random() < 0.5}
        server = {k: {"value": sample(rng, k), "at": at} for k in keys
                  if rng.random() < 0.6 and (at := rng.choice(TIMES)) is not None}
        out.append({"k": "m", "values": values, "stamps": stamps, "server": server})
    return out


def expected(c: dict):
    if c["k"] == "r":
        return P.resolve(c["a"], c["b"])
    values, stamps, push = P.merge_on_load(c["values"], c["stamps"], c["server"], DEFAULTS)
    return {"values": values, "stamps": stamps, "push": push}


RUNNER = """
import { readFileSync } from 'node:fs'
const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const defaults = JSON.parse(process.argv[3])
const checks = JSON.parse(process.argv[4])
const out = cases.map((c: any) => c.k === 'r' ? resolve(c.a, c.b) : mergeOnLoad(c.values, c.stamps, c.server, defaults))
const valid = Object.fromEntries(SYNCED_KEYS.map((k) => [k, checks.map((v: unknown) => VALID[k](v))]))
console.log(JSON.stringify({ keys: SYNCED_KEYS, out, valid }))
"""


def main() -> int:
    cs = cases()
    probes = [v for vs in SAMPLES.values() for v in vs] + BOOLS + [None, "", 0, [], {}]
    with tempfile.TemporaryDirectory() as tmp:
        data = Path(tmp) / "cases.json"
        data.write_text(json.dumps(cs), "utf-8")
        script = Path(tmp) / "parity.ts"
        script.write_text((ROOT / "web/src/lib/prefs-merge.ts").read_text("utf-8") + RUNNER, "utf-8")
        run = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(script), str(data),
                              json.dumps(DEFAULTS), json.dumps(probes)], capture_output=True, text=True)
    if run.returncode:
        print(run.stderr)
        return run.returncode
    ts = json.loads(run.stdout)
    bad = 0
    if list(ts["keys"]) != list(P.SYNCED):
        print("synced keys differ:", ts["keys"], list(P.SYNCED))
        bad += 1
    for k in P.SYNCED:
        py = [P.SYNCED[k](v) for v in probes]
        if ts["valid"].get(k) != py:
            print(f"value check for {k} differs:", [(p, a, b) for p, a, b in zip(probes, py, ts["valid"].get(k) or [])
                                                    if a != b])
            bad += 1
    for c, got in zip(cs, ts["out"]):
        want = expected(c)
        if P.canon(want) != P.canon(got):
            bad += 1
            if bad <= 10:
                print(json.dumps({"case": c, "python": want, "ts": got}))
    print(f"{len(cs)} cases, {bad} mismatches")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
