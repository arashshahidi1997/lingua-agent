"""Official mock exams (MOCK): the learner's scores on the free official B1 practice sets, taken on paper.

Only scores are kept: which set, the date, points and maximum per module, timed or not, and a note. The sets
themselves are copyrighted and never enter the app.

Two formats:

- **Goethe-Zertifikat B1** (modular): Lesen, Hören, Schreiben, Sprechen, each scored to 100. Every module
  passes on its own at 60%, and modules can be taken or retaken separately.
- **telc Deutsch B1**: Lesen (75), Sprachbausteine (30), Hören (75) and Schreiben (45) make the written part
  (225); Sprechen (75) is the oral part. A pass needs 60% of the written part *and* 60% of the oral part.

The verdict per mock, over the modules logged:
70% or more in every module → ready to book; 60–70% in any → book 4–6 weeks out and train the weak modules;
under 60% in any → two weeks on that module, then another mock.

Stored per learner in `<data>/stats/mocks-<lang>.json`; guests get their own data directory.

Offline (OFF, docs/adr/0001-offline-first.md): the app makes the id, so a save is an idempotent upsert
(`PUT .../mocks/{id}`) and a delete is idempotent too. A replay carries `at`, when it happened. A save older
than the stored version, or older than the result's deletion, is refused (409) and listed as refused on the
tablet; deletions are remembered (the last 200) so a late replay can't bring a result back.
The verdict is mirrored in web/src/lib/mock-verdict.ts for results not yet synced; keep the two in step
(`PYTHONPATH=src python tools/mock_verdict_parity.py`).
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from ..config import Settings
from ..models.base import utcnow

Format = Literal["goethe", "telc"]
Kind = Literal["goethe-modellsatz", "goethe-uebungssatz", "telc-uebungstest-1", "other"]

# Module → (German label, English, default maximum), per format, in exam order.
MODULES: dict[str, list[tuple[str, str, str, float]]] = {
    "goethe": [
        ("lesen", "Lesen", "Reading", 100), ("hoeren", "Hören", "Listening", 100),
        ("schreiben", "Schreiben", "Writing", 100), ("sprechen", "Sprechen", "Speaking", 100),
    ],
    "telc": [
        ("lesen", "Leseverstehen", "Reading", 75), ("sprachbausteine", "Sprachbausteine", "Language elements", 30),
        ("hoeren", "Hörverstehen", "Listening", 75), ("schreiben", "Schriftlicher Ausdruck", "Writing", 45),
        ("sprechen", "Mündliche Prüfung", "Speaking", 75),
    ],
}
TELC_WRITTEN = ("lesen", "sprachbausteine", "hoeren", "schreiben")
# Module → the Stats skill it is shown next to.
SKILL_OF = {"lesen": "lesen", "hoeren": "hoeren", "schreiben": "schreiben", "sprechen": "sprechen",
            "sprachbausteine": "grammatik"}
KINDS: dict[str, tuple[str, Format | None]] = {
    "goethe-modellsatz": ("Goethe B1 Modellsatz Erwachsene", "goethe"),
    "goethe-uebungssatz": ("Goethe B1 Übungssatz Erwachsene", "goethe"),
    "telc-uebungstest-1": ("telc Deutsch B1 Übungstest 1", "telc"),
    "other": ("Other", None),
}
PASS, READY = 0.6, 0.7
MAX_RESULTS = 200


class ModuleScore(BaseModel):
    module: str
    points: float = Field(ge=0, le=1000)
    max: float = Field(gt=0, le=1000)

    @model_validator(mode="after")
    def _within(self) -> ModuleScore:
        if self.points > self.max:
            raise ValueError(f"{self.module}: points ({self.points:g}) above the maximum ({self.max:g})")
        return self


class MockIn(BaseModel):
    kind: Kind
    name: str = Field(default="", max_length=80)
    format: Format | None = None     # only for "other"; the named sets fix it
    taken_on: date
    modules: list[ModuleScore] = Field(min_length=1, max_length=5)
    timed: bool = False
    note: str = Field(default="", max_length=500)
    at: datetime | None = None       # a replay from the outbox: when it happened (not stored)

    @field_validator("name", "note")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def _check(self) -> MockIn:
        fixed = KINDS[self.kind][1]
        if fixed:
            self.format = fixed
            self.name = ""
        else:
            if not self.name:
                raise ValueError("Give the mock a name.")
            if self.format is None:
                raise ValueError("Say whether it follows the Goethe or the telc format.")
        allowed = {m for m, *_ in MODULES[self.format]}
        seen = [m.module for m in self.modules]
        if bad := [m for m in seen if m not in allowed]:
            raise ValueError(f"Not a {self.format} module: {', '.join(bad)}")
        if len(set(seen)) != len(seen):
            raise ValueError("Each module once, please.")
        if self.taken_on > date.today() + timedelta(days=1):
            raise ValueError("The date is in the future.")
        order = [m for m, *_ in MODULES[self.format]]
        self.modules.sort(key=lambda m: order.index(m.module))
        return self


class MockRecord(MockIn):
    id: str
    created_at: datetime
    updated_at: datetime


class Store(BaseModel):
    results: list[MockRecord] = []
    deleted: dict[str, datetime] = {}     # id → when it was deleted


class Conflict(Exception):
    """A replayed save that a newer edit or a deletion has overtaken."""


class ModuleOut(BaseModel):
    module: str
    label: str
    english: str
    skill: str
    points: float
    max: float
    share: float
    band: Literal["ready", "close", "weak"]
    passed: bool


class Verdict(BaseModel):
    level: Literal["ready", "book-later", "train"]
    headline: str
    detail: str
    weak: list[str]          # labels of the modules under 70% (under 60% when level is "train")
    missing: list[str]       # labels of the format's modules not logged
    pass_rule: str           # how the format passes, and how this result fares under it


class MockOut(MockRecord):
    title: str
    results: list[ModuleOut]
    verdict: Verdict


class MockKind(BaseModel):
    kind: str
    title: str
    format: Format | None


class FormatModule(BaseModel):
    module: str
    label: str
    english: str
    max: float


class MocksOut(BaseModel):
    kinds: list[MockKind]
    formats: dict[str, list[FormatModule]]
    results: list[MockOut]     # newest first
    note: str


# ---- storage --------------------------------------------------------------------------------

def _path(settings: Settings, lang: str) -> Path:
    if not re.fullmatch(r"[a-z]{2,3}", lang):
        raise ValueError(f"unsafe language code: {lang!r}")
    return settings.data_dir / "stats" / f"mocks-{lang}.json"


ID_RE = re.compile(r"[A-Za-z0-9_-]{6,64}")


def _load_store(settings: Settings, lang: str) -> Store:
    path = _path(settings, lang)
    if not path.exists():
        return Store()
    return Store.model_validate(json.loads(path.read_text("utf-8")))


def load(settings: Settings, lang: str) -> list[MockRecord]:
    return _load_store(settings, lang).results


def _save(settings: Settings, lang: str, store: Store) -> None:
    path = _path(settings, lang)
    path.parent.mkdir(parents=True, exist_ok=True)
    store.results = store.results[-MAX_RESULTS:]
    store.deleted = dict(sorted(store.deleted.items(), key=lambda kv: kv[1])[-MAX_RESULTS:])
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(store.model_dump(mode="json", exclude={"results": {"__all__": {"at"}}}),
                              ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def _when(at: datetime | None) -> datetime:
    """When a write happened: a replay's own time (not in the future), else now."""
    now = utcnow()
    if at is None:
        return now
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    return min(at, now)


def upsert(settings: Settings, lang: str, mock_id: str, body: MockIn) -> MockRecord:
    """Create or replace a result under the app's own id. Raises Conflict for a save that came too late."""
    if not ID_RE.fullmatch(mock_id):
        raise ValueError("unsafe id")
    when = _when(body.at)
    store = _load_store(settings, lang)
    if (gone := store.deleted.get(mock_id)) and gone >= when:
        raise Conflict("This mock result was deleted after this change was made.")
    data = body.model_dump(exclude={"at"})
    for i, r in enumerate(store.results):
        if r.id == mock_id:
            if r.updated_at > when:
                raise Conflict("A newer edit of this mock result is already saved.")
            store.results[i] = MockRecord(**data, id=mock_id, created_at=r.created_at, updated_at=when)
            _save(settings, lang, store)
            return store.results[i]
    rec = MockRecord(**data, id=mock_id, created_at=when, updated_at=when)
    store.results.append(rec)
    store.deleted.pop(mock_id, None)
    _save(settings, lang, store)
    return rec


def delete(settings: Settings, lang: str, mock_id: str, at: datetime | None = None) -> bool:
    """Delete a result; deleting one that is already gone is fine (a replay). True if it was there."""
    if not ID_RE.fullmatch(mock_id):
        raise ValueError("unsafe id")
    when = _when(at)
    store = _load_store(settings, lang)
    keep = [r for r in store.results if r.id != mock_id]
    existed = len(keep) != len(store.results)
    store.results = keep
    store.deleted[mock_id] = max(when, store.deleted.get(mock_id, when))
    _save(settings, lang, store)
    return existed


# ---- the verdict ------------------------------------------------------------------------------

def _pct(x: float) -> str:
    return f"{round(x * 100)}%"


def _join(labels: list[str]) -> str:
    return labels[0] if len(labels) == 1 else ", ".join(labels[:-1]) + " and " + labels[-1]


def describe(rec: MockRecord) -> MockOut:
    fmt = rec.format or "goethe"
    info = {m: (label, en) for m, label, en, _ in MODULES[fmt]}
    results: list[ModuleOut] = []
    for m in rec.modules:
        share = m.points / m.max
        band = "ready" if share >= READY else "close" if share >= PASS else "weak"
        results.append(ModuleOut(module=m.module, label=info[m.module][0], english=info[m.module][1],
                                 skill=SKILL_OF[m.module], points=m.points, max=m.max, share=share,
                                 band=band, passed=share >= PASS))
    logged = {r.module for r in results}
    missing = [label for m, label, *_ in MODULES[fmt] if m not in logged]
    weak = [r.label for r in results if r.band == "weak"]
    close = [r.label for r in results if r.band == "close"]
    if weak:
        level = "train"
        headline = f"Two weeks on {_join(weak)}, then another mock"
        detail = (f"{_join(weak)} {'is' if len(weak) == 1 else 'are'} under 60%. Spend about two weeks mostly "
                  "on that, then take another official mock before booking.")
        weak_out = weak
    elif close:
        level = "book-later"
        headline = "Book 4–6 weeks out, train the weak modules"
        detail = (f"Every module is at 60% or more, but {_join(close)} {'is' if len(close) == 1 else 'are'} under "
                  "70%: too close to the line for exam-day nerves. Book a date 4–6 weeks away and train "
                  f"{'it' if len(close) == 1 else 'them'} until then.")
        weak_out = close
    else:
        level = "ready"
        headline = "Ready to book"
        detail = "70% or more in every module logged."
        weak_out = []
    if missing:
        detail += f" Not logged: {_join(missing)}, so this covers only the modules you entered."
        if level == "ready":
            headline = f"Ready to book {_join([r.label for r in results])}"
    if fmt == "goethe":
        passed = [r.label for r in results if r.passed]
        rule = ("Goethe B1 is modular: each module passes on its own at 60%, and you can book, take or retake "
                "modules separately.")
        if passed:
            rule += f" On this mock you would have passed {_join(passed)}."
    else:
        rule = "telc Deutsch B1 passes as a whole: 60% of the written part (225 points) and 60% of the oral part (75)."
        written = [m for m in rec.modules if m.module in TELC_WRITTEN]
        oral = next((m for m in rec.modules if m.module == "sprechen"), None)
        parts: list[str] = []
        if len(written) == len(TELC_WRITTEN):
            pts, mx = sum(m.points for m in written), sum(m.max for m in written)
            parts.append(f"written {pts:g}/{mx:g} ({_pct(pts / mx)}, {'pass' if pts / mx >= PASS else 'not a pass'})")
        elif written:
            parts.append("written part incomplete")
        if oral:
            parts.append(f"oral {oral.points:g}/{oral.max:g} ({_pct(oral.points / oral.max)}, "
                         f"{'pass' if oral.points / oral.max >= PASS else 'not a pass'})")
        if parts:
            rule += " Here: " + "; ".join(parts) + "."
    title = rec.name if rec.kind == "other" else KINDS[rec.kind][0]
    return MockOut(**rec.model_dump(), title=title, results=results,
                   verdict=Verdict(level=level, headline=headline, detail=detail, weak=weak_out,
                                   missing=missing, pass_rule=rule))


def overview(settings: Settings, lang: str) -> MocksOut:
    rows = sorted(load(settings, lang), key=lambda r: (r.taken_on, r.created_at), reverse=True)
    return MocksOut(
        kinds=[MockKind(kind=k, title=t, format=f) for k, (t, f) in KINDS.items()],
        formats={f: [FormatModule(module=m, label=label, english=en, max=mx) for m, label, en, mx in mods]
                 for f, mods in MODULES.items()},
        results=[describe(r) for r in rows],
        note=("Scores from the official practice sets, marked by you. The app keeps only your points, never the "
              "exam material. Schreiben and Sprechen are hard to mark yourself: use the official criteria and "
              "be strict."),
    )
