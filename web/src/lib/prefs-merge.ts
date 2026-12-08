// Merge rules for settings synced across devices (PREFS, docs/adr/0002-synced-settings.md).
//
// The mirror of src/lingua_agent/prefs.py: `tools/prefs_parity.py` runs both on the same cases and fails on
// any difference, so change them together. No imports: the parity tool runs this file with Node as it is.
//
// Last write wins per key. The value already held (the server's) is replaced only by a *different* value
// with a strictly later time; a tie keeps it, and the same value keeps its time. A value set on this device
// before settings were synced has no time: it counts as LEGACY_AT, older than any real change, and is sent
// only when the server has nothing for that key, so the server's values are never dropped.

export interface Pref { value: unknown; at: number }
export type Prefs = Record<string, Pref>

export const LEGACY_AT = 1

/** The synced keys. Everything else in localStorage belongs to the device. Keep in step with SYNCED in prefs.py. */
export const SYNCED_KEYS = [
  'pair', 'recentPairs',
  'script', 'showGloss', 'voice', 'rate', 'dailyGoal', 'showStreak', 'fastTrack',
  'lookWords', 'lookExplain', 'lookAutoAdd', 'talkChatgpt', 'tutorNotes', 'grammarTiles', 'grammarTr',
] as const
export type SyncedKey = (typeof SYNCED_KEYS)[number]

const oneOf = (...options: unknown[]) => (v: unknown) => typeof v !== 'boolean' && options.includes(v)
const bool = (v: unknown) => typeof v === 'boolean'
const isPair = (v: unknown): boolean => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const o = v as Record<string, unknown>
  const keys = Object.keys(o).sort()
  return keys.join() === 'source,support,target'
    && keys.every((k) => typeof o[k] === 'string' && (o[k] as string).length > 0 && (o[k] as string).length <= 16)
}

export const VALID: Record<SyncedKey, (v: unknown) => boolean> = {
  pair: isPair,
  recentPairs: (v) => Array.isArray(v) && v.length <= 8 && v.every(isPair),
  script: oneOf('both', 'script', 'tr'),
  showGloss: bool,
  voice: oneOf('auto', 'browser', 'off'),
  rate: oneOf(0.75, 1),
  dailyGoal: oneOf(5, 10, 15, 20),
  showStreak: bool,
  fastTrack: bool,
  lookWords: bool,
  lookExplain: bool,
  lookAutoAdd: bool,
  talkChatgpt: bool,
  tutorNotes: bool,
  grammarTiles: bool,
  grammarTr: bool,
}

/** One spelling per JSON value (keys sorted), so both sides agree on "the same value". */
export function canon(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

/** Last write wins: the challenger replaces the incumbent only with a different value and a later time. */
export function resolve(incumbent: Pref | null, challenger: Pref | null): Pref | null {
  if (!incumbent) return challenger
  if (!challenger) return incumbent
  if (canon(challenger.value) === canon(incumbent.value)) return incumbent
  return challenger.at > incumbent.at ? challenger : incumbent
}

/**
 * What this device does with the server's settings when it starts or comes back to the foreground.
 * `stamps` holds a time for each key changed on this device since settings were synced. Returns the
 * device's new values and stamps, and the changes to send (keys where the device is newer, or a value set
 * before sync that the server doesn't have yet).
 */
export function mergeOnLoad(
  values: Record<string, unknown>, stamps: Record<string, number>, server: Prefs, defaults: Record<string, unknown>,
): { values: Record<string, unknown>; stamps: Record<string, number>; push: Prefs } {
  const outValues = { ...values }
  const outStamps = { ...stamps }
  const push: Prefs = {}
  for (const key of SYNCED_KEYS) {
    let srv: Pref | null = server[key] ?? null
    if (srv && !VALID[key](srv.value)) srv = null  // a value this build can't use: keep the device's
    let at: number | undefined = outStamps[key]
    if (at === undefined && key in outValues && canon(outValues[key]) !== canon(defaults[key])) at = LEGACY_AT
    const mine: Pref | null = at !== undefined && key in outValues ? { value: outValues[key], at } : null
    const won = resolve(srv, mine)
    if (!won) continue
    outValues[key] = won.value
    outStamps[key] = won.at
    if (mine && won === mine) push[key] = mine
  }
  return { values: outValues, stamps: outStamps, push }
}
