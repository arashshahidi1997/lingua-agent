# lingua-content · GB1 · German course and Goethe B1 exam prep

> **5 December 2026 · COURSEDE.** The course `de-en-b1` is now a general German course, **German · Deutsch**
> (shown as A2–B2; `level: B1` stays the working level for Talk). Everyday units come first on the Path; the
> exam work below lives in a labelled **Goethe-Zertifikat B1** section after them. See
> [Everyday units](#everyday-units) at the end. The id `de-en-b1` is unchanged, so progress, cards, exam
> reviews and the grammar, talk and exam data files keep working.

**2 December 2026 · Plan for approval**

Prepare Arash for the adult Goethe-Zertifikat B1 on the Samsung Tab S7. Start at B1 based on his self-reported intermediate+ German and use placement to refine priorities. German is the target and the source of the reading and listening texts. English is the support language for explanations and optional glosses. Exam practice uses German prompts. The exam date is open. This plan takes priority over the queued Persian grammar work.

## Exam format and app mapping

Checked against the [Goethe exam overview](https://www.goethe.de/ins/de/de/prf/gzb1.cfm), the [adult model exam](https://www.goethe.de/pro/relaunch/prf/materialien/B1/b1_modellsatz_erwachsene.pdf) and the [administration rules linked by Goethe, September 2025 edition](https://www.goethe.de/pro/relaunch/prf/de/Durchfuehrungsbestimmungen_B1.pdf). Goethe assesses the modules separately, with 60 out of 100 points needed in each module.

| Module | Goethe task types, in order | In lingua |
| --- | --- | --- |
| **Lesen · 65 min** | Five parts, 30 items. Judge six statements about a personal text (10 min). Pick answers about two press texts (20 min). Match seven situations to notices or ads, using each match at most once and leaving one unmatched (10 min). Decide where seven short comments stand on a proposal (15 min). Answer four multiple-choice questions about written rules or instructions (10 min). | Use StoryReader or UnitReader for supported reading and the quiz player for answer choices. Add grouped questions sharing one or more passages, matching with a no-match option, and a module timer. After submission, point to the evidence in the text. Story cloze is a follow-up drill for grammar and vocabulary. |
| **Hören · about 40 min** | Four parts, 30 items. Hear five short clips twice, with a true/false and a multiple-choice item per clip. Hear one longer informational segment once and answer five multiple-choice items. Hear a conversation once and judge seven statements. Hear a discussion twice and attribute eight statements to one of three speakers. | Reuse audio playback and quiz controls. Add a listening session that previews questions, enforces each part's play count, and reveals transcripts after submission. Use the Library audio player and story shadowing for replay, slower playback and line-by-line practice afterward. |
| **Schreiben · 60 min** | Three tasks. Write an informal email covering three points (about 80 words, 20 min), a forum contribution giving and supporting an opinion (about 80 words, 25 min), and a short formal email appropriate to the situation (about 40 words, 15 min). | Add a timed free-writing screen with a saved draft, word count and feedback after submission. Build on the existing free-write exercise concept. Give evidence-based feedback on task fulfilment, coherence, vocabulary and grammatical structures, including register. Offer a checklist and a revision pass. |
| **Sprechen · about 15 min per pair, plus 15 min of individual preparation** | Make a plan together and reach an agreement (about 2–3 min). Choose one of two topics and give a short presentation using cues for structure, experience, the situation in one's home country, pros and cons, and a conclusion (3–4 min per person). Respond to feedback and questions, and give feedback and ask a question about the partner's presentation (1–2 min per person). The exceptional individual exam is about 10 min, with the same preparation time. | Use Talk scenarios as templates, plus existing recording and playback. Add preparation and task timers, cue cards and a partner script for practice with another person. Offer a solo recording and reflection workflow with a sample presentation to practise follow-up. Later, a verified provider can simulate a partner. Assess fulfilment, interaction, vocabulary/register and structures from appropriate evidence. Pronunciation and intelligibility need the recording and a human listener. |

The Lesen part times and Schreiben task times above are pacing guidance within the module. Timed runs use a module deadline and hide English help and answer feedback until submission. Hören also limits seeking and replay. Supported drills can expose hints, glosses and audio controls. Show practice results by module with task breakdowns. Treat writing and speaking rubrics as formative feedback and leave unavailable dimensions unassessed.

Built-in Talk is off by default. Its current copyable chatbot prompt can inform the scenario design. The speaking slice works with local recordings and partner instructions from the start.

## German skill profile and placement

[Product v2](product-v2.md) proposes placement and a Path that feeds Today's Continue action. In the current code, the Path already has checkpoints and Fast track, course progress records scores and item-level weakness, and the course YAML holds reviewable lessons, stories and scenarios. Add German exam evidence alongside that progress, scoped to the learner and German track. Keep the existing CEFR field for the course goal. Use skill tags on tasks and Path steps to connect the following dimensions.

| Dimension | Evidence to collect |
| --- | --- |
| **Lesen** | Gist, paraphrased details, author stance, scanning for constraints and matching them to a situation. |
| **Hören** | Gist and detail at normal speed, speaker attribution, and comprehension after the allowed number of plays. |
| **Schreiben** | Coverage of required points, organisation and connectors, audience and register, lexical range, grammatical control and finishing on time. |
| **Sprechen** | Proposing and negotiating, structuring a talk, responding and asking follow-ups, spoken fluency and intelligibility. Track interaction only when a partner exchange occurs. |
| **Grammar and discourse** | V2 and verb-final clauses, case and agreement, modal particles, separable and inseparable prefixes, connector meaning and word order, Konjunktiv II for polite proposals and hypotheticals, Passiv for shifting focus, Relativsätze for identifying and describing, and Nominalisierung for compact formal phrasing. Track recognition and production separately. |
| **Vocabulary and phrase function** | Comprehension and active use of collocations, chunks, compounds, false friends and register. Use sourced B1+ etymology as a memory aid. |

Offer a skippable 20–25 minute placement that can run in two sittings. When all slices are available, use one short reading set, two short audio clips, a short email, a recorded mini-presentation and a few contextual grammar items. Start with probes for whichever slices are ready. Accept rubric-guided self review for writing and speaking, mark it as self-assessed, and leave the profile open for later timed or human-reviewed evidence.

Record task/version, skill tags, result, evidence source, assistance, timing and date. Show **unassessed**, **needs practice** or **consistent** per skill with a short reason. Keep a single result provisional. Prefer recent, independent attempts on fresh tasks when updating a skill. Hinted successes inform the practice history. Use repeated independent success at a checkpoint to let Arash test out of matching drills. Keep timing and module-format practice available. An interrupted or unavailable task leaves the corresponding result pending.

Use Path for module choice and Today for one next activity. Sample unassessed areas, then prioritise recent misses in exam tasks and link them to the smallest relevant lesson, cloze or Grammar Lab topic. Recheck on a fresh task and keep a periodic mixed checkpoint for strong skills. If a learner misses an ad match because they misread a restriction, route them to a short drill on modals and negation in rules. When a date is known, prioritise timed work on the weakest module and schedule module rehearsals.

## German authoring and checking

**Local check.** The XPS has the installed Ollama manifest for `qwen2.5:7b`. The usual loopback endpoint could not be reached from this run. A separate local-only Ollama instance using scratch state failed at socket creation with `operation not permitted`. No model output, latency or German quality was measured. The Persian results and CPU timings in the [backlog](backlog.md) are historical observations for other tasks.

- **Initial authoring and grading.** Use hand-curated, reviewed B1 tasks with stable IDs and cached assets. Grade objective answers with reviewed keys and an evidence sentence or timestamp. Give writing and speaking a plain-language rubric, an original worked example and a self-review checklist so practice works locally from the first slice. A fluent German reviewer checks idiom, grammar, register, difficulty, and answer ambiguity before an item is released.
- **First model trial when Ollama is reachable.** Run `qwen2.5:7b` through the local OpenAI-compatible provider on three original tasks. Draft an objective reading question about a borrowing rule and justify its unique key. Mark a formal email with seeded register, case and verb-position errors alongside acceptable variants. Give feedback on a paired-planning transcript that contains a proposal and counterproposal but leaves a key detail unresolved. Compare with a reviewed key and rubric. Record schema validity, missed issues, false corrections and latency. Require correct, grounded feedback and measure turnaround on the XPS before offering it in the tablet flow.
- **Model roles after the trial.** Qwen can draft offline or provide optional formative feedback if it passes the relevant trial. If Qwen falls short and Arash configures and approves API use, trial `claude-sonnet-4-6` via the Anthropic environment configuration on the same tasks before using it as a drafter or second-pass reviewer. Keep human approval for shipped content. On a timeout or low-confidence result, retain the attempt and offer the self-review rubric. A transcript can support feedback on phrasing and task coverage. It leaves pronunciation open. See [provider configuration](providers.md).

## Sources and licences

- **Exam structure.** Use Goethe's task formats, timings and assessment dimensions as references. Link Arash to the official practice page. Keep all Goethe passages, prompts, recordings, answer keys and sample responses external. Author new practice tasks from independent topics and sources. The same scope applies to examples and test fixtures, which exclude copyrighted exam material and publisher-licensed Pimsleur, Assimil, Glossika and FME material. [Goethe official practice materials](https://www.goethe.de/ins/de/de/prf/gzb1/ueb.html)
- **Reading and audio.** Use short public-domain or openly licensed reading texts only. A candidate for the Library is a brief passage from the Grimm brothers' 1840 *Der süße Brei*, using the public-domain original and labelling any spelling modernisation. For contemporary functional genres such as notices, comments and house rules, author original short texts and give them an explicit open licence such as CC BY 4.0. Use original listening scripts with consented, openly licensed recordings or locally rendered speech after checking the exact voice and output terms. Track source and audio rights per asset. [Wikisource edition](https://de.wikisource.org/wiki/Der_s%C3%BC%C3%9Fe_Brei_%281840%29)
- **Provenance and etymology.** Extend the [content schema provenance](content-schema.md#provenance) with creator, edition or revision, URL, licence or public-domain basis, attribution and changes. Retain the applicable licence for each reused or adapted asset, including share-alike where required. Following [Roadmap Phase 6b](roadmap.md#phase-6b--dictionary-grounded-lookup--learn-more--etymology-backbones), start with a small reviewed set of opt-in notes. Link the specific dictionary senses and revisions, mark reconstructed PIE forms with an asterisk, and distinguish Germanic inheritance, Latin or Greek borrowing and modern word formation. A note on *Herz* can connect it to English *heart* through Germanic and optionally show the reconstructed PIE root. Record uncertainty and omit unsourced links. Check entry-level terms for reused wording and preserve attribution and share-alike obligations. [Wiktionary entry for Herz](https://en.wiktionary.org/wiki/Herz#German) · [Wikimedia reuse terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content)

## Build order after approval

1. **Lesen and placement entry.** Put a German B1/English course on Path with a skippable reading and grammar diagnostic, one short pack spanning the five reading formats, and answer explanations. Show the first profile signals and a recommended drill on Today. This is the suggested first slice because it can run on reviewed keys without a model or audio.
2. **Schreiben.** Deliver all three writing task types with saved drafts, a timer and self review. Add writing evidence to placement and Today. An original prompt bank and rubric make this slice usable without provider configuration.
3. **Hören.** Deliver the four formats with checked German audio, play limits, keys and transcripts for review. Check one- and two-play behavior and audio recovery on the tablet. Add listening evidence to placement as soon as the first pack is ready.
4. **Sprechen.** Deliver the three tasks as cue cards, timed recording and playback, plus partner instructions for live rehearsal. Add speaking evidence to placement and the optional model role-play only after its feedback and latency check.
5. **Grammar and etymology in context.** Add a Grammar Lab and Library pack using discover → rule → practice with approved German examples, a German cloze strategy and sourced etymology notes. Start with connectors and the grammar behind the first exam slice, then cover the other functions in the profile. Reuse the views and provide German-specific labels and answer checking where the current code assumes Persian or transliteration.
6. **Timed module rehearsals.** Expand the short packs to fresh full-length sets. Save progress and results by module and route mistakes into existing drills. Support reopening a draft after interruption, with elapsed time and play counts retained for timed attempts.

Each slice should be accessible from German Path or Today with enough reviewed material to complete a session and see feedback. Check the PWA on the Tab S7 in portrait and landscape, including the keyboard with German characters, draft recovery, audio and microphone where used. Use scratch `LINGUA_DATA_DIR` with the dev server on port 8001 and run pytest and Ruff, plus the web build and lint when web files change. Arash approves the live XPS restart and web build separately.

## Open questions for Arash

1. What is the exam date or target window?
2. Which slice should come first? The proposed starting point is Lesen plus a short placement.

## Everyday units

Arash (5 December 2026): broaden the course beyond exam prep. Units live in
`src/lingua_agent/course/data/units/de-en-b1/`, one file per unit (`units`, `stories`, `scenarios`), loaded after
the course file. Each unit: three lessons (words with articles, then two phrase lessons; notes in English),
a story or dialogue, a role-play for Talk and the generated checkpoint quiz. Every German line is spoken by
Piper on demand (`/tts`, cached). Everything is original (CC BY 4.0) and `review: pending` until Arash checks
it. Grammar Lab topics hang off a unit with `unit:` in `grammar/de-en-b1.yaml`; topics without a unit stay in
the **Grammatik** section after the units. Exam items carry an **Exam** label: the activity cards in the
Goethe-Zertifikat B1 section, the Sprechen tasks in Talk (`exam: true`) and the exam row on Today.

| # | Unit | Status | Lessons | Story · role-play | Grammar |
| --- | --- | --- | --- | --- | --- |
| 1 | **Wohnen** | written | Die Wohnung · Eine Wohnung suchen · Im Haus | *Die Besichtigung* (viewing, dialogue) · the neighbour at the door | case after prepositions (Wo?/Wohin?), adjective endings |
| 2 | **Arbeit** | written | Im Job · Über die Arbeit sprechen · Absprachen im Team | *Die erste Woche* (Leyla's new job, story) · asking for a day off | main/subordinate clause order, zu-infinitive |
| 3 | **Gesundheit** | written | In der Praxis · Beim Arzt · Ratschläge | *Ein Termin für heute* (phone call to the practice) · at the pharmacy | Konjunktiv II for requests and advice |
| 4 | **Reisen** | sketch | Unterwegs (Bahn, Verspätung, Anschluss) · Unterkunft buchen · Wenn etwas schiefgeht | a delayed train and a missed connection · changing a hotel booking | Plusquamperfekt with nachdem |
| 5 | **Behörden und Termine** | sketch | Anmelden und Ummelden · Formulare · Am Schalter | registering at the Bürgeramt · asking what documents you need | passive with werden, indirect questions (ob, wann …) |
| 6 | **Medien** | sketch | Nachrichten und Apps · Meinungen äußern · Online einkaufen und reklamieren | a family argues about screen time · returning a faulty order | relative clauses |
| 7 | **Freizeit** | sketch | Hobbys und Vereine · Verabredungen · Kultur und Veranstaltungen | joining a sports club · planning a weekend with a friend | verbs with fixed prepositions |
| 8 | **Beziehungen** | sketch | Familie und Freunde · Gefühle und Konflikte · Einladungen und Feste | a misunderstanding between flatmates · inviting someone and declining politely | modal particles, weak masculine nouns (n-Deklination) |

When a sketched unit is written, move its grammar topics onto it (`unit: de-u<n>`); the course test checks that
every `unit:` names a real unit. Content for later units follows the same rules as the exam material: original
texts only, no Goethe passages and no publisher-licensed courses; practical facts (rent law, sick notes,
registration) are general information and are worded as such.

**Open for later sessions.** PATHDE puts the Goethe section on the road and fixes the course border.
LIBDE (Library texts), NEWS (DW slow news), STAGE (vocabulary stages) and PHRASE (Redemittel in the Lab) run
separately and can link to these units by theme.
