---
title: "lingua: Persian grammar review fixes (GRF)"
date: 2026-12-08
tags: [handoff]
series: fa-a1
branch: claude/grf-bd2aab
status: open
refs: [src/lingua_agent/course/grammar.py, src/lingua_agent/course/data/grammar/fa-en-a1.yaml, web/src/views/GrammarTopic.tsx, web/src/views/Library.tsx, web/src/views/Settings.tsx, web/src/state/settings.ts, web/src/lib/course-api.ts, tests/test_course.py]
---

# Persian grammar review fixes (GRF)

Arash's four fixes from the 2026-11-18 review of the 8 Persian Grammar Lab topics. Committed on the branch
`claude/grf-bd2aab`. Not pushed, no build into web/dist, no live restart: lingua-manager merges and ships.

## 1. Highlights point at one place: already fixed by GLDE
GLDE (2026-12-04) moved highlights to the server (`marks`, one place per `hl` entry, `هست|م` anchors). Checked
all 41 Persian examples: each mark sits on the intended ending or stem, «من» is never lit. Added here: the other
five g-endings examples are anchored too (`هست|ی`, `هست|یم`, …), so they no longer rely on the ending happening
to occur once.

## 2. Answers in Persian script only
- `grammar._check_fa` checks script only (ZWNJ/diacritics optional as before). Typed transliteration is marked
  wrong, with a calm note: "Answers are marked in Persian script. No Persian keyboard? Turn on Word tiles and tap
  the words." `answer_tr` is still shown as a hint and with the answer.
- `Task.mode` is gone. The ezafe topic's four `mode: tr` tasks became: three choose tasks whose options carry the
  transliteration (چای داغ (chây-e dâgh) / (chây dâgh) / داغ چای (dâgh-e chây), likewise my brother and Ali's car;
  the right one is not always first) plus two typed tasks on the ezafe you *can* see after a vowel
  (خانه‌ی بزرگ, دانشجوی خوب). The cup-of-tea choose task stays. Six tasks now.
- ASCII `accept` entries (khasteam, nemiram) removed; a test forbids them.
- Topic `needs_tr: true` (ezafe only): transliteration stays visible even with the learner's hints off.

## 3. Two learner toggles
- **Word tiles** (`settings.grammarTiles`, default off) and **Transliteration** (`settings.grammarTr`, default on),
  as chips in the lab (Transliteration in Discover and Practice for Persian; Word tiles in Practice, both
  languages) and in Settings → Reading. Kept in `lingua.settings` like every other preference (per browser,
  as the others are).
- Tiles are made on the server (`Task.tiles`, `grammar.make_tiles`): the answer's words with their
  transliteration (aligned word by word with `answer_tr`), plus up to 3 look-alike decoys from the topic's other
  answers, sentences and examples (هستند next to هستیم, کتاب‌ها next to سه کتاب), shuffled with a fixed seed.
  `decoys:` in the YAML puts a chosen wrong tile first (خانه next to خانه‌ی). The built answer is joined with
  spaces and checked like a typed one. Tap a tile to place it, tap it again (or the back key) to take it back.
- Transliteration hints: each word gets its transliteration underneath (when script and transliteration have the
  same number of words, which holds for every Persian example and sentence); highlights still work per word.
  Off: only the English gloss under the example.
- German: tiles work (useful for word-order answers); decoys for one-word German answers are weak (Könnten
  among Termin, Kalender, einen). Add `decoys:` in de-en-b1.yaml where it matters.

## 4. «را» title in the list
Chromium lays out «را» correctly in a left-to-right row (glyph positions measured), but next to the Persian
subtitle the را and the subtitle ran together across the "·", and at list size the ر tail against » reads as
mirrored. Fix: the English title has no guillemets ("The one I mean: را"), its Persian title is
نشانه‌ی مفعول (object marker; was را again), and the title is isolated (`<bdi>`) in the Library row and the topic
header, so a Persian word at its end never joins the subtitle. A test forbids «» in topic titles. The «·» in the
topic header now sits outside the Persian span (it showed on the wrong side).

## Offline checker (OFF landed during this work)
After rebasing onto main (OFF's offline-first PWA), its offline port of the checker still knew `mode` and
transliteration. Brought in step: `api/offline_routes.GrammarKey` has no `mode`, `web/src/lib/offline-check.ts`
checks Persian in script only with the same Latin note (unused `normalizeTr` dropped),
`tools/offline_check_parity.py` updated (1432 cases, 0 mismatches), ADR 0001 wording adjusted.

## Decisions for Arash
- Ezafe practice is choose-with-transliteration plus two typed "written ezafe" tasks. OK, or other forms?
- New Persian subtitle for topic 6: نشانه‌ی مفعول. Keep, or back to را?
- Defaults: tiles off, transliteration on. Approval state untouched (grammar_reviews.json not read or written).

## Checks
pytest all green (incl. test_offline), ruff clean, offline parity 1432/0; tsc, eslint src, vite build into a scratch outDir. In the app (own dev server
:8022 on `.scratch/grf-data`, vite :5182) at 800×1280 and 1280×800: endings examples with and without hints,
tiles (right and wrong answer, back key), transform with three tiles, ezafe choose with transliteration and the
"stays on" note, typed transliteration marked wrong, German Konjunktiv II with tiles, Library list titles.
