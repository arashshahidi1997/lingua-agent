"""Goethe B1 Sprechen (SPRECH): assessments of finished Talk tasks, and timed rehearsals of all three parts.

**Assessment.** A Sprechen task in Talk counts as *finished* when the learner ends it after at least
`MIN_TURNS` turns of their own. Ending it then asks the model, in the same call as the usual summary, for an
assessment against the public B1 Sprechen criteria: task completion, coherence, vocabulary, accuracy and,
only when some turns were spoken, pronunciation as far as the transcript shows it. Each criterion is 0–4;
the task's score is their mean over 4. The model also picks up to five Redemittel (PHRASE) that would have
helped, from a list it is given; picks that aren't on the list are dropped.

**Rehearsal.** `data/sprechen/<course>.yaml` holds rehearsal sets: a planning task (Teil 1), a topic on five
slides (Teil 2) and a partner's short presentation with questions about yours (Teil 3). A run has
preparation time, then 3 + 3 + 2 minutes; with the owner's AI the partner and examiner reply (Teil 1 and 3)
and the run ends with an assessment per Teil. Without it (guests, no connection to the model) it is a timer,
the prompts and the phrase lists, for practising aloud. Sets are `pending` until the owner approves them
(`${shared_data_dir}/sprechen_reviews.json`), like Redemittel.

Stats (`stats/skills.py`) reads the assessments as Sprechen's evidence; the Path's Sprechen steps read the
finished tasks and runs.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field, model_validator

from ..models.base import utcnow
from . import phrases as P
from .models import ScenarioDef, ScenarioPhrase
from .talk import TalkMessage, TalkSummaryDraft, _lang_name

DATA = Path(__file__).parent / "data" / "sprechen"
MIN_TURNS = 4                                  # learner turns before an ended task counts as finished
PREP_MINUTES = 15                              # the exam's preparation time
PART_SECONDS = {1: 180, 2: 180, 3: 120}        # about 3, 3 and 2 minutes per Teil
CRITERIA: tuple[tuple[str, str], ...] = (
    ("task", "Task completion"),
    ("coherence", "Coherence and fluency"),
    ("vocabulary", "Range of words"),
    ("accuracy", "Grammar and accuracy"),
    ("pronunciation", "Pronunciation, from the transcript"),
)
# Redemittel sets (PHRASE) that serve each Teil, in the order they are offered.
TEIL_SETS: dict[int, tuple[str, ...]] = {
    1: ("rm-planen", "rm-vorschlagen", "rm-zustimmen", "rm-reagieren"),
    2: ("rm-praesentieren", "rm-meinung"),
    3: ("rm-feedback", "rm-meinung", "rm-zustimmen"),
}
Review = Literal["pending", "approved"]


# ---- assessment ---------------------------------------------------------------------------

class Criterion(BaseModel):
    score: int = Field(description="0 = not shown, 1 = well below B1, 2 = partly B1, 3 = B1, 4 = clearly B1 or above.")
    comment: str = Field(description="One short sentence in English, with a concrete example from the learner's lines.")


class HelpfulPhrase(BaseModel):
    id: str = Field(description="A phrase id from the list given.")
    where: str = Field(description="One short sentence in English: where in the conversation it would have helped.")


class SprechenAssessment(BaseModel):
    task: Criterion = Field(description="Did the learner do what the task asks (all points covered, own ideas, a result)?")
    coherence: Criterion = Field(description="Connected, fluent, reacts to the partner; linking words.")
    vocabulary: Criterion = Field(description="Range and fit of words and Redemittel for B1.")
    accuracy: Criterion = Field(description="Grammar: verb position, endings, tenses, prepositions.")
    pronunciation: Criterion | None = Field(
        description="Only when some learner turns are marked [spoken]: judge only from what speech recognition "
                    "made of them (misrecognised words hint at unclear sounds), and say it is a rough guess. "
                    "null when every turn was typed.")
    summary: str = Field(description="Two sentences in English: overall level for B1 Sprechen and the one thing to work on.")
    helpful_phrases: list[HelpfulPhrase] = Field(default_factory=list, description="Up to 5 phrases from the list that would have helped.")


class TalkExamSummaryDraft(TalkSummaryDraft):
    """A finished Sprechen task: the usual summary plus the assessment, in one model call."""
    assessment: SprechenAssessment


def _clamp(n: int) -> int:
    return max(0, min(4, int(n)))


def assessment_score(a: SprechenAssessment) -> float:
    crits = [c for c in (a.task, a.coherence, a.vocabulary, a.accuracy, a.pronunciation) if c is not None]
    return round(sum(_clamp(c.score) for c in crits) / (4 * len(crits)), 3) if crits else 0.0


class CriterionOut(BaseModel):
    key: str
    label: str
    score: int
    comment: str


class PhraseOut(BaseModel):
    id: str
    text: str
    gloss: str
    set_id: str
    set_title: str
    where: str = ""


class AssessmentOut(BaseModel):
    score: float                      # 0–1: the criteria's mean over 4
    criteria: list[CriterionOut]
    summary: str
    phrases: list[PhraseOut]          # the Redemittel that would have helped


def phrase_pool(course_id: str, teile: list[int], extra_sets: tuple[str, ...] | list[str] = ()) -> list[tuple[P.PhraseSet, P.Phrase]]:
    """(set, phrase) for the Redemittel sets serving these Teile (plus `extra_sets`), without repeats."""
    book = P.load(course_id)
    if not book:
        return []
    order: list[str] = []
    for sid in [*extra_sets, *(s for t in teile for s in TEIL_SETS.get(t, ()))]:
        if sid not in order:
            order.append(sid)
    sets = {s.id: s for s in book.sets}
    return [(sets[sid], p) for sid in order if sid in sets for p in sets[sid].phrases]


def pool_prompt(pool: list[tuple[P.PhraseSet, P.Phrase]]) -> str:
    return "\n".join(f"- {p.id}: {p.text} ({p.gloss})" for _s, p in pool) or "(none)"


def assessment_out(a: SprechenAssessment, pool: list[tuple[P.PhraseSet, P.Phrase]]) -> AssessmentOut:
    by_id = {p.id: (s, p) for s, p in pool}
    crits = []
    for key, label in CRITERIA:
        c = getattr(a, key)
        if c is not None:
            crits.append(CriterionOut(key=key, label=label, score=_clamp(c.score), comment=c.comment.strip()))
    phrases, seen = [], set()
    for h in a.helpful_phrases:
        if h.id in by_id and h.id not in seen:
            seen.add(h.id)
            s, p = by_id[h.id]
            phrases.append(PhraseOut(id=p.id, text=p.text, gloss=p.gloss, set_id=s.id, set_title=s.title_target,
                                     where=h.where.strip()))
    return AssessmentOut(score=assessment_score(a), criteria=crits, summary=a.summary.strip(), phrases=phrases[:5])


RUBRIC = (
    "Assess against the Goethe-Zertifikat B1 Sprechen criteria, each 0–4 (0 not shown, 1 well below B1, "
    "2 partly B1, 3 B1, 4 clearly B1 or above): task completion, coherence and fluency (incl. reacting to the "
    "partner), vocabulary range, grammatical accuracy, and pronunciation only if some learner turns are marked "
    "[spoken] (then judge only from what speech recognition made of them, and call it a rough guess; else null). "
    "Be fair and concrete: a B1 candidate makes mistakes; what counts is whether the message gets across. "
    "Write comments and the summary in English. Pick up to 5 Redemittel from the list below that the learner "
    "did not use but would have helped, by id, each with where it would have helped.\n"
)


def learner_lines(messages: list[TalkMessage], who: str = "Partner") -> str:
    lines = []
    for m in messages:
        if m.role == "user":
            lines.append(f"Learner{' [spoken]' if m.audio else ''}: {m.content}")
        else:
            lines.append(f"{who}: {m.content}")
    return "\n".join(lines) or "(nothing)"


def talk_exam_prompt(messages: list[TalkMessage], scenario: ScenarioDef, target: str, support: str,
                     pool: list[tuple[P.PhraseSet, P.Phrase]]) -> str:
    card = "\n".join(f"- {c}" for c in scenario.card)
    return (
        f"Review this {_lang_name(target)} speaking task by a B1 learner (support language {_lang_name(support)}). "
        f"It is an exam task: {scenario.title}.\nThe learner's goal: {scenario.goal}\n"
        + (f"Task card:\n{card}\n" if card else "")
        + f"\nWrite `went_well` in {_lang_name(support)}; list up to 5 real mistakes from the Learner lines only "
        f"(`you_said` verbatim, `better` in {_lang_name(target)}, `note` in {_lang_name(support)}); up to 6 useful "
        f"words or phrases from the conversation as `new_words` (`tr` null, `gloss` in {_lang_name(support)}).\n"
        f"Then `assessment`. {RUBRIC}\nRedemittel:\n{pool_prompt(pool)}\n\n"
        f"Conversation:\n{learner_lines(messages)}\n"
    )


def teil_of(scenario: ScenarioDef) -> int | None:
    m = re.search(r"Teil (\d)", scenario.title)
    return int(m.group(1)) if m else None


# ---- rehearsal sets ---------------------------------------------------------------------

class PlanTask(BaseModel):            # Teil 1
    title_target: str
    situation: str                    # English
    partner: str                      # English: who the partner is
    card: list[str]
    opener: str
    opener_gloss: str


class Slide(BaseModel):
    title: str                        # German, as on the slide
    hint: str                         # English: what to say


class Presentation(BaseModel):        # Teil 2
    topic: str
    gloss: str
    slides: list[Slide]

    @model_validator(mode="after")
    def _five(self) -> Presentation:
        if len(self.slides) != 5:
            raise ValueError(f"{self.topic}: a presentation has five slides")
        return self


class Question(BaseModel):
    who: str
    text: str


class Feedback(BaseModel):            # Teil 3
    partner: str                      # the partner's name, as in Teil 1
    partner_topic: str
    partner_talk: str                 # German: the partner's presentation, in short
    partner_gloss: str                # English
    questions: list[Question]         # about the learner's presentation (partner, then examiner)


class Rehearsal(BaseModel):
    id: str
    title: str
    review: Review = "pending"
    teil1: PlanTask
    teil2: Presentation
    teil3: Feedback


class RehearsalBook(BaseModel):
    course: str
    license: str = ""
    rehearsals: list[Rehearsal]

    @model_validator(mode="after")
    def _unique(self) -> RehearsalBook:
        ids = [r.id for r in self.rehearsals]
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate rehearsal ids")
        return self


@lru_cache(maxsize=8)
def _load(path: str, mtime: float) -> RehearsalBook:
    return RehearsalBook.model_validate(yaml.safe_load(Path(path).read_text("utf-8")))


def load(course_id: str) -> RehearsalBook | None:
    path = DATA / f"{course_id}.yaml"
    if not path.exists():
        return None
    return _load(str(path), path.stat().st_mtime)


def approvals_path(shared_dir: Path) -> Path:
    return shared_dir / "sprechen_reviews.json"


def approvals(shared_dir: Path) -> dict[str, str]:
    path = approvals_path(shared_dir)
    try:
        return json.loads(path.read_text("utf-8")) if path.exists() else {}
    except ValueError:
        return {}


def set_approval(shared_dir: Path, rehearsal_id: str, review: Review) -> None:
    data = approvals(shared_dir)
    data[rehearsal_id] = review
    path = approvals_path(shared_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1), "utf-8")


def visible(book: RehearsalBook, shared_dir: Path, owner: bool) -> list[Rehearsal]:
    reviewed = approvals(shared_dir)
    out = [r.model_copy(update={"review": reviewed.get(r.id, r.review)}) for r in book.rehearsals]
    return [r for r in out if owner or r.review == "approved"]


# ---- a run ------------------------------------------------------------------------------

class RehearsalPart(BaseModel):
    messages: list[TalkMessage] = Field(default_factory=list)
    slides: list[int] = Field(default_factory=list)   # Teil 2: the slide (0–4) of each learner turn
    memo: str = ""
    seconds: int = 0


class RehearsalSession(BaseModel):
    id: str
    course_id: str
    rehearsal_id: str
    target: str
    support: str
    mode: Literal["ai", "self"]       # with the owner's AI partner, or a timer for practising aloud
    parts: dict[str, RehearsalPart] = Field(default_factory=lambda: {"1": RehearsalPart(), "2": RehearsalPart(),
                                                                       "3": RehearsalPart()})
    prep_seconds: int = 0
    finished: bool = False
    finished_at: datetime | None = None
    review: dict | None = None        # RehearsalReviewOut, stored when finished
    provider: str | None = None
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class RehearsalAssessmentDraft(BaseModel):
    """What the model writes at the end of a run."""
    teil1: SprechenAssessment | None = Field(description="Teil 1 (planning together); null if the learner said nothing.")
    teil2: SprechenAssessment | None = Field(description="Teil 2 (presentation); null if the learner said nothing.")
    teil3: SprechenAssessment | None = Field(description="Teil 3 (feedback and questions); null if the learner said nothing.")
    overall: str = Field(description="Two or three sentences in English: how this run would do at B1, and what to practise next.")


class TeilOut(BaseModel):
    teil: int
    seconds: int
    target_seconds: int
    turns: int
    assessment: AssessmentOut | None = None


class RehearsalReviewOut(BaseModel):
    score: float | None               # mean of the Teile assessed; None for a timer-only run
    overall: str
    parts: list[TeilOut]


def learner_turns(part: RehearsalPart) -> int:
    return sum(1 for m in part.messages if m.role == "user")


def teil1_scenario(r: Rehearsal) -> ScenarioDef:
    t = r.teil1
    name = t.partner.split(",")[0].strip()
    return ScenarioDef(
        id=f"{r.id}-1", unit="", exam=True, title=f"Sprechen Teil 1 · {t.title_target}", title_target=t.title_target,
        setting=t.situation, persona=t.partner, card=t.card,
        goal="Agree with the partner on every point of the card.",
        instructions=(
            "This is a timed rehearsal of Goethe-Zertifikat B1, Sprechen Teil 1 (about 3 minutes). Work through "
            "the card points, roughly in order. Make your own concrete proposals and sometimes disagree politely "
            "with a reason, so the learner has to negotiate and find a compromise. Accept a good proposal after "
            f"a turn or two. Keep turns short (one or two sentences): it is a dialogue. You are {name}; keep the "
            "form of address from the persona. When every point is agreed, sum up the plan in one sentence."),
        opener=ScenarioPhrase(text=t.opener, gloss=t.opener_gloss),
    )


def teil3_scenario(r: Rehearsal, presentation: str) -> ScenarioDef:
    t = r.teil3
    qs = "\n".join(f"- {q.who}: {q.text}" for q in t.questions)
    return ScenarioDef(
        id=f"{r.id}-3", unit="", exam=True, title="Sprechen Teil 3 · Rückmeldung und Fragen",
        title_target="Über ein Thema sprechen",
        setting=(f"The learner has just given a presentation on \"{r.teil2.topic}\". The partner, {t.partner}, gave "
                 f"one on \"{t.partner_topic}\": {t.partner_talk}"),
        persona=(f"{t.partner}, the learner's exam partner (same form of address as in Teil 1), and the examiner "
                 "(\"Prüferin\", always \"Sie\")."),
        goal="Give feedback on the partner's presentation, ask a question, and answer questions about your own.",
        instructions=(
            "This is a timed rehearsal of Goethe-Zertifikat B1, Sprechen Teil 3 (about 2 minutes). First the "
            f"learner reacts to {t.partner}'s presentation and asks a question: as {t.partner}, answer it briefly "
            f"(one or two sentences). Then ask the learner one question about their presentation, as {t.partner}. "
            "After their answer, ask one more short question as the examiner, starting with \"Prüferin:\". "
            "After that answer, thank them briefly. Questions may follow these, or what the learner actually "
            f"said:\n{qs}\nWhat the learner said in their presentation:\n{presentation or '(nothing recorded)'}"),
        opener=ScenarioPhrase(text=t.partner_talk, gloss=t.partner_gloss),
    )


def presentation_text(r: Rehearsal, part: RehearsalPart) -> str:
    lines = []
    users = [m for m in part.messages if m.role == "user"]
    for i, m in enumerate(users):
        slide = part.slides[i] if i < len(part.slides) else 0
        title = r.teil2.slides[min(max(slide, 0), 4)].title
        lines.append(f"[slide {slide + 1}: {title}]{' [spoken]' if m.audio else ''} {m.content}")
    return "\n".join(lines)


def rehearsal_prompt(r: Rehearsal, sess: RehearsalSession, pool: list[tuple[P.PhraseSet, P.Phrase]]) -> str:
    p1, p2, p3 = (sess.parts[k] for k in ("1", "2", "3"))
    card = "\n".join(f"- {c}" for c in r.teil1.card)
    slides = "\n".join(f"{i + 1}. {s.title}" for i, s in enumerate(r.teil2.slides))

    def took(part: RehearsalPart, n: int) -> str:
        return f"(took {part.seconds} s of about {PART_SECONDS[n]} s)"

    return (
        f"A B1 learner of {_lang_name(sess.target)} (support language {_lang_name(sess.support)}) has just done a timed "
        "rehearsal of the Goethe-Zertifikat B1 Sprechen exam. Assess each Teil separately "
        "(null for a Teil where the learner said nothing), then write `overall`.\n"
        f"{RUBRIC}For Teil 2, task completion means: all five slides covered, with own experience, the situation "
        "in their country, pros and cons and an opinion, and a clear start and end. In Teil 3 it means: feedback "
        "on the partner's talk, a question, and answers to the questions.\n"
        f"Redemittel:\n{pool_prompt(pool)}\n\n"
        f"Teil 1, plan together ({r.teil1.title_target}) {took(p1, 1)}. Card:\n{card}\n"
        f"{learner_lines(p1.messages, r.teil1.partner.split(',')[0].strip())}\n\n"
        f"Teil 2, presentation \"{r.teil2.topic}\" {took(p2, 2)}. Slides:\n{slides}\n"
        f"{presentation_text(r, p2) or '(nothing)'}\n\n"
        f"Teil 3, feedback and questions {took(p3, 3)}:\n{learner_lines(p3.messages, r.teil3.partner)}\n"
    )


def review_out(sess: RehearsalSession, draft: RehearsalAssessmentDraft | None,
               pool: list[tuple[P.PhraseSet, P.Phrase]]) -> RehearsalReviewOut:
    parts = []
    scores = []
    for n in (1, 2, 3):
        part = sess.parts[str(n)]
        a = getattr(draft, f"teil{n}") if draft else None
        out = assessment_out(a, pool) if a is not None and learner_turns(part) else None
        if out:
            scores.append(out.score)
        parts.append(TeilOut(teil=n, seconds=part.seconds, target_seconds=PART_SECONDS[n],
                             turns=learner_turns(part), assessment=out))
    score = round(sum(scores) / len(scores), 3) if scores else None
    overall = draft.overall.strip() if draft else ""
    return RehearsalReviewOut(score=score, overall=overall, parts=parts)
