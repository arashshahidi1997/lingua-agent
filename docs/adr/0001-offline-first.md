# ADR 0001 — Offline-first PWA on the Tab S7 (OFF)

- Status: accepted (implemented on branch `claude/nifty-wescoff-13898e`, 2026-12-08)
- Context owner: Arash (infra ADRs 0088/0089, 2026-12-06: B1 study must work offline on the train)
- Scope: `web/` (the PWA) and a few server routes; the sync host stays the XPS, AI stays on the XPS.

## Context

Arash sits the Goethe-Zertifikat B1 within a month and studies on the Samsung Tab S7, often on the train
with no connection. Before this change the installed PWA cached its app shell (workbox precache), kept a
small localStorage queue for lesson/quiz/practice completions, card reviews and minutes, and let the service
worker serve stale API responses (NetworkFirst, 200 entries) when offline. That covered Review only partly
(the last 50 due cards), and nothing else: the Grammar Lab, phrases and Wortfamilien are checked by the
server, exam and Schreiben submissions failed, and tap-for-meaning needs the 57 MB dictionary on the server.

## Decision

### 1. Reads: the app keeps them, per course, on demand

- Every API call goes through one function, `apiFetch` (`web/src/lib/net.ts`). A JSON `GET` that succeeds is
  kept in IndexedDB (`lingua` database, `reads` store) under a normalised key (path + sorted query; the
  dictionary lookup drops `context`). With no network, or when the host doesn't answer within 8 s, the kept
  copy is served (header `X-Lingua-Offline: 1`); a read never kept fails with *"not downloaded for offline"*.
- **Download for offline** (Settings → Offline, `lib/download.ts`) fetches the selected course the way its
  screens do: Today, Path, every lesson and its exercise session, unit quizzes, practice, Library stories,
  Grammar Lab topics, phrase sets, Wortfamilien, exam activities and Schreiben tasks, stage counts, Stats, and
  Review's due cards (the 50-card batch per stage plus a 300-card reserve that Review falls back to). It shows
  progress (n of m, bytes so far) and, when done, the size kept. Nothing is fetched in the background: only on
  the learner's tap, per course. *Update offline copy* refetches; *Remove* / *Remove all offline copies* clear.
- **Speech is optional** because it is big (Piper WAV, ~44 kB/s). After the text download the panel offers
  *Add speech · about N MB*, estimated from the course's spoken lines before anything is fetched; the clips go
  into Cache Storage `lingua-audio` (Hören clips into `lingua-exam-audio`), and the service worker plays them
  from there with range-request support (`vite.config.ts`). Speech not downloaded falls back offline to the
  tablet's own voice (`lib/speech.ts` already did that).
- The service worker no longer caches API JSON (`/api/` is NetworkOnly): one source of truth, in IndexedDB,
  which the app can list, size and clear. `navigator.storage.persist()` is requested on the first download.

### 2. Tap-for-meaning offline: a per-course dictionary subset

The full index (57 MB SQLite) is not shipped. The download collects the target-language words of the texts
it fetched (lessons, stories, Lab sentences, phrases, family words, exam passages and questions) and asks
`POST /api/offline/dictionary` for their entries (the server runs its normal lookup, inflected forms
included). Entries and misses are stored in the `dict` store (`de:<word>`); the reading-help popover looks
there when the network is down (`lib/offline-dict.ts`), after any word looked up online before (kept reads).
A word outside the course's texts (a DW article, say) shows "not downloaded for offline". For the German
course this is a few thousand words, a few MB. Rejected: shipping the whole index (57 MB per language, and
a SQLite reader in the browser); cached lookups only (would miss every new word in a story read offline).

### 3. Answers offline: checked on the tablet from an answer pack

The server checks Lab, phrase and Wortfamilien answers, and marks exam answers, so answers never sit in the
page before the learner commits. Offline, the app checks against an **answer pack**
(`GET /api/offline/keys/{course}`: only what this learner can open) kept in IndexedDB, not in the page,
with a TypeScript port of the server checkers (`lib/offline-check.ts`: German leniencies with their notes,
Persian script normalisation (script only since GRF: transliteration is a hint, never an answer), exact choices). `tools/offline_check_parity.py` runs both
implementations on ~1,400 cases from the German and Persian courses and fails on any difference; run it
whenever a checker changes. An exam submitted offline is marked on the tablet from the pack and the result
says so; the server marks the same submission (same id) the same way when it syncs.

### 4. Writes: an outbox in IndexedDB, idempotent replays

`lib/offline.ts` keeps an **outbox** (`outbox` store, ordered by sequence; the old localStorage queue is
moved in on first start). What it holds: card reviews (and so stage changes), lesson / quiz / practice /
Grammar Lab / phrase set / Wortfamilie completions, exam and Schreiben submissions, Use-it self-checks,
new cards (reading help, phrases, families), placement skip and activity minutes. Each carries its
idempotency key: an `event_id` (reviews, completions, minutes, self-checks) or the submission's own UUID
(exam, Schreiben); new cards are idempotent by content (same id, sentence added once).

- **Replay**: in order, at app start, on `online`, when the app returns to the foreground, every 45 s while
  something waits, and from *Sync now*. It stops at a network error or a 5xx (try later); a 4xx means the
  server will never accept it (e.g. *409 This activity changed*), so it is set aside and listed under
  Settings → Offline ("The server didn't accept …") instead of blocking the rest.
- **Visible state**: the header shows *Offline* and *n changes waiting to sync*; Settings → Offline lists
  them by kind with the oldest time, the last sync, and refused changes.
- **Time**: a replay carries when it happened (`reviewed_at` for reviews, `at` for the rest). The server
  schedules a review from that time and puts minutes on that day (`store.event_day`), so the streak and the
  daily goal are right after a day offline. Client times are clamped to the last 30 days (`clamp_time`).

### 5. Conflict rules

There is one learner per data dir and, in practice, one device writing offline at a time; the rules keep a
second device (or a phone used online meanwhile) from undoing work:

1. **Duplicates**: a replay with an id the server has seen is ignored (reviews: `rev_<hash>` event ids;
   completions: the last 500 event ids per course; minutes: `activity_events.json`; exam/Schreiben: the
   attempt id; Use-it self-checks: a review event id).
2. **Reviews**: applied in the order they reach the server, each scheduled from its own time. A review older
   than the card's last scheduling (the card was reviewed elsewhere since) is kept as history and minutes but
   does not move the schedule or the stage (`api/routes.py`).
3. **Completions**: best score wins (`store.record`), attempts add up; order doesn't matter.
4. **Exam and Schreiben**: every submission is its own attempt; nothing is overwritten. A submission for an
   activity whose version changed while offline is refused (409) and listed as refused; a refused Schreiben
   keeps its text in that list ("Your text") so it can be copied into the new version.
5. **Drafts**: a Schreiben draft lives in localStorage until submitted; a text submitted offline waits in the
   outbox and its screen shows it ("Submitted with no connection …") until it syncs.
6. **Reads**: server wins. A kept read is replaced by the next successful fetch; the app refetches after a
   sync (`onSynced` → `bumpData`).

### 6. AI stays online-only

Talk, Explain, Tell me the story, the DW drill, the Use-it model check and Schreiben model feedback run on
the XPS. Offline they say so (`components/NeedsConnection.tsx`): Talk opens a "needs a connection" screen,
Explain and the story button are hidden or replaced by a note, the drill button is disabled, Use-it falls
back to the self-check (which queues), Schreiben feedback says to ask when back online. Connection state is
`useOnline()` (browser online flag and how the last call went; a ping to `/api/health` while offline).

### 7. The sync host

A setting under Settings → Offline → Sync server, stored in localStorage `lingua.syncHost`. Empty (the
default) means the origin the app was opened from: `https://arash-xps-13-9310.tail58953c.ts.net/` through
Tailscale Serve. The XPS stays the host; AI keeps running there. Another origin works for the JSON API, the
sync and speech (`apiUrl`, `ttsUrl`), because the server's CORS middleware already allows any origin with
credentials and identity comes from the Tailscale header added by Serve on the other host. Not covered with
another origin: server-relative URLs the server returns (recordings, imported audio files, Talk audio); they
would need to be made absolute. If another origin is ever used for real, the server should restrict
`allow_origins` to the known app origins instead of `*`.

## Consequences

- Offline on the train: Today, Path, lessons, quizzes, practice, Review with stages, the Lab, phrases,
  Wortfamilien, Library stories, exam practice (Lesen, Hören with downloaded clips, Schreiben) and
  tap-for-meaning for the course's words, after one *Download for offline* while connected.
- Not offline: cloze practice on stories (the server builds and checks it), DW news, Stats' vocabulary check,
  the owner's review screens, anything AI. Lesson exercise sessions are the ones downloaded (a lesson redone
  offline repeats its last session).
- Server changes (in this branch): `GET /api/offline/keys/{course}`, `POST /api/offline/dictionary`,
  `reviewed_at` on card reviews, `at` on completions and activity, `event_id`/`at` on Use-it self-checks,
  `store.log_activity` for past days. No new service, no storage outside the data dir; nothing changes for
  inf-xps apart from the normal deploy.
- Code: `web/src/lib/{net,idb,offline,offline-check,offline-dict,download}.ts`,
  `web/src/components/{OfflineSettings,NeedsConnection}.tsx`, `src/lingua_agent/api/offline_routes.py`;
  tests in `tests/test_offline.py` and `tools/offline_check_parity.py`.
