// Reading help: dictionary lookup, phrase explainer and reading-help cards.
// Mirrors src/lingua_agent/api/look_routes.py and src/lingua_agent/dictionary/{lookup,explain}.py.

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

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/look${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* not JSON */ }
    throw new Error(detail)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}

export const lookApi = {
  status: (lang: string) => call<LookStatus>(`/status?${new URLSearchParams({ lang })}`),
  word: (lang: string, word: string, context: string) =>
    call<LookupResult>(`/word?${new URLSearchParams({ lang, word, context: context.slice(0, 600) })}`),
  explain: (body: { lang: string; support: string; phrase: string; context: string }) =>
    call<Explanation>('/explain', { method: 'POST', body: JSON.stringify(body) }),
  addCard: (body: { kind: 'word' | 'phrase'; lang: string; support: string; text: string; meaning: string; sentence: string }) =>
    call<CardResult>('/cards', { method: 'POST', body: JSON.stringify(body) }),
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
