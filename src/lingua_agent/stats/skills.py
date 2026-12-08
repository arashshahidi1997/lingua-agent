"""Strength per skill (Lesen, Hören, Schreiben, Sprechen, Grammatik, Wortschatz) from what the app records.

Each source gives dated points (a score 0–1 and how much evidence it rests on):

| Skill      | Sources |
| ---        | --- |
| Lesen      | exam activities: items tagged gist, detail, matching, stance |
| Hören      | exam activities: items tagged listening-* |
| Schreiben  | writing tasks: your self-review (met = 2, partly = 1, not yet = 0, over the rubric) |
| Sprechen   | exam courses: ChatGPT's assessment of finished Sprechen tasks in Talk and of timed rehearsals
|            | against the B1 criteria (SPRECH); other courses: the share of Talk turns without a correction |
| Grammatik  | exam items tagged rules, connectors, grammar-production; Grammar Lab topics |
| Wortschatz | exam items tagged vocabulary; lessons and checkpoints; Redemittel sets; card reviews (Good or better) |

A skill's figure is the evidence-weighted mean of its points from the last four weeks (all of them when
there are none that recent). Each source's weight is its evidence divided by what counts as "enough" for that
source (10 exam items, 2 writing tasks, 10 Talk turns, 30 card reviews …), so one source can't drown another
just because it counts in smaller units. Below one "enough" in total the skill says there is too little data.
The exam-format figure (Goethe-style activities only, drills left out) is given separately: that's the one to
hold against the 60% pass mark. Drills, the Lab and card reviews run higher than timed exam tasks.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta

from pydantic import BaseModel, Field

from ..config import Settings
from ..models.base import utcnow
from ..models.srs import ReviewEvent
from ..storage import JsonRepository
from ..course import store
from ..course.models import CourseDef, LessonRecord
from ..course.sprechen import RehearsalSession
from ..course.talk import TalkSession
from ..course import writing as W
from ..srs.stages import cards_for

SKILLS: tuple[tuple[str, str], ...] = (
    ("lesen", "Lesen"), ("hoeren", "Hören"), ("schreiben", "Schreiben"),
    ("sprechen", "Sprechen"), ("grammatik", "Grammatik"), ("wortschatz", "Wortschatz"),
)
ENGLISH = {"lesen": "Reading", "hoeren": "Listening", "schreiben": "Writing", "sprechen": "Speaking",
           "grammatik": "Grammar", "wortschatz": "Vocabulary"}
EXAM_SKILL = {
    "gist": "lesen", "detail": "lesen", "matching": "lesen", "stance": "lesen",
    "listening-gist": "hoeren", "listening-detail": "hoeren", "listening-attribution": "hoeren",
    "writing": "schreiben", "speaking": "sprechen",
    "rules": "grammatik", "connectors": "grammatik", "grammar-production": "grammatik",
    "vocabulary": "wortschatz",
}
# Source → (label, unit, how much of it counts as enough evidence on its own).
SOURCES: dict[str, tuple[str, str, float]] = {
    "exam": ("Exam tasks", "answers", 10),
    "drill": ("Exam drills", "answers", 10),
    "writing": ("Writing tasks, self-reviewed", "tasks", 2),
    "talk": ("Talk, turns without a correction", "turns", 10),
    "speaking": ("Sprechen tasks in Talk, assessed", "tasks", 2),
    "rehearsal": ("Timed Sprechen rehearsals, assessed", "parts", 3),
    "grammar": ("Grammar Lab", "answers", 10),
    "lessons": ("Lessons and checkpoints", "answers", 10),
    "phrases": ("Redemittel", "answers", 10),
    "reviews": ("Card reviews, Good or better", "reviews", 30),
}
PASS_MARK = 0.6
RECENT_DAYS = 28
WEEKS = 8
DEFAULT_N = 8   # answers behind a lesson/Lab score recorded before history kept the count


@dataclass
class Point:
    at: datetime
    skill: str
    source: str
    score: float
    n: float


class SourceStat(BaseModel):
    source: str
    label: str
    unit: str
    score: float
    n: int


class WeekPoint(BaseModel):
    week: str          # Monday of the week, ISO date
    score: float
    n: int


class SkillStat(BaseModel):
    skill: str
    label: str
    english: str
    score: float | None = None        # all sources, recent
    exam_score: float | None = None   # exam-format activities only
    exam_n: int = 0
    exam_unit: str = "answers"
    exam_enough: int = 10             # exam-format evidence before the figure is held against the mark
    enough: bool = False
    recent: bool = True               # False: no points in the last four weeks, older ones used
    note: str = ""
    sources: list[SourceStat] = Field(default_factory=list)
    trend: list[WeekPoint] = Field(default_factory=list)


class SkillsOut(BaseModel):
    pass_mark: float | None
    skills: list[SkillStat]
    note: str


# ---- collecting points -------------------------------------------------------------------

def _exam_points(settings: Settings, course: CourseDef) -> list[Point]:
    kinds = {a.id: a.kind for a in course.exam}
    out = []
    for attempt in store.load_exam_progress(settings, course.id).attempts:
        source = "drill" if kinds.get(attempt.activity_id) == "drill" else "exam"
        per: dict[str, list[bool]] = defaultdict(list)
        for item in attempt.items:
            for skill in {EXAM_SKILL[k] for k in item.skills if k in EXAM_SKILL}:
                per[skill].append(item.correct)
        for skill, results in per.items():
            out.append(Point(attempt.submitted_at, skill, source, sum(results) / len(results), len(results)))
    return out


def _writing_points(settings: Settings, course: CourseDef) -> list[Point]:
    out = []
    for a in store.load_writing_progress(settings, course.id).attempts:
        if a.self_review:
            ratings = a.self_review.ratings.values()
            score = sum(W._SCORE[r] for r in ratings) / (2 * len(ratings)) if ratings else 0.0
            out.append(Point(a.self_review.reviewed_at, "schreiben", "writing", score, 1))
    return out


def _record_points(records: dict[str, LessonRecord], skill: str, source: str) -> list[Point]:
    out = []
    for rec in records.values():
        if rec.history:
            out += [Point(p.at, skill, source, p.score, p.n or DEFAULT_N) for p in rec.history]
        else:  # before history: the best score at the first completion is all there is
            out.append(Point(rec.completed_at, skill, source, rec.best_score, DEFAULT_N))
    return out


def _course_points(settings: Settings, course: CourseDef) -> list[Point]:
    prog = store.load_progress(settings, course.id)
    return [*_record_points(prog.grammar, "grammatik", "grammar"),
            *_record_points(prog.lessons, "wortschatz", "lessons"),
            *_record_points(prog.quizzes, "wortschatz", "lessons"),
            *_record_points(prog.phrases, "wortschatz", "phrases")]


def _talk_points(settings: Settings, course: CourseDef) -> list[Point]:
    """Exam courses: the assessment of each finished Sprechen task. Others: turns without a correction."""
    out = []
    for sess in JsonRepository(settings.data_dir, "talk", TalkSession).list():
        if sess.target != course.target or (sess.course_id and sess.course_id != course.id):
            continue
        if course.exam:
            score = ((sess.summary or {}).get("assessment") or {}).get("score")
            if sess.ended and score is not None and sess.course_id == course.id:
                out.append(Point(sess.updated_at, "sprechen", "speaking", float(score), 1))
            continue
        turns = corrected = 0
        msgs = sess.messages
        for i, m in enumerate(msgs):
            if m.role != "user":
                continue
            reply = msgs[i + 1] if i + 1 < len(msgs) and msgs[i + 1].role == "assistant" else None
            if reply is None or reply.turn is None:
                continue   # no reply yet, or one without the correction field: not evidence
            turns += 1
            corrected += bool(reply.turn.correction or reply.turn.better)
        if turns:
            out.append(Point(sess.updated_at, "sprechen", "talk", 1 - corrected / turns, turns))
    return out


def _rehearsal_points(settings: Settings, course: CourseDef) -> list[Point]:
    """Each assessed Teil of a finished rehearsal (timer-only runs carry no score)."""
    out = []
    for sess in JsonRepository(settings.data_dir, "sprechen", RehearsalSession).list():
        if sess.course_id != course.id or not sess.finished or not sess.review:
            continue
        at = sess.finished_at or sess.updated_at
        for part in sess.review.get("parts", []):
            score = (part.get("assessment") or {}).get("score")
            if score is not None:
                out.append(Point(at, "sprechen", "rehearsal", float(score), 1))
    return out


def _review_points(settings: Settings, course: CourseDef) -> list[Point]:
    ids = {c.id for c in cards_for(settings, course.target, course.id)}
    per_day: dict[str, list[ReviewEvent]] = defaultdict(list)
    for ev in JsonRepository(settings.data_dir, "reviews", ReviewEvent).list():
        if ev.card_id in ids:
            per_day[ev.reviewed_at.date().isoformat()].append(ev)
    return [Point(evs[-1].reviewed_at, "wortschatz", "reviews", sum(e.rating >= 3 for e in evs) / len(evs), len(evs))
            for evs in per_day.values()]


def points(settings: Settings, course: CourseDef) -> list[Point]:
    return [*_exam_points(settings, course), *_writing_points(settings, course), *_course_points(settings, course),
            *_talk_points(settings, course), *_rehearsal_points(settings, course),
            *_review_points(settings, course)]


# ---- summing up --------------------------------------------------------------------------

def _weight(p: Point) -> float:
    return p.n / SOURCES[p.source][2]


def _mean(pts: list[Point]) -> float | None:
    w = sum(_weight(p) for p in pts)
    return sum(p.score * _weight(p) for p in pts) / w if w else None


def _monday(d: datetime) -> str:
    day = d.date()
    return (day - timedelta(days=day.weekday())).isoformat()


def skill_stats(settings: Settings, course: CourseDef, *, now: datetime | None = None) -> SkillsOut:
    now = now or utcnow()
    by_skill: dict[str, list[Point]] = defaultdict(list)
    for p in points(settings, course):
        by_skill[p.skill].append(p)
    since = now - timedelta(days=RECENT_DAYS)
    first_week = _monday(now - timedelta(weeks=WEEKS - 1))
    out = []
    for key, label in SKILLS:
        pts = sorted(by_skill.get(key, []), key=lambda p: p.at)
        stat = SkillStat(skill=key, label=label, english=ENGLISH[key])
        if not pts:
            stat.note = _empty_note(key, course)
            out.append(stat)
            continue
        recent = [p for p in pts if p.at >= since]
        use = recent or pts
        stat.recent = bool(recent)
        stat.score = _mean(use)
        stat.enough = sum(_weight(p) for p in use) >= 1
        exam = [p for p in use if p.source in ("exam", "rehearsal")]
        stat.exam_score = _mean(exam)
        stat.exam_n = int(sum(p.n for p in exam))
        if key == "sprechen":
            stat.exam_unit, stat.exam_enough = "rehearsal parts", 6
        per_source: dict[str, list[Point]] = defaultdict(list)
        for p in use:
            per_source[p.source].append(p)
        stat.sources = [SourceStat(source=s, label=SOURCES[s][0], unit=SOURCES[s][1], score=_mean(ps) or 0.0,
                                   n=int(sum(p.n for p in ps))) for s, ps in per_source.items()]
        weeks: dict[str, list[Point]] = defaultdict(list)
        for p in pts:
            if _monday(p.at) >= first_week:
                weeks[_monday(p.at)].append(p)
        stat.trend = [WeekPoint(week=w, score=_mean(ps) or 0.0, n=int(sum(p.n for p in ps)))
                      for w, ps in sorted(weeks.items())]
        if not stat.enough:
            stat.note = "Too little data for a reliable figure yet."
        elif not stat.recent:
            stat.note = "Nothing in the last four weeks; this is from older practice."
        out.append(stat)
    exam_course = bool(course.exam)
    note = ("Practice scores, not exam scores. The exam-format figure (Goethe-style activities, without drills) "
            "is the one to hold against the 60% pass mark; drills, the Lab and card reviews run higher. "
            "Schreiben is your own rating and Sprechen is ChatGPT's assessment against the B1 criteria: "
            "neither is an examiner's mark. For Sprechen, the exam-format figure is the timed rehearsals."
            if exam_course else
            "Practice scores from lessons, the Lab, Talk and card reviews. This course has no exam, so no pass mark.")
    return SkillsOut(pass_mark=PASS_MARK if exam_course else None, skills=out, note=note)


def _empty_note(skill: str, course: CourseDef) -> str:
    if skill in ("lesen", "hoeren") and not course.exam:
        return "No scored reading or listening tasks in this course yet."
    return {
        "lesen": "No reading tasks done yet.",
        "hoeren": "No listening tasks done yet.",
        "schreiben": "No self-reviewed writing yet. Rate a task after you write it.",
        "sprechen": ("No assessed Sprechen yet. Finish a Sprechen task in Talk (at least four turns, then End) "
                     "or a timed rehearsal on the Path." if course.exam else "No Talk conversations yet."),
        "grammatik": "No Grammar Lab topics or grammar items done yet.",
        "wortschatz": "No lessons or card reviews yet.",
    }[skill]
