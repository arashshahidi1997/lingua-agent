"""The learner's settings, kept on the server so every device they sign in on shares them (PREFS).

Each learner (the owner, and each guest in their own data dir) has `${data_dir}/prefs.json`:

    {"v": 1, "prefs": {"<key>": {"value": <json>, "at": <ms since epoch>}}}

Only the keys in `SYNCED` are kept: what the learner chose about *how they study* (course, reading help,
Talk, Explain, voice, daily goal …). What belongs to one device (offline downloads, the sync host, the open
tab, drafts) stays in that device's localStorage and never comes here. The split is explained in
docs/adr/0002-synced-settings.md.

Merge rule, the same on both sides (web/src/lib/prefs-merge.ts mirrors this module; `tools/prefs_parity.py`
runs both on the same cases): **last write wins per key**. The value already held (the *incumbent*: the
server's on a write, the server's again when a device loads) is replaced only by a *different* value with a
strictly later time; a tie keeps the incumbent, and the same value keeps the incumbent's time. So the server's
value is never dropped for one that isn't newer, and two devices end up with the same value and time.

Times come from the device clock. A write carries `sent_at` (the device clock when it was sent) so the server
can shift the times by the device's offset from its own clock, and a time is never later than the server's now.
"""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any, Callable

PREFS_FILE = "prefs.json"
MAX_BYTES = 64 * 1024
LEGACY_AT = 1  # a value set on a device before settings were synced: older than any real change

_bool = lambda v: isinstance(v, bool)  # noqa: E731


def _one_of(*options: Any) -> Callable[[Any], bool]:
    return lambda v: not isinstance(v, bool) and v in options


def _pair(v: Any) -> bool:
    return (isinstance(v, dict) and set(v) == {"source", "target", "support"}
            and all(isinstance(x, str) and 0 < len(x) <= 16 for x in v.values()))


def _pairs(v: Any) -> bool:
    return isinstance(v, list) and len(v) <= 8 and all(_pair(x) for x in v)


# key → check of its value. Keep in step with SYNCED_KEYS in web/src/lib/prefs-merge.ts (the parity tool checks).
SYNCED: dict[str, Callable[[Any], bool]] = {
    "pair": _pair,
    "recentPairs": _pairs,
    "script": _one_of("both", "script", "tr"),
    "showGloss": _bool,
    "voice": _one_of("auto", "browser", "off"),
    "rate": _one_of(0.75, 1),
    "dailyGoal": _one_of(5, 10, 15, 20),
    "showStreak": _bool,
    "fastTrack": _bool,
    "lookWords": _bool,
    "lookExplain": _bool,
    "lookAutoAdd": _bool,
    "talkChatgpt": _bool,
    "tutorNotes": _bool,
    "grammarTiles": _bool,
    "grammarTr": _bool,
}

Pref = dict[str, Any]  # {"value": ..., "at": int}


def canon(value: Any) -> str:
    """One spelling per JSON value, so both sides agree on "the same value" (true is not 1)."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def resolve(incumbent: Pref | None, challenger: Pref | None) -> Pref | None:
    """Last write wins: the challenger replaces the incumbent only with a different value and a later time."""
    if incumbent is None:
        return challenger
    if challenger is None:
        return incumbent
    if canon(challenger["value"]) == canon(incumbent["value"]):
        return incumbent
    return challenger if challenger["at"] > incumbent["at"] else incumbent


def apply_changes(stored: dict[str, Pref], changes: dict[str, Any], now_ms: int,
                  sent_at: int | None = None) -> tuple[dict[str, Pref], list[str]]:
    """A device's write merged into what the server holds. Returns the result and the keys that changed.

    Unknown keys and values that fail their check are ignored. `sent_at` (device clock at sending) shifts
    the times by the device's clock offset; no time is later than `now_ms`.
    """
    shift = now_ms - sent_at if isinstance(sent_at, int) and not isinstance(sent_at, bool) and sent_at > 0 else 0
    out = dict(stored)
    changed: list[str] = []
    for key, change in changes.items():
        check = SYNCED.get(key)
        if check is None or not isinstance(change, dict) or "value" not in change:
            continue
        at = change.get("at")
        if isinstance(at, bool) or not isinstance(at, (int, float)) or not check(change["value"]):
            continue
        at = int(at)
        if at > LEGACY_AT:  # a legacy value has no real time to shift
            at = min(at + shift, now_ms)
        if at < LEGACY_AT:
            continue
        won = resolve(out.get(key), {"value": change["value"], "at": at})
        if won is not None and won is not out.get(key):
            out[key] = won
            changed.append(key)
    return out, changed


def merge_on_load(local_values: dict[str, Any], local_stamps: dict[str, int], server: dict[str, Pref],
                  defaults: dict[str, Any]) -> tuple[dict[str, Any], dict[str, int], dict[str, Pref]]:
    """What a device does with the server's settings when it starts (mirror of `mergeOnLoad` in the app).

    `local_stamps` holds a time for each key changed on this device since settings were synced; a key without
    one is the default or a value set by an older build (*legacy*). Returns the device's new values and
    stamps, and the changes to send to the server (keys where the device is newer, or a legacy value the server
    doesn't have yet).
    """
    values = dict(local_values)
    stamps = dict(local_stamps)
    push: dict[str, Pref] = {}
    for key in SYNCED:
        srv = server.get(key)
        if srv is not None and not SYNCED[key](srv.get("value")):
            srv = None  # a value this build can't use: keep the device's
        at = stamps.get(key)
        if at is None and key in values and canon(values[key]) != canon(defaults.get(key)):
            at = LEGACY_AT  # set on this device before sync: older than any real change
        mine = {"value": values[key], "at": at} if at is not None and key in values else None
        won = resolve(srv, mine)
        if won is None:
            continue
        values[key] = won["value"]
        stamps[key] = won["at"]
        if mine is not None and won is mine:
            push[key] = mine
    return values, stamps, push


# ---- the file ----------------------------------------------------------------------------------

_lock = threading.Lock()


def load(data_dir: Path) -> dict[str, Pref]:
    path = Path(data_dir) / PREFS_FILE
    try:
        raw = json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return {}
    prefs = raw.get("prefs") if isinstance(raw, dict) else None
    if not isinstance(prefs, dict):
        return {}
    return {k: p for k, p in prefs.items()
            if k in SYNCED and isinstance(p, dict) and isinstance(p.get("at"), int) and "value" in p}


def save(data_dir: Path, prefs: dict[str, Pref]) -> None:
    path = Path(data_dir) / PREFS_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"v": 1, "prefs": prefs}, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def write(data_dir: Path, changes: dict[str, Any], now_ms: int, sent_at: int | None = None) -> dict[str, Pref]:
    """Merge a device's changes into the learner's file (one writer at a time) and return the result."""
    with _lock:
        stored = load(data_dir)
        merged, changed = apply_changes(stored, changes, now_ms, sent_at)
        if changed:
            if len(canon(merged).encode("utf-8")) > MAX_BYTES:
                raise ValueError("settings too large")
            save(data_dir, merged)
        return merged
