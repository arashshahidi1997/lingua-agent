// "Download for offline" (OFF, docs/adr/0001-offline-first.md): fetch the selected course the way its
// screens do, so every read is kept in IndexedDB under the key the screen will ask for (lib/net.ts), plus
// the answer pack (offline checking), the dictionary entries for the course's words, and optionally its
// speech into Cache Storage, where the service worker plays it from (vite.config.ts, `lingua-audio`).
//
// On demand only, per course: nothing is fetched in the background.

import { useSyncExternalStore } from 'react'
import { api, type Card } from './api'
import { courseApi, type Course, type ExamActivity, type Story } from './course-api'
import { familiesApi, type Family } from './families-api'
import { idb } from './idb'
import { lookApi, type LookupResult } from './look-api'
import { apiFetch, apiUrl, keepRead } from './net'
import { savePack, dropPack, type OfflineKeys } from './offline-check'
import { dictKey } from './offline-dict'
import { phrasesApi, type PhraseSet } from './phrases-api'
import { stagesApi } from './stages-api'
import { mocksApi, statsApi } from './stats-api'

export const AUDIO_CACHE = 'lingua-audio'
export const EXAM_AUDIO_CACHE = 'lingua-exam-audio'
/** Review offline can go on past the 50 cards a session loads: the download keeps this many due cards. */
export const OFFLINE_DUE = 300
export const offlineDuePath = (target: string) => `/api/cards/due?limit=${OFFLINE_DUE}&target=${encodeURIComponent(target)}`

export interface Downloaded {
  courseId: string
  title: string
  target: string
  support: string
  at: number
  reads: number
  readBytes: number
  failed: number
  dictWords: number
  dictBytes: number
  audio: number            // clips kept
  audioBytes: number
  withAudio: boolean
  audioPlanned: number     // spoken lines + Hören clips the course has
  audioEstimate: number    // their size, estimated before downloading them (estimateAudioBytes)
}

export type Phase = 'idle' | 'reading' | 'answers' | 'dictionary' | 'audio' | 'done' | 'error' | 'cancelled'

export interface Progress {
  courseId: string | null
  phase: Phase
  done: number
  total: number
  bytes: number
  message: string
}

// ---- progress store ----------------------------------------------------------------------

let progress: Progress = { courseId: null, phase: 'idle', done: 0, total: 0, bytes: 0, message: '' }
const listeners = new Set<() => void>()
const set = (p: Partial<Progress>) => { progress = { ...progress, ...p }; listeners.forEach((fn) => fn()) }
let cancelled = false

export function useDownloadProgress(): Progress {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => progress)
}

export const cancelDownload = () => { cancelled = true }
const busy = () => ['reading', 'answers', 'dictionary', 'audio'].includes(progress.phase)

// ---- what is downloaded -------------------------------------------------------------------

const infoKey = (courseId: string) => `download:${courseId}`

export const downloadInfo = (courseId: string) => idb.get<Downloaded>('meta', infoKey(courseId))

// ---- collecting --------------------------------------------------------------------------------

interface Tts { text: string; lang: string; voice?: 'male' | 'female' }

/** Spoken lines of a course, as its screens pass them to speak() (so the cache URL matches). */
class Collector {
  tts = new Map<string, Tts>()
  words = new Set<string>()
  examClips = new Set<string>()
  readonly lang: string
  constructor(lang: string) { this.lang = lang }

  say(text: string | null | undefined, voice?: 'male' | 'female') {
    const t = (text ?? '').trim()
    if (!t) return
    const v = voice === 'female' ? 'female' : undefined
    this.tts.set(`${t}|${v ?? ''}`, { text: t, lang: this.lang, voice: v })
    this.read(t)
  }

  /** Words for the offline dictionary (target-language text only). */
  read(text: string | null | undefined) {
    for (const m of (text ?? '').matchAll(/\p{L}+(?:-\p{L}+)*/gu)) {
      if (m[0].length > 1) this.words.add(m[0])
    }
  }
}

async function step<T>(c: Counter, fn: () => Promise<T>): Promise<T | undefined> {
  if (cancelled) throw new Error('cancelled')
  try {
    const r = await fn()
    c.reads++
    c.bytes += JSON.stringify(r ?? null).length
    set({ done: c.reads + c.failed, bytes: c.bytes })
    return r
  } catch {
    c.failed++       // a locked lesson, an owner-only screen: not needed offline
    set({ done: c.reads + c.failed })
    return undefined
  }
}

interface Counter { reads: number; failed: number; bytes: number }

async function crawl(course: Course, col: Collector, c: Counter) {
  const { id, target, support } = course
  const units = course.units
  const lessons = units.flatMap((u) => u.lessons.map((l) => ({ u, l })))
  set({ total: 17 + lessons.length * 2 + units.length })

  // Shell: what every screen asks for.
  await step(c, () => api.health())
  await step(c, () => api.languages())
  await step(c, () => courseApi.me())
  await step(c, () => courseApi.speech())
  await step(c, () => courseApi.courses(target, support))
  await step(c, () => courseApi.courses())
  await step(c, () => courseApi.today(target, support))
  await step(c, () => lookApi.status(target))
  await step(c, () => stagesApi.counts(target))
  await step(c, () => statsApi.get(target, support))
  await step(c, () => mocksApi.get(target))
  await step(c, () => courseApi.practice(id))
  await step(c, () => phrasesApi.links(id))

  // Review: the session batch per stage, and a bigger reserve for a long offline stretch.
  const due: Card[] = []
  for (const stage of [undefined, 'exposed', 'passive', 'semi-active', 'active'] as const) {
    const cards = await step(c, () => api.cardsDue(target, 50, stage))
    if (cards) due.push(...cards)
  }
  const reserve = await step(c, async () => {
    const res = await apiFetch(offlineDuePath(target))
    if (!res.ok) throw new Error(String(res.status))
    const cards = (await res.json()) as Card[]
    await keepRead(offlineDuePath(target), cards)
    return cards
  })
  for (const card of [...due, ...(reserve ?? [])]) col.say(card.target || card.text || '')

  // Path: lessons, sessions, quizzes.
  for (const { l } of lessons) {
    const detail = await step(c, () => courseApi.lesson(id, l.id))
    detail?.items.forEach((it) => col.say(it.text))
    await step(c, () => courseApi.lessonSession(id, l.id, 'learn'))
  }
  for (const u of units) await step(c, () => courseApi.unitQuiz(id, u.id))

  // Library.
  const stories = (await step(c, () => courseApi.stories(target, support))) ?? []
  set({ total: progress.total + stories.length })
  for (const s of stories) {
    const st: Story | undefined = await step(c, () => courseApi.story(s.id))
    st?.lines.forEach((ln) => col.say(ln.text, st.speakers[ln.speaker]?.voice))
  }

  // Grammar Lab, phrases, Wortfamilien.
  const topics = (await step(c, () => courseApi.grammarTopics(id))) ?? []
  const sets = (await step(c, () => phrasesApi.sets(id))) ?? []
  const fams = (await step(c, () => familiesApi.list(id))) ?? []
  set({ total: progress.total + topics.length + sets.length + fams.length })
  for (const t of topics) {
    const topic = await step(c, () => courseApi.grammarTopic(id, t.id))
    topic?.examples.forEach((ex) => col.say(ex.text.split('←').pop()!.trim()))
    topic?.tasks.forEach((task) => { col.read(task.given); col.read(task.answer); col.read(task.from?.text) })
  }
  for (const s of sets) {
    const ps: PhraseSet | undefined = await step(c, () => phrasesApi.set(id, s.id))
    ps?.phrases.forEach((p) => { col.say(p.say); col.say(p.example.text); col.read(p.text) })
    ps?.exercises.forEach((e) => { e.lines?.forEach((ln) => col.read(ln.text)); e.choices.forEach((ch) => col.read(ch)) })
  }
  for (const f of fams) {
    const fam: Family | undefined = await step(c, () => familiesApi.get(id, f.id))
    if (!fam) continue
    col.say(fam.root)
    fam.words.forEach((w) => { col.say(w.text.replace('der/die ', 'der ')); col.say(w.example.text) })
    fam.drills.forEach((d) => col.read(d.sentence))
  }

  // Exam practice: activities (passages, Hören clips) and Schreiben tasks.
  const activities = course.exam?.activities ?? []
  set({ total: progress.total + activities.length })
  for (const a of activities) {
    if (a.kind === 'writing') {
      await step(c, () => courseApi.writingTask(id, a.id))
      continue
    }
    const act: ExamActivity | undefined = await step(c, () => courseApi.examActivity(id, a.id))
    act?.sections.forEach((sec) => {
      sec.passages.forEach((p) => col.read(p.text))
      sec.questions.forEach((q) => { col.read(q.prompt); q.choices.forEach((ch) => col.read(ch.label)) })
      sec.clips?.forEach((clip) => { if (clip.audio_url) col.examClips.add(clip.audio_url) })
    })
  }
}

// ---- speech -------------------------------------------------------------------------------------

/** Piper WAV is about 44 KB a second, and speech runs at roughly 14 characters a second. */
export const estimateAudioBytes = (lines: Tts[]) => lines.reduce((n, t) => n + 3200 * t.text.length + 30_000, 0)

async function fetchAudio(urls: { url: string; cache: string }[], onBytes: (n: number) => void): Promise<{ kept: number; bytes: number }> {
  let kept = 0
  let bytes = 0
  let i = 0
  const worker = async () => {
    while (i < urls.length) {
      if (cancelled) return
      const { url, cache: name } = urls[i++]
      try {
        const cache = await caches.open(name)
        const hit = await cache.match(url)
        if (hit) {
          const n = Number(hit.headers.get('content-length')) || (await hit.clone().blob()).size
          kept++; bytes += n; onBytes(n)
          continue
        }
        const res = await fetch(url)
        if (!res.ok) continue
        const blob = await res.clone().blob()
        await cache.put(url, res)
        kept++; bytes += blob.size; onBytes(blob.size)
      } catch { /* skipped: it plays with the device voice offline */ }
      set({ done: progress.done + 1 })
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return { kept, bytes }
}

// ---- the download ---------------------------------------------------------------------------------

/**
 * Download a course. Re-running it updates the copy (reads are refetched; cached speech is reused).
 * `withAudio`: also its speech (big: Piper WAV), see `estimateAudioBytes`.
 */
export async function downloadCourse(courseId: string, withAudio: boolean): Promise<Downloaded | null> {
  if (busy()) return null
  cancelled = false
  set({ courseId, phase: 'reading', done: 0, total: 1, bytes: 0, message: 'Reading the course…' })
  try {
    await navigator.storage?.persist?.().catch(() => false)
    const course = await courseApi.course(courseId)
    const col = new Collector(course.target)
    const c: Counter = { reads: 1, failed: 0, bytes: JSON.stringify(course).length }
    await crawl(course, col, c)

    set({ phase: 'answers', message: 'Answers for checking offline…' })
    const keysPath = `/api/offline/keys/${encodeURIComponent(courseId)}`
    const res = await apiFetch(keysPath, { cache: 'no-store' })
    if (res.ok && !res.headers.get('X-Lingua-Offline')) await savePack((await res.json()) as OfflineKeys)

    set({ phase: 'dictionary', done: 0, total: col.words.size, message: 'Dictionary for the course’s words…' })
    const dict = await downloadDictionary(course.target, [...col.words])

    let audio = { kept: 0, bytes: 0 }
    const speech = await courseApi.speech().catch(() => null)
    const lines = speech?.server_tts[course.target] ? [...col.tts.values()] : []
    const audioPlanned = lines.length + col.examClips.size
    const audioEstimate = estimateAudioBytes(lines) + col.examClips.size * 2_000_000
    if (withAudio && !cancelled) {
      const info = speech
      const urls = [
        ...(info?.server_tts[course.target] ? [...col.tts.values()].map((t) => ({ url: courseApi.ttsUrl(t.text, t.lang, t.voice), cache: AUDIO_CACHE })) : []),
        ...[...col.examClips].map((u) => ({ url: apiUrl(u), cache: EXAM_AUDIO_CACHE })),
      ]
      set({ phase: 'audio', done: 0, total: urls.length, message: 'Speech…' })
      let soFar = c.bytes + dict.bytes
      audio = await fetchAudio(urls, (n) => { soFar += n; set({ bytes: soFar }) })
    }
    if (cancelled) { set({ phase: 'cancelled', message: 'Stopped. What was downloaded is kept.' }); return null }

    const info: Downloaded = {
      courseId, title: course.title, target: course.target, support: course.support, at: Date.now(),
      reads: c.reads, readBytes: c.bytes, failed: c.failed, dictWords: dict.words, dictBytes: dict.bytes,
      audio: audio.kept, audioBytes: audio.bytes, withAudio, audioPlanned, audioEstimate,
    }
    await idb.put('meta', info, infoKey(courseId))
    set({ phase: 'done', message: 'Ready for offline use.' })
    return info
  } catch (e) {
    if (cancelled) { set({ phase: 'cancelled', message: 'Stopped. What was downloaded is kept.' }); return null }
    set({ phase: 'error', message: e instanceof Error ? e.message : String(e) })
    return null
  }
}

// ---- dictionary --------------------------------------------------------------------------------------

async function downloadDictionary(lang: string, words: string[]): Promise<{ words: number; bytes: number }> {
  const status = await lookApi.status(lang).catch(() => null)
  if (!status?.dictionary) return { words: 0, bytes: 0 }
  const have = new Set((await idb.keys('dict')).map(String))
  const todo = [...new Set(words)].filter((w) => !have.has(dictKey(lang, w)))
  let bytes = 0
  for (let i = 0; i < todo.length; i += 2000) {
    if (cancelled) break
    const chunk = todo.slice(i, i + 2000)
    const res = await apiFetch('/api/offline/dictionary', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang, words: chunk }),
    })
    if (!res.ok) break
    const text = await res.text()
    bytes += text.length
    const pack = JSON.parse(text) as { entries: Record<string, LookupResult> }
    // Misses are stored too (null), so a word with no entry isn't asked for again on the next update.
    await idb.putMany('dict', chunk.map((w) => [dictKey(lang, w), pack.entries[w] ?? null]))
    set({ done: Math.min(i + chunk.length, todo.length) })
  }
  // Words with an entry for this language (misses are stored as null).
  const all = await idb.keys('dict')
  let n = 0
  for (const k of all) {
    if (String(k).startsWith(`${lang}:`) && (await idb.get('dict', k)) !== null) n++
  }
  return { words: n, bytes }
}

// ---- removing ---------------------------------------------------------------------------------------

/** Remove a course's offline copy: its answer pack and record; kept reads and speech go with "Remove all". */
export async function removeDownload(courseId: string) {
  await dropPack(courseId)
  await idb.del('meta', infoKey(courseId))
}

/** Remove everything kept for offline use (not the outbox: changes waiting to sync stay). */
export async function removeAllOffline() {
  await idb.clear('reads')
  await idb.clear('dict')
  for (const k of await idb.keys('meta')) {
    if (String(k).startsWith('download:') || String(k).startsWith('keys:')) await idb.del('meta', k)
  }
  await caches.delete(AUDIO_CACHE).catch(() => false)
  await caches.delete(EXAM_AUDIO_CACHE).catch(() => false)
}

/** How much this device keeps, and how much it may (browser quota). */
export async function storageUse(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  if (!navigator.storage?.estimate) return null
  const e = await navigator.storage.estimate()
  const persisted = (await navigator.storage.persisted?.().catch(() => false)) ?? false
  return { usage: e.usage ?? 0, quota: e.quota ?? 0, persisted }
}

export const formatBytes = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} kB` : `${n} B`
