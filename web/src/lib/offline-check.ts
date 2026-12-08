// Checking answers with no connection (OFF). Online the server checks every Grammar Lab, phrase,
// Wortfamilien and exam answer; offline the app checks against the answer pack it downloaded with the
// course (GET /api/offline/keys/{course}), with the same rules. Keep these in step with
// src/lingua_agent/course/{grammar,phrases,families,exam}.py — tests/test_offline.py and the ADR say so.
//
// The pack lives in IndexedDB, not in the page: answers still appear only after you commit to one.

import type { ExamAttempt, ExamKey, ExamSubmission } from './course-api'
import { idb } from './idb'
import { OfflineError } from './net'

export interface GrammarKey { kind: string; answer: string; answer_tr: string | null; accept: string[]; mode: string }
export interface PhraseKey { kind: string; answer: string; accept: string[]; choices: string[]; why: string }
export interface DrillKey { answer: string; gloss: string; why: string }
export interface OfflineKeys {
  course_id: string
  lang: string
  grammar: Record<string, GrammarKey[]>
  phrases: Record<string, Record<string, PhraseKey>>
  families: Record<string, Record<string, DrillKey>>
  exam: Record<string, { version: number; keys: Record<string, ExamKey | null> }>
}

const packKey = (courseId: string) => `keys:${courseId}`
const cache = new Map<string, OfflineKeys | null>()

export async function savePack(pack: OfflineKeys) {
  cache.set(pack.course_id, pack)
  await idb.put('meta', pack, packKey(pack.course_id))
}

export async function loadPack(courseId: string): Promise<OfflineKeys> {
  if (!cache.has(courseId)) cache.set(courseId, (await idb.get<OfflineKeys>('meta', packKey(courseId)).catch(() => undefined)) ?? null)
  const pack = cache.get(courseId)
  if (!pack) throw new OfflineError('Checking answers')
  return pack
}

export async function dropPack(courseId: string) {
  cache.delete(courseId)
  await idb.del('meta', packKey(courseId))
}

// ---- normalising (grammar.py, cloze.py, exercises.py) --------------------------------------------

/** cloze.norm_fa: no ZWNJ, diacritics, tatweel or spaces; Arabic ي/ك as Persian. */
export function normFa(text: string): string {
  return text.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ـ/g, '')
    .replace(/[\u064B-\u0670]|\u200C|\u200D|\u200E|\u200F/g, '')
    .replace(/\s+/g, '')
}

/** exercises.normalize_tr: lowercase, â/ā → a, letters only. */
export function normalizeTr(s: string): string {
  return s.toLowerCase().replace(/[âā]/g, 'a').replace(/[^a-z]/g, '')
}

const QUOTES: Record<string, string> = {
  '’': "'", '‘': "'", '‚': "'", '„': '"', '“': '"', '”': '"', '«': '"', '»': '"', ' ': ' ', '–': '-', '—': '-',
}
const UMLAUT: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ẞ: 'SS' }

function normLatin(text: string): string {
  const t = [...text.normalize('NFC')].map((c) => QUOTES[c] ?? c).join('').replace(/\s+/g, ' ').trim()
  return t.replace(/\s+([,.;:!?])/g, '$1')
}

const foldUmlauts = (t: string) => [...t].map((c) => UMLAUT[c] ?? c).join('')

/** Python's str.casefold, close enough for German: lower case and ß → ss. */
const casefold = (t: string) => t.toLowerCase().replace(/ß/g, 'ss')

function loosen(text: string, stop: boolean, caps: boolean, uml: boolean): string {
  let t = text
  if (stop) t = t.replace(/[.!?]+$/, '')
  if (uml) t = foldUmlauts(t)
  return caps ? casefold(t) : t
}

// (stop, capitals, umlauts), fewest leniencies first, in Python's stable sort order.
const LENIENCY: [boolean, boolean, boolean][] = ([
  [false, false, false], [false, false, true], [false, true, false], [false, true, true],
  [true, false, false], [true, false, true], [true, true, false], [true, true, true],
] as [boolean, boolean, boolean][]).map((x, i) => ({ x, i, n: x.filter(Boolean).length }))
  .sort((a, b) => a.n - b.n || a.i - b.i).map((o) => o.x)

function checkLatin(answer: string, accept: string[], given: string, lang: string): [boolean, string | null] {
  const g = normLatin(given)
  for (const [stop, caps, uml] of LENIENCY) {
    if (uml && lang !== 'de') continue
    for (const ans of [answer, ...accept]) {
      const a = normLatin(ans)
      if (loosen(g, stop, caps, uml) !== loosen(a, stop, caps, uml)) continue
      const mind = ([['the capitals', caps], ['the punctuation at the end', stop]] as [string, boolean][])
        .filter(([, on]) => on).map(([w]) => w)
      if (!(stop || caps || uml)) return [true, null]
      if (caps && loosen(g, stop, false, uml) !== loosen(a, stop, false, uml)) {
        return [false, `Only the capitals are off: ${ans}`]
      }
      let note = uml ? 'Accepted: ae, oe, ue and ss stand in for ä, ö, ü and ß. In the exam, write ä, ö, ü, ß. ' : ''
      if (mind.length) note += `Mind ${mind.join(' and ')}. `
      return [true, `${note}The answer: ${ans}`]
    }
  }
  return [false, null]
}

const isAscii = (s: string) => [...s].every((c) => c.charCodeAt(0) < 128)

/** grammar.check_answer */
export function checkGrammar(task: GrammarKey, given: string, lang: string): [boolean, string | null] {
  const g = given.trim()
  if (!g) return [false, null]
  if (task.kind === 'choose') return [g === task.answer, null]
  if (lang === 'fa') {
    const script = [task.answer, ...task.accept.filter((a) => !isAscii(a))]
    const tr = [task.answer_tr, ...task.accept.filter(isAscii)].filter((t): t is string => !!t)
    if (task.mode !== 'tr' && script.some((s) => normFa(g) === normFa(s))) return [true, null]
    return [tr.some((t) => normalizeTr(g) === normalizeTr(t)), null]
  }
  return checkLatin(task.answer, task.accept, g, lang)
}

const squash = (s: string) => s.split(/\s+/).filter(Boolean).join(' ')

/** phrases.check */
export function checkPhrase(ex: PhraseKey, given: string, lang: string): [boolean, string | null] {
  const g = squash(given)
  if (!g) return [false, null]
  if (ex.kind === 'order' || ex.choices.length) return [g === squash(ex.answer), null]
  return checkGrammar({ kind: 'predict', answer: ex.answer, answer_tr: null, accept: ex.accept, mode: 'any' }, g, lang)
}

/** families.check */
export const checkDrill = (d: DrillKey, given: string) => squash(given) === d.answer

/** exam.grade, for showing the result at once; the server marks the same submission when it syncs. */
export function gradeExam(keys: Record<string, ExamKey | null>, sub: ExamSubmission): ExamAttempt {
  return {
    elapsed_seconds: sub.elapsed_seconds,
    pacing_seconds: null,
    plays: sub.plays,
    items: Object.entries(keys).map(([question_id, k]) => {
      const selected = sub.answers[question_id] ?? null
      const key = k ?? { answer: '', evidence: '', explanation: '' }
      return { ...key, question_id, selected, correct: selected === key.answer }
    }),
  }
}
