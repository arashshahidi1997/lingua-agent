# ADR 0002 — Settings synced across devices (PREFS)

- Status: accepted (implemented on branch `claude/prefs-68f8ed`, 2026-12-09)
- Context owner: Arash (2026-12-09: "store my settings on the server so every device I sign in on shares them")
- Builds on: [ADR 0001](0001-offline-first.md) (the outbox and its idempotent replays)

## Context

Learning data (progress, cards, answers, mocks) is kept on the XPS per Tailscale login
(`api/identity.py`): the owner's in the data dir, each guest's in `guests/<login>/`. Settings were not: they
lived in each browser's localStorage (`lingua.settings`, `lingua.pair`, `lingua.recentPairs`), so Arash set
the course, Talk with ChatGPT, tap-for-meaning, Explain, auto-add, word tiles and transliteration hints again on
the tablet, the phone and the laptop.

## Decision

### 1. What syncs and what stays on the device

**Synced** (how the learner studies; the same on every device):

| key | setting |
|---|---|
| `pair`, `recentPairs` | the course (I speak / I'm learning / explanations in) and the recent pairs; this also decides the course's look (colours, border) |
| `script`, `showGloss` | script display, translations shown by default |
| `lookWords`, `lookExplain`, `lookAutoAdd` | reading help: tap for meaning, Explain, add to Review by itself |
| `talkChatgpt`, `tutorNotes` | Talk with ChatGPT, correction notes |
| `grammarTiles`, `grammarTr` | Grammar Lab word tiles, transliteration hints |
| `voice`, `rate` | voice choice (automatic / this device's voice / off) and speed |
| `dailyGoal`, `showStreak`, `fastTrack` | goals, streak, Path fast track |

**Device-only** (about this device, its screen or its storage):

- Offline downloads, their sizes, the answer pack, dictionary subset and speech clips (IndexedDB, Cache
  Storage): what fits and is worth keeping differs per device.
- The outbox and its refused list: this device's unsent changes.
- The sync server (`lingua.syncHost`): how this device reaches the XPS.
- The open tab and Library section (`lingua.tab`, `lingua.librarySection`): where this screen was left.
- Review's offline card cache, Schreiben drafts, listening state mid-activity: this device's work in progress
  (a draft is sent when submitted).
- `lingua.deBorder`: a design comparison switch for the German border, not a learner setting.

"This device's voice" is synced as a choice; which voice the device has is its own, and *Automatic* falls back
per device. There is no separate theme setting today: light/dark follows the device (`prefers-color-scheme`,
rightly device-only) and the course look follows the synced pair. A new learner setting goes in the synced
list unless it is about the device.

### 2. Storage and API

- `${data_dir}/prefs.json`, per learner through `settings_for` (owner: the data dir; guest: their own dir):
  `{"v": 1, "prefs": {key: {"value", "at"}}}`. Only known keys with valid values are kept (`prefs.SYNCED`).
- `GET /api/prefs` returns them; `PUT /api/prefs` `{"changes": {key: {value, at}}, "sent_at"}` merges and
  returns the result. One writer at a time (a lock); 64 KB cap.

### 3. Merge rule: last write wins per key

`resolve(incumbent, challenger)`: a challenger replaces the value held only with a **different value and a
strictly later time**; a tie keeps the incumbent; the same value keeps the incumbent's time. The incumbent is
the server's value both when a device writes (PUT) and when a device loads (the device's value challenges it).
So a value the server holds is never replaced by one that isn't newer, and devices converge on the same
value and time.

- **Times** are the device clock at the change, in ms. A write carries `sent_at` (the device clock when it was
  actually sent, set at replay time by the outbox's `clock` field), and the server shifts the times by
  `now - sent_at`, so a device whose clock is off does not win or lose because of it; no time is later than the
  server's now. A device adopts the server's time when the values are equal, so a clamped time settles.
- **First run on a device** with settings from before sync (no times): a value that differs from the default
  counts as `LEGACY_AT` (1 ms), older than any real change. Where the server has a value, the server's stays;
  where it has none, the device's goes up (still at `LEGACY_AT`). Defaults are never sent. Two old devices with
  different values for the same key: the first to sync wins, the second takes it. No value is silently
  dropped from the server.
- A server value the device's build can't use (e.g. a voice mode added later) is skipped on that device; the
  device keeps its own and doesn't overwrite the server's with it unless it changes it.

### 4. In the app

`state/SettingsProvider.tsx`: localStorage stays the device's copy, read synchronously at start (the app
opens offline as before), with `lingua.prefStamps` holding the time of each change made on the device. A
change is stamped, saved and sent with `sendOrQueue` (PUT, kind `settings`, so offline it waits in the outbox
and shows as "n changes waiting to sync"). The server's copy is loaded and merged (`lib/prefs-merge.ts`
`mergeOnLoad`) at start, when the app returns to the foreground and on `online`; keys where the device is
newer are sent back. A kept (offline) copy of `GET /api/prefs` is never merged. Another device's change
shows on the next start or return to the app (no push channel).

### 5. Parity

The merge exists on both sides: `src/lingua_agent/prefs.py` (the server's PUT, and `merge_on_load` as the
reference of the device rule) and `web/src/lib/prefs-merge.ts`. `PYTHONPATH=src python tools/prefs_parity.py`
runs both on ~3,000 cases (every resolve combination, random device/server states with legacy, invalid and
reordered values) and checks the key lists and value checks agree; `tests/test_prefs.py` runs it when Node is
there. Change both together.

## Consequences

- Arash sets the course and reading help once; the tablet, phone and laptop follow on their next start.
- Guests have their own settings, as they have their own progress.
- Live updates while two devices are open are not pushed; foregrounding or reloading picks them up.
