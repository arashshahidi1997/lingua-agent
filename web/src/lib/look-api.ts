// Reading help: dictionary lookup, phrase explainer and reading-help cards.
// Mirrors src/lingua_agent/api/look_routes.py and src/lingua_agent/dictionary/{lookup,explain}.py.

import { apiFetch, OfflineError } from './net'
import { offlineLookup } from './offline-dict'
import { orLocal, orQueue } from './offline'
export interface LookStatus {
  dictionary: boolean
  entries: number
  attribution: string
  explain: boolean     // ChatGPT through Codex: the owner only, where Codex is signed in
}

export interface Sense {
  gloss: string
  labels: string[]
  example: string | null
  example_en: string | null
}

export interface DictEntry {
  word: string
  pos: string
  pos_label: string
  gender: string | null
  article: string | null
  genitive: string | null
  plural: string | null
  ipa: string | null
  extra: { pres3?: string; past?: string; pp?: string; aux?: string; comp?: string; sup?: string }
  senses: Sense[]
  form: string | null
  form_note: string | null
  separable: boolean
}

export interface LookupResult {
  query: string
  entries: DictEntry[]
  attribution: string
}

export interface Explanation {
  phrase: string
  base_form: string
  meaning: string
  literal: string
  parts: { text: string; gloss: string }[]
  grammar: string[]
  register_note: string
  example: string
  example_translation: string
  provider: string
  model: string | null
  latency_seconds: number
  cached: boolean
}

export interface CardResult { id: string; created: boolean }

// ---- Origin panel (ETYM): src/lingua_agent/dictionary/{etymology,story}.py ----

export type OriginGroup = 'germanic' | 'latin' | 'french' | 'greek' | 'english' | 'formed' | 'other'

export interface WordPart {
  text: string                       // "ver-", "stehen", "-ung"
  kind: 'prefix' | 'suffix' | 'interfix' | 'root'
  meaning: string
  does: string
  makes: string
  separable: boolean | 'both' | null
  english: string
  origin: string
}

export interface FamilyWord { word: string; pos: string; pos_label: string; article: string | null; gloss: string }
export interface OriginSource { group: OriginGroup; label: string; further: string | null }
export interface OriginLink { label: string; url: string; note: string }

export interface Origin {
  word: string
  pos: string
  available: boolean                 // false: the installed index predates ETYM (re-download needed)
  gloss: string
  found: boolean
  text: string                       // Wiktionary's etymology
  source: OriginSource | null
  chain: string[]
  english: string[]
  english_of: string | null
  pie_root: string | null
  parts: WordPart[]
  parts_guessed: boolean
  base: string | null
  root: string | null
  root_source: OriginSource | null
  family: FamilyWord[]
  links: OriginLink[]
  attribution: string
  affix_note: string
  story: boolean                     // "Tell me the story" can run here (owner + Codex)
  story_cached: boolean
}

export interface WordStory {
  word: string
  title: string
  story: string
  words: { word: string; note: string }[]
  hook: string
  sources_note: string
  provider: string
  model: string | null
  latency_seconds: number
  cached: boolean
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(`/api/look${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* not JSON */ }
    throw new Error(detail)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}

export const lookApi = {
  status: (lang: string) => call<LookStatus>(`/status?${new URLSearchParams({ lang })}`),
  // Offline: a word looked up before (kept read), else the course's downloaded dictionary entries.
  word: (lang: string, word: string, context: string) => orLocal(
    () => call<LookupResult>(`/word?${new URLSearchParams({ lang, word, context: context.slice(0, 600) })}`),
    async () => {
      const r = await offlineLookup(lang, word)
      if (r === undefined) throw new OfflineError('This word')
      return r ?? { query: word, entries: [], attribution: '' }
    }),
  explain: (body: { lang: string; support: string; phrase: string; context: string }) =>
    call<Explanation>('/explain', { method: 'POST', body: JSON.stringify(body) }),
  // Adding the same word again only adds its sentence, so a replay is harmless: queued when offline.
  addCard: (body: { kind: 'word' | 'phrase'; lang: string; support: string; text: string; meaning: string; sentence: string }) =>
    orQueue<CardResult>({ type: 'http', method: 'POST', path: '/look/cards', body, kind: 'card', label: `Card: ${body.text}` },
      () => ({ id: '', created: true })),
  origin: (lang: string, word: string, pos: string, support: string) =>
    call<Origin>(`/origin?${new URLSearchParams({ lang, word, pos, support })}`),
  savedStory: (lang: string, word: string, pos: string, support: string) =>
    call<WordStory>(`/story?${new URLSearchParams({ lang, word, pos, support })}`),
  story: (body: { lang: string; support: string; word: string; pos: string; gloss: string }) =>
    call<WordStory>('/story', { method: 'POST', body: JSON.stringify(body) }),
  removeCard: (id: string) => call<void>(`/cards/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

/** The German side of a word card: "das Haus, die Häuser" for nouns, the lemma otherwise. */
export function cardText(e: DictEntry): string {
  if (e.pos !== 'noun' || !e.article) return e.word
  return e.plural && e.plural !== e.word ? `${e.article} ${e.word}, die ${e.plural}` : `${e.article} ${e.word}`
}

export function cardMeaning(e: DictEntry): string {
  return e.senses.slice(0, 2).map((s) => s.gloss).join('; ').slice(0, 300)
}
