"""Talk: role-play conversations with an AI character, with gentle corrections.

Each assistant turn is structured (`TalkTurn`): what the character says, its
transliteration and meaning, and — only when needed — a correction of the
learner's last message. Ending a session produces a `TalkSummaryDraft` whose
mistakes and new words become flashcards.
"""

from __future__ import annotations

import time
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from ..ai.base import AIProvider
from ..languages import get_language
from ..languages.registry import Script
from ..models.base import utcnow
from .models import CourseDef, ScenarioDef


class TalkTurn(BaseModel):
    text: str = Field(description="What the character says, in the target language. 1–2 short sentences.")
    tr: str | None = Field(None, description="Transliteration of `text` (Latin script), if the target uses another script.")
    gloss: str | None = Field(None, description="Meaning of `text` in the support language.")
    correction: str | None = Field(None, description="One short sentence in the support language, only if the learner's last message had a real mistake; otherwise null.")
    better: str | None = Field(None, description="A corrected, natural version of the learner's last message in the target language; null if it was fine.")
    memo: str | None = Field(None, description="Running notes on the whole conversation so far, updated with this turn: what was agreed or decided, facts the learner told about themselves, where the task stands. Support language, at most 60 words.")


class TalkMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    turn: TalkTurn | None = None
    audio: str | None = None  # the learner's recording for a spoken turn (file name under talk_audio/<session>/)
    latency_ms: int | None = None  # assistant turns: how long the model took
    created_at: datetime = Field(default_factory=utcnow)


class TalkSession(BaseModel):
    id: str
    course_id: str | None = None
    scenario_id: str | None = None
    target: str
    support: str
    messages: list[TalkMessage] = Field(default_factory=list)
    ended: bool = False
    summary: dict | None = None  # stored when ended; ending again returns it
    memo: str = ""  # running notes the model keeps; sent instead of the turns that fall out of the window
    provider: str | None = None  # who wrote the last reply ("codex", "openai", "mock", …)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class TalkMistake(BaseModel):
    you_said: str
    better: str
    note: str


class TalkWord(BaseModel):
    text: str
    tr: str | None = None
    gloss: str


class TalkSummaryDraft(BaseModel):
    went_well: str = Field(description="One or two encouraging sentences in the support language.")
    mistakes: list[TalkMistake] = Field(default_factory=list, description="Up to 5 real mistakes from the learner's messages.")
    new_words: list[TalkWord] = Field(default_factory=list, description="Up to 6 useful target-language words or phrases from the conversation the learner should learn.")


def _lang_name(code: str) -> str:
    try:
        return get_language(code).name
    except Exception:  # unknown code: fall back to the code itself
        return code


TRANSLIT_HINT = {
    "fa": "Transliterate Persian with: â = long a, a/e/o short vowels, i = ee, u = oo, kh, gh, sh, zh, ch; ezafe as -e / -ye.",
    "ru": "Transliterate Russian with simple English-style romanisation (zh, kh, ts, ch, sh, shch, y).",
}


def persona_name(scenario: ScenarioDef) -> str:
    """Short display name from the persona text: "Maryam (مریم), around 30, …" → "Maryam"."""
    return scenario.persona.strip().split("(")[0].split(",")[0].strip() or "Partner"


def _transcript(session: TalkSession, persona_name: str, last: int | None = None) -> str:
    messages = session.messages if last is None else session.messages[-last:] if last > 0 else []
    lines = []
    for m in messages:
        who = "Learner" if m.role == "user" else persona_name
        lines.append(f"{who}: {m.content}")
    return "\n".join(lines) or "(no messages yet)"


def turn_prompt(session: TalkSession, scenario: ScenarioDef | None, course: CourseDef | None,
                user_message: str, *, profile: str = "", last: int | None = None) -> str:
    """One turn's prompt: scenario, learner profile, running memo and the last `last` messages.

    The conversation lives in lingua (the session file), not in the model's own thread, so every call is
    self-contained: what fell out of the window is carried by the memo the model updates each turn.
    """
    target, support = _lang_name(session.target), _lang_name(session.support)
    level = course.level if course else "A1"
    if scenario:
        role = (f"Role-play scenario.\nSetting: {scenario.setting.strip()}\nYou play: {scenario.persona.strip()}\n"
                f"The learner's goal: {scenario.goal}\n")
        if scenario.instructions.strip():
            role += f"How to run this task:\n{scenario.instructions.strip()}\n"
        name = persona_name(scenario)
    else:
        role = "Free conversation. You are a friendly conversation partner from a country where the language is spoken.\n"
        name = "Partner"
    length = "1–2 short sentences" if level.startswith("A") else "one to three sentences"
    shown = len(session.messages) if last is None else min(last, len(session.messages))
    earlier = len(session.messages) - shown
    memo = session.memo.strip() or "(none yet)"
    return (
        f"You are helping a {level} learner practise speaking {target}. Their support language is {support}.\n"
        f"{role}\n"
        + (f"About the learner:\n{profile.strip()}\n\n" if profile.strip() else "")
        + "Rules:\n"
        f"- Stay in character and reply ONLY in simple, natural, everyday spoken {target} at {level} level: {length}, "
        "and usually end with a question or a prompt so the conversation keeps going.\n"
        "- Recast gently: never lecture inside the conversation. If the learner's last message has a real mistake, "
        f"put a one-sentence explanation in `correction` (in {support}) and a corrected version in `better` (in {target}). "
        "If it was fine or only informal, set both to null. A spoken turn comes from speech recognition: ignore "
        "missing punctuation and capitalisation.\n"
        f"- If the learner writes in {support} or seems stuck, answer in simple {target} and include in `gloss` what they could say.\n"
        f"- `gloss` is the meaning of your reply in {support}. {TRANSLIT_HINT.get(session.target, '')}\n"
        "- `memo`: update the running notes below with this turn (keep what still matters, add what is new).\n\n"
        f"Running notes ({earlier} earlier message{'s' if earlier != 1 else ''} not shown):\n{memo}\n\n"
        f"Last messages:\n{_transcript(session, name, last)}\n\n"
        f"Learner's new message: {user_message}\n"
    )


def summary_prompt(session: TalkSession, scenario: ScenarioDef | None) -> str:
    target, support = _lang_name(session.target), _lang_name(session.support)
    goal = f"The learner's goal was: {scenario.goal}\n" if scenario else ""
    return (
        f"Review this {target} conversation practice by a beginner (support language {support}).\n{goal}"
        f"Write `went_well` in {support}; list up to 5 real mistakes from the Learner lines only "
        f"(`you_said` verbatim, `better` in {target}, `note` in {support}); and up to 6 useful {target} words or "
        f"phrases from the conversation as `new_words` with `tr` and `gloss` in {support}. "
        f"{TRANSLIT_HINT.get(session.target, '')}\n\n"
        f"Conversation:\n{_transcript(session, 'Partner')}\n"
    )


def opener_turn(scenario: ScenarioDef) -> TalkTurn:
    o = scenario.opener
    return TalkTurn(text=o.text, tr=o.tr, gloss=o.gloss)


def take_turn(provider: AIProvider, session: TalkSession, scenario: ScenarioDef | None,
              course: CourseDef | None, user_message: str, *, profile: str = "", last: int | None = None,
              audio: str | None = None) -> TalkMessage:
    prompt = turn_prompt(session, scenario, course, user_message, profile=profile, last=last)
    started = time.monotonic()
    turn = provider.generate_structured(
        prompt, TalkTurn,
        context={"target_language": session.target, "source_language": session.support,
                 "text": user_message, "scenario": scenario.model_dump() if scenario else None},
    )
    latency = int((time.monotonic() - started) * 1000)
    session.messages.append(TalkMessage(role="user", content=user_message, audio=audio))
    if turn.memo and turn.memo.strip():
        session.memo = turn.memo.strip()[:1000]
    reply = TalkMessage(role="assistant", content=turn.text, turn=turn.model_copy(update={"memo": None}),
                        latency_ms=latency)
    session.messages.append(reply)
    session.provider = getattr(provider, "name", None)
    session.updated_at = utcnow()
    return reply


def summarize(provider: AIProvider, session: TalkSession, scenario: ScenarioDef | None) -> TalkSummaryDraft:
    if not any(m.role == "user" for m in session.messages):
        return TalkSummaryDraft(went_well="You opened the conversation. Say a few things next time and you'll get feedback here.")
    return provider.generate_structured(
        summary_prompt(session, scenario), TalkSummaryDraft,
        context={"target_language": session.target, "source_language": session.support,
                 "messages": [m.model_dump(mode="json") for m in session.messages]},
    )


# ---- prompts for the learner's own chatbot ---------------------------------------------

def _uses_translit(code: str) -> bool:
    """Whether replies should carry a Latin transliteration (Persian, Russian, …; not German or Italian)."""
    if code in TRANSLIT_HINT:
        return True
    try:
        return get_language(code).script != Script.LATIN
    except KeyError:
        return False


def _beginner(level: str) -> bool:
    return not level or level.upper().startswith("A")


def prompt_format_note(course: CourseDef, *, voice: bool = False) -> str:
    """One line for the learner on what the chatbot's replies will look like (shown above the prompt)."""
    target = _lang_name(course.target)
    if voice:
        return (f"For a voice mode: the character only speaks {target}, without "
                f"{'transliteration or ' if _uses_translit(course.target) else ''}translations read aloud. "
                "Paste it, then switch the chatbot to voice.")
    if _uses_translit(course.target):
        return f"Each reply comes as {target}, transliteration and meaning, with a “Better:” line when you make a mistake."
    if _beginner(course.level):
        return f"Each reply comes in {target} with its meaning, and a “Better:” line when you make a mistake."
    return (f"Replies are in {target} only, with the meaning of a hard word in brackets, and a “Better:” line "
            "when you make a mistake. Say “end” for feedback.")


def chatbot_prompt(course: CourseDef, scenario: ScenarioDef, *, voice: bool = False) -> str:
    """A role-play prompt to paste into any AI chatbot (ChatGPT, Claude, Gemini, …).

    Written in the support language so every chatbot follows it; built from the scenario and the words of
    its unit and the units before it, so the conversation stays at the learner's level. `voice` drops the
    transliteration and translation lines, which a voice mode would otherwise read aloud. Exam scenarios
    (with `instructions` and a `card`) carry their task rules, and a course at B1 or above gets replies in
    the target language only, with exam-style feedback at the end.
    """
    target, support = _lang_name(course.target), _lang_name(course.support)
    translit, beginner = _uses_translit(course.target), _beginner(course.level)
    order = [u.id for u in course.units]
    # A scenario outside the units (an exam task) brings only its own phrases.
    upto = order[: order.index(scenario.unit) + 1] if scenario.unit in order else (order if scenario.unit else [])
    words: list[str] = []
    for unit in course.units:
        if unit.id not in upto:
            continue
        for lesson in unit.lessons:
            if lesson.kind == "script":
                continue
            for it in lesson.items:
                words.append(f"{it.text} ({it.tr}) = {it.gloss}" if it.tr else f"{it.text} = {it.gloss}")
    for p in scenario.useful:
        line = f"{p.text} ({p.tr}) = {p.gloss}" if p.tr else f"{p.text} = {p.gloss}"
        if line not in words:
            words.append(line)
    # The scenario's own unit matters most: keep its words, then the most recent earlier ones.
    words = words[-40:]
    hint = TRANSLIT_HINT.get(course.target, "")
    if voice:
        format_rules = (f"- We're talking by voice: speak only {target}, slowly and clearly. No "
                        f"{'transliteration, no ' if translit else ''}translations, unless I ask "
                        f"\"what does that mean?\".\n"
                        f"- If I make a mistake, answer in character first, then say the better version once, "
                        f"briefly, in {support}.")
        opener = scenario.opener.text
    elif translit:
        format_rules = (f"- Write each of your turns as three lines: the {target} sentence, its transliteration in "
                        f"Latin letters, and the {support} meaning in brackets. {hint}\n"
                        f"- If my message has a real mistake, reply in character first, then add one short line "
                        f"starting with \"Better:\" giving the corrected {target}, with a few words of "
                        f"explanation in {support}. Don't correct informal spoken forms that are fine.")
        opener = f"{scenario.opener.text}\n{scenario.opener.tr or ''}\n({scenario.opener.gloss})".strip()
    else:
        meaning = (f"- Write each of your turns as two lines: the {target} sentence and the {support} meaning in "
                   f"brackets.\n" if beginner else
                   f"- Write only {target}. If you use a word I probably don't know at {course.level}, add its "
                   f"{support} meaning in brackets right after it.\n")
        format_rules = (meaning +
                        f"- If my message has a real mistake, reply in character first, then add one short line "
                        f"starting with \"Better:\" giving the corrected {target}, with a few words of "
                        f"explanation in {support}. Don't correct informal spoken forms that are fine.")
        opener = f"{scenario.opener.text}\n({scenario.opener.gloss})" if beginner else scenario.opener.text
    if beginner:
        who = f"I'm a beginner ({course.level})"
        style = (f"- Stay in character. Use simple, natural, everyday spoken {target}: one or two short sentences "
                 f"per turn, and usually end with a simple question so I can answer.\n")
        vocab_rule = "- Mostly use words I already know (list below). Bring in at most one new word per turn.\n"
        end_rule = ("- When I say \"end\", step out of the role and give me: what went well, up to five mistakes "
                    "with better versions, and five useful new words with their meanings.\n\n")
    else:
        who = f"I'm an intermediate learner ({course.level})"
        style = (f"- Stay in character. Use natural spoken {target} at {course.level} level: short turns (one to "
                 f"three sentences), so I do most of the talking.\n")
        vocab_rule = (f"- Keep to {course.level} vocabulary and grammar. "
                      f"{'Give me chances to use the words and phrases below.' if words else ''}"
                      .rstrip() + "\n")
        end_rule = ("- When I say \"end\", step out of the role and give me feedback in "
                    f"{support}: did I complete the task, how well did I interact (react, agree, disagree, ask), "
                    "range of words and phrases, up to five grammar or wording mistakes with better versions, "
                    "and two phrases I could have used.\n\n")
    task = ""
    if scenario.instructions.strip():
        task += f"Task rules\n{scenario.instructions.strip()}\n\n"
    if scenario.card:
        task += "My task card\n" + "\n".join(f"- {c}" for c in scenario.card) + "\n\n"
    word_head = "Words I know" if beginner else "Words and phrases to practise"
    return (
        f"Let's practise {target} conversation. {who}; my own language is {support}.\n\n"
        f"Role-play\n"
        f"- Setting: {scenario.setting.strip()}\n"
        f"- You play: {scenario.persona.strip()}\n"
        f"- My goal: {scenario.goal.strip()}\n\n"
        f"{task}"
        f"How to talk with me\n"
        f"{style}"
        f"{format_rules}\n"
        f"{vocab_rule}"
        f"- If I write in {support} or seem stuck, give me the {target} sentence I could say.\n"
        f"{end_rule}"
        + (f"{word_head}\n" + "\n".join(f"- {w}" for w in words) + "\n\n" if words else "")
        + f"Start now, in character, with this line:\n{opener}"
    )
