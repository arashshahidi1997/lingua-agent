// API contract for the Product v2 features (docs/product-v2.md): courses and the
// Path, exercises, practice, Today, stories, Talk, speech, recordings, and audio.
// Mirrors src/lingua_agent/api/course_routes.py and course_schemas.py.

import { apiFetch, syncHost } from './net'
import { checkGrammar, gradeExam, loadPack } from './offline-check'
import { orLocal, orQueue, scoreOf } from './offline'
import type { Card } from './api'
import type { Assessment } from './sprechen-api'

// ---- shared ---------------------------------------------------------------

/** One piece of target-language text with its transliteration and meaning. */
export interface Item {
  id: string
  text: string        // target language (e.g. Persian script)
  tr: string | null   // transliteration
  gloss: string       // support-language meaning
  note?: string | null
  say?: string | null // what the audio speaks when it isn't `text` (a Russian letter: "ба" for Бб)
}

/** The text to play for an item: its `say` when it has one. */
export const sayOf = (it: Item): string => it.say || it.text

// ---- courses / Path -------------------------------------------------------

export type LessonState = 'locked' | 'current' | 'done'

export interface LessonSummary {
  id: string
  title: string
  kind: 'script' | 'words' | 'phrases' | 'grammar'
  item_count: number
  state: LessonState
  best_score: number | null   // 0..1
}

export interface UnitSummary {
  id: string
  title: string
  goal: string
  lessons: LessonSummary[]
  story_id: string | null
  scenario_id: string | null
  story_unlocked: boolean     // the unit is the first one, or has a lesson done
  scenario_unlocked: boolean
  quiz_state: LessonState     // 'current' once the unit is reached: before its lessons are done it's a test-out
  done: boolean               // all lessons done
  review?: 'pending' | 'approved' | null  // authored unit not yet checked by the owner
}

export interface CourseSummary {
  id: string
  title: string
  description: string
  target: string
  support: string
  level: string
  progress: number            // 0..1, lessons done / lessons total
  lessons_done: number
  lessons_total: number
}

export interface Course extends CourseSummary {
  exam?: ExamOverview | null
  units: UnitSummary[]
  next_lesson: { unit_id: string; lesson_id: string; title: string; unit_title: string } | null
}

export interface LessonDetail {
  id: string
  unit_id: string
  title: string
  kind: LessonSummary['kind']
  note: string | null         // markdown, support language
  items: Item[]
}

export type ExamReview = 'pending' | 'approved'

export interface ExamActivitySummary {
  id: string
  version: number
  kind: 'placement' | 'reading' | 'listening' | 'drill' | 'writing'
  title: string
  description: string
  minutes: number
  review: ExamReview
  attempts?: number           // finished sessions of this activity; the Path road marks it walked
}

export interface ExamSignal {
  skill: string
  label: string
  status: 'unassessed' | 'needs practice' | 'consistent'
  reason: string
  grammar?: string | null     // needs practice: the Grammar Lab topic behind the latest misses
}

/** A Grammar Lab topic to link to (the rule behind a mistake). */
export interface GrammarLink { id: string; title: string }

export interface ExamOverview {
  activities: ExamActivitySummary[]
  placement: 'unavailable' | 'available' | 'skipped' | 'completed'
  signals: ExamSignal[]
  recommendation: { activity_id: string; title: string; reason: string; kind: 'exam' | 'writing' } | null
  sessions_done?: number      // finished exam and writing sessions, all exam and writing attempts
  grammar?: GrammarLink[]     // rule cards behind the skills that need practice
}

export interface ExamQuestion {
  id: string
  prompt: string
  choices: { id: string; label: string }[]
  /** Listening: the clip this question belongs to. */
  clip?: string | null
}

/** A Hören recording. The transcript stays on the server until the activity is submitted. */
export interface ExamClip {
  id: string
  title: string
  context: string
  speakers: { id: string; name: string }[]
  /** Null when the server has no voice for the language. */
  audio_url: string | null
}

export interface TranscriptLine { speaker: string; text: string; start: number | null }
export type ExamTranscripts = Record<string, TranscriptLine[]>

export interface ExamSection {
  id: string
  title: string
  instructions: string
  format: string
  passages: { id: string; title: string; text: string }[]
  questions: ExamQuestion[]
  clips?: ExamClip[]
  /** Listening: how often each clip may be heard. */
  plays?: number | null
}

export interface ExamKey {
  answer: string
  evidence: string
  explanation: string
  grammar?: string | null     // the Grammar Lab topic behind the question
}

export interface ExamActivity extends ExamActivitySummary {
  sections: ExamSection[]
  keys: Record<string, ExamKey> | null
  transcripts?: ExamTranscripts | null
}

export interface ExamSubmission {
  id: string
  version: number
  elapsed_seconds: number
  answers: Record<string, string>
  plays?: Record<string, number>
}

export interface ExamAttempt {
  elapsed_seconds: number
  pacing_seconds: number | null
  offline?: boolean           // marked on the tablet (no connection); the server marks it when it syncs
  unmarked?: boolean          // offline and the answer pack doesn't have this activity: marked on sync
  items: (ExamKey & { question_id: string; selected: string | null; correct: boolean })[]
  plays?: Record<string, number>
}

// ---- Schreiben (writing tasks) -------------------------------------------------

export type WritingCriterion = 'task' | 'coherence' | 'register' | 'vocabulary' | 'grammar'
export type WritingRating = 'not yet' | 'partly' | 'met'

export interface WritingFeedback {
  summary: string
  points: { point: string; covered: 'yes' | 'partly' | 'no'; quote: string }[]
  criteria: { criterion: WritingCriterion; rating: WritingRating; comment: string }[]
  corrections: { quote: string; issue: string; suggestion: string; explanation: string }[]
  provider: string
  model: string | null
  latency_seconds: number
  dropped: number
}

export interface WritingAttempt {
  id: string
  task_id: string
  version: number
  text: string
  words: number
  elapsed_seconds: number
  pacing_seconds: number
  revision_of: string | null
  submitted_at: string
  self_review: { checklist: number[]; ratings: Record<WritingCriterion, WritingRating>; reviewed_at: string } | null
  feedback: WritingFeedback | null
}

export interface WritingAnswer { text: string; notes: string; phrases: string[] }

export interface WritingTask {
  id: string
  version: number
  type: 'informal-email' | 'forum' | 'formal-email'
  type_label: string
  title: string
  situation: string
  points: string[]
  words: number
  minutes: number
  probe: boolean
  review: ExamReview
  checklist: string[]
  criteria: { id: WritingCriterion; label: string; description: string }[]
  feedback_available: boolean
  answer: WritingAnswer | null
  attempts: WritingAttempt[]    // newest first
}

export interface WritingSubmission {
  id: string
  version: number
  text: string
  elapsed_seconds: number
  revision_of?: string | null
}

// ---- exercises ------------------------------------------------------------

/**
 * A session is an ordered list of exercises. The client grades locally
 * (answers are included) and reports results on completion.
 *
 * - intro:         present `item` (text, tr, gloss, audio). No answer.
 * - choose_gloss:  show item.text (+ tr unless hide_tr), pick the gloss from `choices`.
 * - choose_text:   show item.gloss, pick the target text from `choices`.
 * - listen:        play item.text audio only, pick the target text from `choices`.
 * - match:         match `pairs` (text ↔ gloss); all pairs must be matched.
 * - order:         build item.text from `tiles` (target-language words, shuffled); prompt is item.gloss.
 * - type_tr:       show item.text, type its transliteration; compare with `answer` leniently
 *                  (lowercase, strip â→a, punctuation, spaces, hyphens).
 */
export type ExerciseKind = 'intro' | 'choose_gloss' | 'choose_text' | 'listen' | 'match' | 'order' | 'type_tr'

export interface CourseExercise {
  id: string
  kind: ExerciseKind
  item: Item | null           // null only for 'match'
  choices: string[]           // choose_gloss → glosses; choose_text / listen → target texts
  answer: string | null       // the correct choice / full ordered text / transliteration
  pairs: Item[]               // match only
  tiles: string[]             // order only
  hide_tr: boolean
}

export interface ExerciseSession {
  id: string                  // lesson id, unit quiz id ("<unit>:quiz") or "practice"
  title: string
  course_id: string
  target: string              // language of item.text, for speech and text direction
  exercises: CourseExercise[]
}

export interface ItemResult { item_id: string; correct: boolean }

export interface CompleteRequest {
  results: ItemResult[]
  seconds: number             // time spent, for the daily goal
  event_id?: string | null    // makes the call idempotent (offline queue replays)
  at?: string                 // an offline replay: when it happened (ISO), so its minutes go to that day
}

export interface CompleteResponse {
  score: number               // 0..1
  passed: boolean             // score >= 0.7 for quizzes; lessons always pass
  cards_added: number         // flashcards created from the lesson's items
  unlocked: string | null     // id of the next lesson / quiz unlocked
}

// ---- Today ----------------------------------------------------------------

export interface Today {
  exam?: ExamOverview | null
  course: CourseSummary | null
  next_lesson: Course['next_lesson']
  due_count: number           // flashcards due for this target language
  learned_count: number       // items introduced so far
  minutes_today: number
  daily_goal_minutes: number
  streak_days: number         // consecutive days with activity (shown only if the user enables it)
  story: StorySummary | null      // suggested story (current unit, or latest unlocked)
  scenario: ScenarioSummary | null
  checkpoint: { unit_id: string; unit_title: string } | null   // a unit whose lessons are done, quiz not passed
}

// ---- stories & dialogues ----------------------------------------------------

export interface Speaker { name: string; voice: 'male' | 'female' }

export interface StorySummary {
  id: string
  course_id: string
  unit_id: string
  kind: 'story' | 'dialogue'
  title: string
  title_gloss: string
  line_count: number
  unlocked: boolean           // its unit has at least one lesson done (or it is unit 1), or it has no unit
  level: string               // CEFR estimate for a Library text ("A2", "B1+"), else ""
  intro: string               // one line about the text, in the support language
  difficulty: string          // what makes it easy or hard
  review: 'pending' | 'approved' | null
}

export interface StorySource {
  author: string
  work: string
  year: string
  url: string
  licence: string
  changes: string
}

export interface StoryLine extends Item { speaker: string }

export interface Story extends StorySummary {
  source: StorySource | null
  speakers: Record<string, Speaker>
  lines: StoryLine[]
}

// ---- Talk -------------------------------------------------------------------

export interface ScenarioSummary {
  id: string
  course_id: string
  unit_id: string
  title: string
  title_target: string
  goal: string
  unlocked: boolean
  exam?: boolean              // an exam task (Goethe B1 Sprechen), labelled "Exam"
  review?: 'pending' | 'approved' | null
  finished?: number           // Talk conversations ended after enough turns (SPRECH)
  last_score?: number | null  // the latest finished one's assessment, 0–1
}

export interface Scenario extends ScenarioSummary {
  setting: string
  persona: string
  persona_name: string        // short display name, e.g. "Maryam"
  opener: Item
  useful: Item[]
  card: string[]              // task card lines (e.g. the Sprechen slides); may be empty
}

/** One assistant turn: what the character says, plus a gentle correction of the learner's last message. */
export interface TalkTurn {
  text: string
  tr: string | null
  gloss: string | null
  correction: string | null   // support language; null when the learner's message was fine
  better: string | null       // a corrected / more natural version of the learner's message (target language)
}

export interface TalkMessage {
  role: 'user' | 'assistant'
  content: string             // user: what they typed; assistant: turn.text
  turn: TalkTurn | null       // assistant only
  audio?: string | null       // user: the recording a spoken turn was transcribed from
  latency_ms?: number | null  // assistant: how long the model took
  created_at: string
}

export interface TalkTranscript { text: string; audio: string; stt_ms: number }

export interface TalkSession {
  id: string
  scenario: Scenario | null   // null = free conversation
  target: string
  support: string
  messages: TalkMessage[]
  ended: boolean
  summary: TalkSummary | null // set once ended; ending again returns the same summary
}

export interface TalkSummary {
  went_well: string
  mistakes: { you_said: string; better: string; note: string }[]
  new_words: Item[]
  cards_added: number
  completed?: boolean                 // a Sprechen task ended after enough turns (SPRECH)
  assessment?: Assessment | null      // its assessment against the B1 criteria
  turns_needed?: number               // ended too early: the learner turns an assessment needs
}

// ---- speech, recordings, audio ---------------------------------------------

export interface SpeechInfo {
  server_tts: Record<string, boolean>   // language → a server voice is installed
  stt: boolean                          // server-side transcription available
}

export interface Recording {
  id: string
  ref: string                 // what it belongs to: an item id, "story:<id>:<line>", or "diary"
  language: string
  mime_type: string
  seconds: number | null
  created_at: string
  url: string                 // GET for the audio
}

export interface Cue { start: number; end: number; text: string; tr?: string | null; gloss?: string | null }

export interface AudioTrack {
  id: string
  title: string
  language: string
  mime_type: string
  source: 'upload' | 'materials'
  has_transcript: boolean
  created_at: string
  url: string
}

export interface AudioTrackDetail extends AudioTrack {
  cues: Cue[]
}

// ---- fill in the blanks ------------------------------------------------------

export type ClozeFocus = 'mixed' | 'verbs' | 'prepositions' | 'vocab'

export interface ClozeGap { id: string; answer: string; tr: string | null; kind: 'verb' | 'preposition' | 'ra' | 'vocab' | 'article' | 'connector' }
export interface ClozePart { text: string | null; gap: ClozeGap | null }
export interface ClozeLine { speaker: string | null; parts: ClozePart[]; tr: string | null; gloss: string }

export interface Cloze {
  story_id: string
  title: string
  title_gloss: string
  focus: ClozeFocus
  lines: ClozeLine[]
  bank: string[]          // the answers, shuffled, plus a few distractors
  gap_count: number
}

export interface ClozeCheck { correct: Record<string, boolean>; answers: Record<string, string>; score: number }

// ---- grammar lab ------------------------------------------------------------

export interface GrammarTopicSummary {
  id: string
  title: string
  title_fa: string
  unit: string | null
  status: 'draft' | 'reviewed'   // drafts are shown to the owner only, for review
  task_count: number
  done: boolean
  best_score: number | null
}

export interface GrammarExample {
  text: string; tr: string | null; gloss: string; hl: string[]
  marks: [number, number][]   // where each highlight sits in `text`, resolved by the server (one place each)
}
export interface GrammarSentence { text: string; tr: string | null; gloss: string | null }
export interface GrammarTask {
  kind: 'predict' | 'transform' | 'choose'
  prompt: string
  given: string | null       // a frame with ___ (predict / choose)
  from: GrammarSentence | null   // the sentence to change (transform)
  answer: string
  answer_tr: string | null
  choices: string[]
  tiles: GrammarTile[]       // the answer's words and a few look-alikes, shuffled (empty for choose)
}
/** A word tile to build an answer from; `tr` when the source gives one. */
export interface GrammarTile { w: string; tr: string | null }

/** `note`: what was let pass, e.g. ae for ä or a missing capital (German). */
export interface GrammarCheck { correct: boolean; answer: string; answer_tr: string | null; note: string | null }

export interface GrammarTopic extends GrammarTopicSummary {
  course_id: string
  intro: string
  examples: GrammarExample[]
  question: string
  choices: string[]
  correct: number
  why: string
  rule: string               // markdown, shown after the learner's guess
  tasks: GrammarTask[]
  needs_tr: boolean          // the pattern is heard, not seen (ezafe): transliteration stays on
}

// ---- reviewing the native voice (owner) --------------------------------------

export interface VoiceTake { file: string; source: string; bad: boolean; url: string }
export interface VoiceLine {
  n: number; text: string; tr: string | null; gloss: string; cue: string | null; section: string; takes: VoiceTake[]
}
export interface VoiceSheet { id: string; title: string; lines: VoiceLine[] }

// ---- who am I ------------------------------------------------------------

/** From the Tailscale login: the owner, or a guest with their own progress and data. */
export interface WhoAmI { login: string; name: string; owner: boolean }

// ---- client ---------------------------------------------------------------

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData
  const res = await apiFetch(`/api${path}`, {
    ...init,
    headers: isForm ? init?.headers : { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* ignore */ }
    throw new Error(`${res.status} ${detail}`)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

const post = <T>(path: string, body?: unknown) =>
  req<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

const q = (params: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const courseApi = {
  me: () => req<WhoAmI>('/me'),

  // courses / Path
  courses: (target?: string, support?: string) => req<CourseSummary[]>(`/courses${q({ target, support })}`),
  course: (id: string) => req<Course>(`/courses/${id}`),
  lesson: (courseId: string, lessonId: string) => req<LessonDetail>(`/courses/${courseId}/lessons/${lessonId}`),
  // mode 'fast' (fast track): no introductions, no transliteration crutch, one exercise per item.
  lessonSession: (courseId: string, lessonId: string, mode: 'learn' | 'fast' = 'learn') =>
    req<ExerciseSession>(`/courses/${courseId}/lessons/${lessonId}/session${q({ mode: mode === 'fast' ? 'fast' : undefined })}`),
  completeLesson: (courseId: string, lessonId: string, body: CompleteRequest) =>
    post<CompleteResponse>(`/courses/${courseId}/lessons/${lessonId}/complete`, body),
  unitQuiz: (courseId: string, unitId: string) => req<ExerciseSession>(`/courses/${courseId}/units/${unitId}/quiz`),
  completeUnitQuiz: (courseId: string, unitId: string, body: CompleteRequest) =>
    post<CompleteResponse>(`/courses/${courseId}/units/${unitId}/quiz/complete`, body),

  examActivity: (courseId: string, activityId: string, review?: boolean) =>
    req<ExamActivity>(`/courses/${courseId}/exam/${activityId}${review ? '?review=true' : ''}`),
  skipPlacement: (courseId: string) => orQueue<void>({ type: 'http', method: 'POST', path: `/courses/${courseId}/exam/placement/skip`,
    body: {}, kind: 'exam', label: 'Placement skipped' }, () => undefined),
  examTranscripts: (courseId: string, activityId: string) =>
    req<ExamTranscripts>(`/courses/${courseId}/exam/${activityId}/transcripts`),
  // Offline: marked on the tablet from the answer pack (offline: true) and sent when back online; the
  // server marks the same submission (same id) the same way.
  submitExam: (courseId: string, activityId: string, body: ExamSubmission, minutes?: number) =>
    orQueue<ExamAttempt>({ type: 'http', method: 'POST', path: `/courses/${courseId}/exam/${activityId}/submit`,
      body: body as unknown as Record<string, unknown>, kind: 'exam', label: 'Exam practice submitted', ref: `exam:${courseId}:${activityId}` },
    async () => {
      const keys = (await loadPack(courseId)).exam[activityId]
      if (!keys || keys.version !== body.version) {
        return { elapsed_seconds: body.elapsed_seconds, pacing_seconds: null, items: [], plays: body.plays, offline: true, unmarked: true }
      }
      return { ...gradeExam(keys.keys, body), pacing_seconds: minutes ? minutes * 60 : null, offline: true }
    }),
  setExamReview: (courseId: string, activityId: string, version: number, review: ExamReview) =>
    req<void>(`/courses/${courseId}/exam/${activityId}/status`, {
      method: 'PUT', body: JSON.stringify({ version, review }),
    }),

  writingTask: (courseId: string, taskId: string, review?: boolean) =>
    req<WritingTask>(`/courses/${courseId}/writing/${taskId}${review ? '?review=true' : ''}`),
  submitWriting: (courseId: string, taskId: string, body: WritingSubmission) =>
    post<{ attempt: WritingAttempt; answer: WritingAnswer }>(`/courses/${courseId}/writing/${taskId}/submit`, body),
  saveSelfReview: (courseId: string, taskId: string, attemptId: string,
    body: { checklist: number[]; ratings: Record<WritingCriterion, WritingRating> }) =>
    req<WritingAttempt>(`/courses/${courseId}/writing/${taskId}/attempts/${attemptId}/self-review`, {
      method: 'PUT', body: JSON.stringify(body),
    }),
  writingFeedback: (courseId: string, taskId: string, attemptId: string) =>
    post<WritingAttempt>(`/courses/${courseId}/writing/${taskId}/attempts/${attemptId}/feedback`),
  setWritingReview: (courseId: string, taskId: string, version: number, review: ExamReview) =>
    req<void>(`/courses/${courseId}/writing/${taskId}/status`, {
      method: 'PUT', body: JSON.stringify({ version, review }),
    }),

  // practice: mixed exercises from learned items, weakest and due first
  practice: (courseId: string, n = 12) => req<ExerciseSession>(`/courses/${courseId}/practice${q({ n })}`),
  completePractice: (courseId: string, body: CompleteRequest) =>
    post<CompleteResponse>(`/courses/${courseId}/practice/complete`, body),

  // Today
  today: (target: string, support: string) => req<Today>(`/today${q({ target, support })}`),

  // stories
  stories: (target: string, support: string) => req<StorySummary[]>(`/stories${q({ target, support })}`),
  story: (id: string) => req<Story>(`/stories/${id}`),
  grammarTopics: (courseId: string) => req<GrammarTopicSummary[]>(`/courses/${courseId}/grammar`),
  grammarTopic: (courseId: string, topicId: string) => req<GrammarTopic>(`/courses/${courseId}/grammar/${topicId}`),
  // Owner only: every reading-sheet line with its takes; mark a take bad (it stops being played) or good again.
  voiceReview: () => req<VoiceSheet[]>('/voice/review'),
  flagTake: (file: string, bad: boolean) =>
    req<void>('/voice/takes/flag', { method: 'PUT', body: JSON.stringify({ file, bad }) }),

  // Owner only: approve a draft topic for everyone, or take it back to draft.
  setGrammarStatus: (courseId: string, topicId: string, status: 'draft' | 'reviewed') =>
    req<void>(`/courses/${courseId}/grammar/${topicId}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
  // Offline: checked against the downloaded answer pack; finishing waits in the outbox.
  grammarCheck: (courseId: string, topicId: string, task: number, answer: string) => orLocal(
    () => post<GrammarCheck>(`/courses/${courseId}/grammar/${topicId}/check`, { task, answer }),
    async () => {
      const pack = await loadPack(courseId)
      const t = pack.grammar[topicId]?.[task]
      if (!t) throw new Error('This task isn’t in the downloaded course. Download it again in Settings → Offline.')
      const [correct, note] = checkGrammar(t, answer, pack.lang)
      return { correct, answer: t.answer, answer_tr: t.answer_tr, note }
    }),
  grammarComplete: (courseId: string, topicId: string, body: CompleteRequest) =>
    orQueue<CompleteResponse>({ type: 'http', method: 'POST', path: `/courses/${courseId}/grammar/${topicId}/complete`,
      body: body as unknown as Record<string, unknown>, kind: 'lab', label: 'Grammar topic finished', stamp: 'at' },
    () => ({ score: scoreOf(body.results), passed: true, cards_added: 0, unlocked: null })),

  // A story with gaps chosen by a grammar focus; a new seed gives new gaps.
  cloze: (id: string, focus: ClozeFocus, seed: number) => req<Cloze>(`/stories/${id}/cloze${q({ focus, seed })}`),
  clozeCheck: (id: string, focus: ClozeFocus, seed: number, answers: Record<string, string>) =>
    post<ClozeCheck>(`/stories/${id}/cloze/check`, { focus, seed, answers }),

  // Talk
  scenarios: (target: string, support: string) => req<ScenarioSummary[]>(`/scenarios${q({ target, support })}`),
  scenario: (id: string) => req<Scenario>(`/scenarios/${id}`),
  // A role-play prompt to paste into the learner's own AI chatbot; voice = for a spoken voice mode.
  scenarioPrompt: (id: string, voice = false) =>
    req<{ prompt: string; voice: boolean; format_note: string }>(`/scenarios/${id}/prompt${q({ voice: voice ? 'true' : undefined })}`),
  openTalk: (body: { target: string; support: string; scenario_id?: string | null }) =>
    post<TalkSession>('/talk/sessions', body),
  // The latest conversation that hasn't ended, to resume it (404 when there is none).
  latestTalk: (target: string, scenarioId?: string | null) =>
    req<TalkSession>(`/talk/sessions/latest${q({ target, scenario_id: scenarioId })}`),
  talk: (id: string) => req<TalkSession>(`/talk/sessions/${id}`),
  sayTalk: (id: string, content: string, audio?: string | null) =>
    post<TalkMessage>(`/talk/sessions/${id}/messages`, { content, audio: audio ?? null }),
  // A spoken turn: the server keeps the recording and transcribes it (local faster-whisper, owner only).
  transcribeTalk: (id: string, blob: Blob) => {
    const f = new FormData()
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
    f.append('audio', blob, `turn.${ext}`)
    return req<TalkTranscript>(`/talk/sessions/${id}/transcribe`, { method: 'POST', body: f })
  },
  talkAudioUrl: (id: string, name: string) => `${syncHost()}/api/talk/sessions/${encodeURIComponent(id)}/audio/${encodeURIComponent(name)}`,
  endTalk: (id: string) => post<TalkSummary>(`/talk/sessions/${id}/end`),

  // speech. ttsUrl returns 404 when no server voice is installed: fall back to speechSynthesis.
  speech: () => req<SpeechInfo>('/speech'),
  // v: bumped when cached speech must be refetched (2 = native takes may replace synthetic speech).
  ttsUrl: (text: string, lang: string, voice?: 'male' | 'female') =>
    `${syncHost()}/api/tts${q({ lang, text, voice: voice === 'female' ? voice : undefined, v: 2 })}`,

  // recordings (the learner's own voice)
  recordings: (ref?: string, refPrefix?: string, language?: string) =>
    req<Recording[]>(`/recordings${q({ ref, ref_prefix: refPrefix, language })}`),
  addRecording: (blob: Blob, ref: string, language: string, seconds?: number) => {
    const f = new FormData()
    f.append('file', blob, 'recording.webm')
    f.append('ref', ref)
    f.append('language', language)
    if (seconds !== undefined) f.append('seconds', String(seconds))
    return req<Recording>('/recordings', { method: 'POST', body: f })
  },
  deleteRecording: (id: string) => req<void>(`/recordings/${id}`, { method: 'DELETE' }),

  // audio from sources (uploads, or files from a materials source)
  audio: (language?: string) => req<AudioTrack[]>(`/audio${q({ language })}`),
  audioTrack: (id: string) => req<AudioTrackDetail>(`/audio/${id}`),
  uploadAudio: (file: File, opts: { title?: string; language: string; transcript?: File | null }) => {
    const f = new FormData()
    f.append('file', file)
    f.append('language', opts.language)
    if (opts.title) f.append('title', opts.title)
    if (opts.transcript) f.append('transcript', opts.transcript)
    return req<AudioTrack>('/audio', { method: 'POST', body: f })
  },
  audioFromMaterials: (body: { source: string; path: string; language: string; title?: string }) =>
    post<AudioTrack>('/audio/from-materials', body),
  transcribeAudio: (id: string) => post<AudioTrackDetail>(`/audio/${id}/transcribe`),  // 501 if no STT installed
  deleteAudio: (id: string) => req<void>(`/audio/${id}`, { method: 'DELETE' }),

  // Time spent outside lessons (stories, audio, diary) toward the daily goal.
  logActivity: (seconds: number, kind: 'story' | 'audio' | 'review' | 'other', eventId?: string) =>
    post<void>('/activity', { seconds, kind, event_id: eventId ?? null }),
}

export type { Card }
