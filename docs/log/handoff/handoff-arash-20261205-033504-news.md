---
title: "lingua: DW slow news (NEWS): newest episode, your pasted text as a reader, a ChatGPT drill"
date: 2026-12-05
timestamp: 20261205-033504
tags: [handoff]
series: de-b1
branch: "claude/news-46b9c9"
status: open
git_commit: "0880640"
refs: [src/lingua_agent/news/dw.py, src/lingua_agent/news/drill.py, src/lingua_agent/api/news_routes.py, web/src/views/NewsReader.tsx, web/src/components/DwNews.tsx, web/src/lib/news-api.ts, web/src/views/ExamPath.tsx, tests/test_news.py, tests/fixtures/dw/feed.xml]
---

# DW slow news (NEWS)

Arash asked on 2026-12-05 for a link to DW's "Langsam gesprochene Nachrichten" in the German course and a
"Latest DW news" button that turns the newest episode into a reader and a drill.
Branch `claude/news-46b9c9` (worktree), on main `0880640`. Not pushed, not deployed, no live restart.

## Changed from the request: no page scraping (DW's terms)
DW's robots.txt (read 2026-12-05) says DW content is for personal, non-commercial use, and that "any
device, tool, or process designed to data mine or scrape the content using automated means is prohibited
without prior written permission". Fetching the episode page and extracting the transcript would be such a
tool, so lingua does **not** do it. Instead:
- **Episode + audio** come from DW's public **podcast RSS feed** (`rss.dw.com/xml/DKpodcast_lgn_de`), the
  feed DW publishes for podcast apps; lingua reads it the way a podcast app does (newest item: title, date,
  page link, MP3 link, duration). rss.dw.com's robots.txt is checked before every fetch (cached a day); the
  feed result is cached 30 min in `${data_dir}/news/dw/latest.json`.
- **Text**: Arash opens the episode on DW (link in the reader), copies the text and pastes it in. Saved only
  in `${data_dir}/news/dw/<episode>/text.json`. Nothing from DW is in the repo (the test fixture is a
  made-up feed in DW's RSS shape; the test text is invented).
- **Audio** plays from DW's own MP3 URL in an `<audio>` element; never downloaded or re-hosted.

## What Arash gets
- **German course (Path) → "Nachrichten"** card under Grammatik: "Open on DW" link for everyone; the owner
  also gets **Latest DW news**.
- **Reader** (overlay): DW date and duration, the audio player, "Text and audio on DW", a paste box (first
  time), then the text as paragraphs with **tap-for-meaning** (LOOK's ReadingHelp, `lang="de"`), "Replace
  text", refresh button for a newer episode.
- **Build the drill** (owner + `LINGUA_FEEDBACK_PROVIDER=codex` + Codex sign-in): one ChatGPT call →
  8–12 new words (lemma with article, English, the sentence) **added to Review** as recognition cards, 3–5
  multiple-choice comprehension questions (evidence sentence shown after answering), 3–5 cloze sentences with
  an English hint and Check. Cached per episode. Without Codex: a one-line note, no fallback model. Guests:
  link only (all `/api/news/dw/*` except `status` are `require_owner`).
- **Failing gracefully**: offline → last episode seen, marked stale, or a message plus the DW link; feed
  changed shape → same; robots.txt disallows → message, no fetch; incomplete model output → broken items
  dropped, too few → "try again".

## STAGE seam
STAGE was not on main (`claude/stage-25c8c1` had no commits). Cards go in through
`news/drill.py::add_cards_at_stage(settings, words, stage="exposed", …)`: today a plain recognition card
(`card_news_<hash>`, tags `news`, `news:dw`, `stage:exposed`; a repeat word gets the new sentence as an
example, max 3). **At merge, point this one function at STAGE's add-at-stage API.**

## Checks
- `pytest` (all, incl. 10 new in `tests/test_news.py`), `ruff check src tests`, `tsc -b`, `eslint .`,
  `vite build` (temp outDir): clean. Main had not moved, so no rebase was needed.
- Scratch API :8014 + Vite :5194, scratch data dir in the session scratchpad, LOOK's de.sqlite copied in:
  real DW feed read (episode 04.12.2026, MP3 link, robots allowed); invented text pasted; **one real drill
  call** (gpt-6.2-sol, 24.4 s): 10 sensible words (die Gewerkschaft, sich auf etwas einstellen …),
  4 questions, 4 gaps (während, denn, mehreren, auf); answering, Check right/wrong, tap on "Gewerkschaft"
  → popover. No app console errors (only dev-only font 403s from a symlinked node_modules).
- **Not checked**: on the Tab S7 (touch, audio from akamaihd in the PWA), the live systemd unit, a drill
  from a real DW text.

## Decisions for Arash
1. **Is paste-the-text OK?** Fully one-tap needs fetching DW's page, which DW's robots.txt says needs DW's
   written permission. If you get it (or decide differently), the fetch slots in where `save_reading()` is
   called.
2. **Sending a DW text to ChatGPT** for the drill is your personal study use, but DW's robots.txt blocks
   OpenAI's crawlers (GPTBot, ChatGPT-User), so DW clearly dislikes its texts going to OpenAI. The drill only
   runs when you press "Build the drill"; say if you'd rather not have it at all.
3. Words go in as recognition cards (German front). Start at stage "exposed" once STAGE lands.

## For lingua-manager
- New files only plus one line each in `api/main.py`, `App.tsx`, `state/nav.ts` (`{ kind: 'news' }`),
  `views/ExamPath.tsx` (`<DwNews />` after the grammar section). Point `add_cards_at_stage` at STAGE.
- The live server needs outbound HTTPS to rss.dw.com (feed) and the tablet to radiodownloaddw-a.akamaihd.net
  (audio). The workbox runtime caching isn't involved (cross-origin, `preload="none"`).
