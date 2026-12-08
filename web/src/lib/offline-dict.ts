// Tap-for-meaning offline (OFF): the dictionary entries downloaded with a course (lib/download.ts), keyed
// `${lang}:${word in lower case}`. A stored null means "looked up, no entry".

import { idb } from './idb'
import type { LookupResult } from './look-api'

export const dictKey = (lang: string, word: string) => `${lang}:${word.toLowerCase()}`

/** The downloaded entry for a word (any case): the result, null (no entry), or undefined (not downloaded). */
export async function offlineLookup(lang: string, word: string): Promise<LookupResult | null | undefined> {
  const w = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
  return idb.get<LookupResult | null>('dict', dictKey(lang, w)).catch(() => undefined)
}
