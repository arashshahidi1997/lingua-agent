---
title: "lingua: etymology panel and Wortfamilien (ETYM)"
date: 2026-12-05
timestamp: 20261205-132036
tags: [handoff]
series: de-b1
branch: claude/etym-929654
status: open
git_commit: 300f03f
refs: [src/lingua_agent/dictionary/build.py, src/lingua_agent/dictionary/etymology.py, src/lingua_agent/dictionary/story.py, src/lingua_agent/dictionary/data/affixes-de.yaml, src/lingua_agent/api/look_routes.py, src/lingua_agent/course/families.py, src/lingua_agent/course/data/families/de-en-b1.yaml, src/lingua_agent/api/family_routes.py, web/src/components/OriginPanel.tsx, web/src/components/ReadingHelp.tsx, web/src/views/WordFamily.tsx, web/src/lib/look-api.ts, web/src/lib/families-api.ts, tests/test_etym.py, tests/test_families.py]
---

# Etymology panel and Wortfamilien (ETYM)

Arash asked (2026-12-05) for etymology of German words, with yourdailygerman.com as the model for the style
(word families told as a story). Branch `claude/etym-929654` (worktree), rebased on main 7b54418 (after PATHDE
and STATS). Not pushed, no build into web/dist, no live restart, live data untouched.

## 1. Origin panel (tap a word → "Origin")
The LOOK popover has a new **Origin** button next to Explain. It opens a side panel (landscape) or bottom
sheet (portrait), like the phrase explainer:
- **Source chip**: Germanic / Latin / French / Greek / Made in German, with "inherited, back through Middle
  High German", "Borrowed from Latin" etc., and "earlier from Latin" when the text says so.
- **Made of**: the word split into prefix + root + suffix (Bestellung = be- + stellen + -ung). Wiktionary's own
  analysis, expanded one level (bestellen + -ung → be- + stellen + -ung). Each affix: its picture, what it does,
  separable or not, what a suffix makes (gender), an English relative. Without a Wiktionary analysis, the app
  splits with its affix table against the index and says so ("Split by the app").
- **English relatives** (cognates from the templates; from the root when the word has none: "through the root
  stellen"), the **Wiktionary etymology** text and the PIE root (asterisk explained).
- **Family** of the root (Bestellung → stellen): verbs, nouns, adjectives as buttons; tapping one opens its own
  origin, with Back. From the index's `parts` table plus Wiktionary's derived/related terms; balanced per part
  of speech, prefix verbs and short derivations first, vulgar/derogatory words left out.
- **Tell me the story** (owner + Codex only): ChatGPT writes a short story of the family in the spirit of
  Your Daily German, grounded in the etymology text, breakdown and family list passed in; historical claims
  only from the text, images marked as images; "may be wrong" on the result. Cached per word in
  `${shared_data_dir}/look/story/`, so a saved story is readable by every learner. One real call (stehen):
  gpt-6.2-sol, 15 s, grounded (stand, the sehen spelling), train-station images flagged as memory images.
- **Read more**: Your Daily German (site search `?s=`), DWDS (`/wb/<word>`, Pfeifer), Etymonline (the English
  cognate), Wiktionary (source). Outbound links only; nothing from those sites in the repo.
- Attribution under the panel: Wiktionary CC BY-SA (as LOOK) + "Affix notes: lingua-agent (original, CC BY 4.0)".

How: `build.py` keeps `etymology_text` (cleaned of the "Etymology tree" block) and what the etymology templates
say (`etym` table: origin language and kind, chain, English cognates, PIE root, parts, base word, derived and
related terms) plus a `parts` table (root → formed words). On the XPS: 69,476 etymologies, 100,344 links;
the index grows from 43 MB to 57 MB; build 35 s from a local copy. These tables came with meta `etym` = 1 and do
**not** bump `SCHEMA_VERSION`: the live (old) index keeps working for lookups; the Origin panel then says a
re-download is needed. `dictionary/etymology.py` (lookup side), `dictionary/story.py`, `data/affixes-de.yaml`
(63 affixes, original wording, `review: pending`). API: `GET /api/look/origin`, `GET|POST /api/look/story`.

## 2. Wortfamilien in the Lab
New section after Redemittel on the Path and in Library → Grammar: **12 roots** (stehen, legen, setzen,
stellen, kommen, gehen, nehmen, ziehen, halten, sprechen, fallen, schlagen), **96 words** (prefix verbs, nouns,
a few adjectives), each with English, separable/inseparable, notes (case, false friend), an original example
(Piper on demand), **+ Card** through `stages.add_word_card` (stage `exposed`, tag `src:wortfamilien`);
**49 marked Exam**. Each family: the picture behind the root, a short intro, the English relative, a button
into the root's Origin panel. **36 drills** (3 per root): pick the right prefix verb in a sentence; server-checked,
then the translation, the sentence audio and why. Score saved (`CourseProgress.families`), "best %" in the list.
Pending families are owner-only with "Approve for everyone", as in PHRASE. All original (CC BY 4.0),
`review: pending`. Data in `course/data/families/de-en-b1.yaml`; shared files touched with one line each
(`models.py`, `api/main.py`, `App.tsx`, `nav.ts`, `Path.tsx`, `Library.tsx`) plus the ReadingHelp popover
button and panel mount.

## Checks
pytest 277 passed after the rebase (9 new in `tests/test_etym.py`, 3 in `tests/test_families.py`), ruff clean,
`tsc -b`, eslint, vite build (scratch outDir). In the app (API :8016 on `.scratch/etym-data` with a full
re-built index, Vite :5186, Tab S7 landscape 1204×585): Path list, family screen, root Origin panel, family
chips, one real story, tap "verstanden" → popover → Origin (ver- + stehen), drill with a wrong answer.
**Not checked:** portrait sheet on the tablet itself, Review showing a Wortfamilien card (API test covers it),
listening to the audio of all 96 examples.

## For lingua-manager (on Arash's go)
- Merge, build, restart as usual.
- **Re-download the dictionary** so the Origin panel has data (until then it shows a "re-download" note;
  lookups keep working): check `free -h`, then
  `LINGUA_DATA_DIR=<live data dir> lingua-agent download dictionaries --lang de` (~100 MB download, ~1 min,
  ~60 MB RAM, index 57 MB). Or copy `.scratch/etym-data/dict/de.sqlite` from this worktree.
- `.claude/launch.json` was edited for the preview and restored; not committed.

## Decisions for Arash
- Review the German in the 12 families (approve per family in the app) and the affix notes
  (`affixes-de.yaml`). "Exam" is an editorial choice (words that recur in B1 tasks), not checked line by line
  against the official Goethe word list.
- Wortfamilien cards start at `exposed` (recognition first), like words met in reading. Say if Lab words
  should start at `passive`.
- Family lists come from Wiktionary and include rare words (Stehpult, Stellwerk); there is no frequency data
  to rank them. A frequency list would help (also noted in LOOK's follow-ups).

## Follow-ups (not done)
- Kluge 1891 (public domain) as a second source: text layer assessed, extraction proposed in the shared notes
  (`ETYM-kluge.md`): usable OCR, regular Fraktur errors in German words, coordinate-based column split +
  lemma matching needed. Not started.
- Story for a family from the Lab (button on the family screen, not just in the panel); pre-rendering the 96
  example clips (like PHRASE's `voices render-phrases`).
