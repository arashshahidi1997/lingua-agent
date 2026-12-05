---
title: "lingua: Redemittel and context exercises in the Lab (PHRASE)"
date: 2026-12-05
timestamp: 20261205-034149
tags: [handoff]
series: de-b1
branch: claude/phrase-20231b
status: open
git_commit: 8036ce4
refs: [src/lingua_agent/course/phrases.py, src/lingua_agent/course/data/phrases/de-en-b1.yaml, src/lingua_agent/api/phrase_routes.py, src/lingua_agent/cli.py, web/src/views/PhraseSet.tsx, web/src/components/PhraseLinks.tsx, web/src/lib/phrases-api.ts, tests/test_phrases.py]
---

# Redemittel and context exercises (PHRASE)

Arash asked on 2026-12-05 for common phrases and context exercises in the Lab. Branch `claude/phrase-20231b`
(worktree), rebased on main 6d5424e (after COURSEDE and STAGE). Not pushed, no build into web/dist, no live restart.

## What Arash gets
- **Redemittel** on the Path (after Grammatik, before the Goethe section) and in Library → Grammar (under the
  topics): **10 sets, 65 phrases, 40 exercises**, all original (CC BY 4.0), all `review: pending` (owner only
  until approved in the set: "Approve for everyone").
  - General: *Die eigene Meinung sagen*, *Zustimmen und widersprechen*, *Vorschläge machen*,
    *Annehmen und ablehnen*, *Persönliche E-Mail – Anfang und Schluss*, *Formelle E-Mail – Anfang und
    Schluss*, *Formell oder informell? du oder Sie*.
  - **Exam** (ExamTag from COURSEDE): *Gemeinsam etwas planen* (Sprechen 1), *Eine Präsentation gliedern*
    (Sprechen 2), *Rückmeldung geben und nachfragen* (Sprechen 3).
- **A set**: short English intro, "Used in" chips that open the Schreiben tasks / Sprechen scenarios, then
  each phrase with English, register chip (formal · Sie / informal · du), a usage note, an original example
  sentence, Piper play buttons for phrase and example, and **+ Card** (a Review card: German front, example
  under it, English behind; tag `phrase`; adding twice does nothing).
- **Practise in context** (4 per set): *gap* in a short dialogue (choices, or typed), *register* (pick the
  line that fits the person), *order* (tap the chunks of a reply in order). The server checks; answers and
  the "why" come back only after you commit. Typed gaps use the Grammar Lab's German rules (capitals count,
  ae/oe/ue/ss pass with a note). Score saved per set (`CourseProgress.phrases`), "best %" in the list.
- **Links back**: the Schreiben task intro and the Sprechen task card (TalkChat and the copyable prompt
  screen) show "Redemittel for this task" chips into the matching sets. Every Schreiben task and all three
  Sprechen tasks have at least one set.

## How it works
- Data: `course/data/phrases/de-en-b1.yaml` (own file, no edits to the course or grammar YAML). Model and
  checks: `course/phrases.py` (validates shape: one ___ per gap, answer among choices, ≥3 order parts,
  unique ids). Approvals: `${shared_data_dir}/phrase_reviews.json`.
- API: `api/phrase_routes.py` under `/api/courses/{course}/phrases…` and `/phrase-links`.
- Audio: `/api/tts` (Piper, cached). Each phrase has a spoken form without the "…" (`speak:` overrides
  three that sounded odd). `lingua-agent voices render-phrases [de-en-b1]` pre-renders all 130 clips:
  22 s on the XPS in scratch, 14 MB in `tts_cache`.
- Shared files touched lightly: `models.py` (one field), `api/main.py`, `cli.py` (one command), `App.tsx`,
  `nav.ts` (overlay `phrases`), `Path.tsx`, `Library.tsx`, `WritingTask.tsx`, `TalkChat.tsx`,
  `ChatbotPrompt.tsx` (one line each plus an import).

## Checks
pytest all passed (10 new in `tests/test_phrases.py`, incl. every example contains its phrase's words and
every link names a real task/scenario), ruff, `tsc -b`, eslint src, vite build into a scratch outDir.
In the app (API :8015 on `.scratch/phrase-data` with a copy of the thorsten voice, Vite :5185; 1204×585 and
753×1036): Path list, set screen, + Card, example audio (206 from /tts), all three exercise kinds incl.
a wrong choice and a typed answer with the umlaut note, completion 3/4 → best 75 %, Schreiben intro chips;
re-checked the Path order after the rebase. Not checked: the tablet itself, Review showing a phrase card
(the API test covers the card), listening to all 130 clips.

## For lingua-manager (on Arash's go)
Merge, build, restart as usual. Optional, so the first plays start at once:
`LINGUA_DATA_DIR=<live data dir> lingua-agent voices render-phrases` (~25 s, Piper only).

## Decisions for Arash
- Review the German in the sets (approve per set in the app). Typed gaps are case-sensitive, as in the
  Grammar Lab.
- Phrase cards are recognition cards (German → English), like the reading-help cards. Say if you'd rather
  have them productive (English → German) for active use in Schreiben/Sprechen.
