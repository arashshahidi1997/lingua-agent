# lingua-content · RU · Russian A1 course (ru-en-a1)

**8 December 2026 · Plan for approval, first two units built (RU session)**

Start Russian for English speakers. Russian is the target, English is the support language for notes and
glosses, and the course id is `ru-en-a1`. It follows the Persian course for script work (alphabet units, a
transliteration scaffold that fades) and the German course for the file layout (one YAML file per unit in
`course/data/units/ru-en-a1/`). Everything is original, CC BY 4.0, and `review: pending` until Arash checks it.

## Goals

- **Read Cyrillic in the first week.** Three alphabet units, spread between the first themes, take a learner
  from "it looks like Greek" to reading signs, menus and the course texts without transliteration.
- **Hear and mark the stress from day one.** Russian stress is free and moves (*го́род*, *города́*), and it
  changes the vowels around it (*молоко́* is said *malakó*). Every word of two or more syllables carries a
  stress mark in the course text, and Piper reads that mark (checked: *за́мок* and *замо́к* come out
  different), so text and audio always agree.
- **Reach A1 by the end of the course.** Greet, introduce yourself and others, talk about family, work and
  the day, buy food, order in a café, find your way, and understand slow, simple speech. The grammar is
  introduced gently: gender, the present tense, and the cases one use at a time (location, objects, "I have /
  there is no", "from"), always as phrases first and tables later in the Lab.
- **Reuse the machinery.** Path, lessons, checkpoints, stories, Talk, Review, stages, Stats and LOOK already
  work for two languages. Russian needs a few additions (below), not a new app.

## Unit outline

The alphabet units sit between the first themes so a learner speaks from unit 2 on (with transliteration) and
reads more each week. Each theme unit has three lessons, a story or dialogue, a role-play for Talk and the
generated checkpoint quiz, like the German units.

| # | Unit | Status | Lessons | Story · role-play | Grammar, gently |
| --- | --- | --- | --- | --- | --- |
| 1 | **The alphabet I** | built | Familiar friends (А К М О Т) · False friends (В Е Н Р С У Х) · New shapes (Б Г Д З) · New shapes (И Л П Ф) · Stress and the quiet o | *Где молоко́?* (a story in only these 20 letters) · reading the café board | the stress mark; unstressed о → a, е → i; final consonants go voiceless |
| 2 | **Hello · Приве́т** | built | Hello and goodbye · How are you? · My name is… | *Мо́жно на «ты»?* (dialogue) · meeting your host family | ты and вы; *меня́ зову́т*; *из* + country as a chunk |
| 3 | **The alphabet II** | sketch | Hushing sounds (Ж Ш Щ Ч) · Ц and Й · Ы and Э · reading practice | a shop sign walk · reading a menu aloud | spelling rule after ж ш ч щ (и, not ы) |
| 4 | **Who's who · Кто э́то?** | sketch | Family · This is my… · Jobs | a family photo · introducing a friend | noun gender by ending; мой/моя́/моё; plurals |
| 5 | **The alphabet III** | sketch | Soft and hard vowels (Я Ю Ё Е) · Ь and Ъ · Handwriting and italics (т looks like *m*) | a postcard in handwriting | soft consonants; ё is always stressed |
| 6 | **Numbers and prices · Ско́лько сто́ит?** | sketch | Numbers 0–100 · At the market · Paying | a market stall · buying fruit | numbers; accusative of things (*хочу́ во́ду*) |
| 7 | **In the café · В кафе́** | sketch | Food and drink · Ordering · The bill | lunch with a colleague · ordering for two | *я бу́ду …*; accusative feminine -у |
| 8 | **Around town · Где?** | sketch | Places · Directions · The metro | lost near the metro · asking a passer-by | prepositional for location (*в Москве́, на рабо́те*) |
| 9 | **My day · Мой день** | sketch | Daily routine · Time · Days of the week | a student's day · arranging a time | present tense, two conjugations; reflexive -ся |
| 10 | **Likes and free time · Что ты лю́бишь?** | sketch | Hobbies · Likes and dislikes · Invitations | a weekend plan · inviting a friend | *люби́ть* + infinitive; *мне нра́вится* (dative as a chunk) |
| 11 | **Yesterday and tomorrow** | sketch | What I did · Plans · Aspect pairs | a holiday story · planning a trip | past tense (-л, -ла, -ли); *бу́ду* + infinitive; verbs learned as pairs |
| 12 | **Getting by** | sketch | At the doctor · Weather · Travel problems | a cold before a trip · at the station | *у меня́ (нет)* … (genitive as a chunk) |

Grammar Lab topics (`grammar/ru-en-a1.yaml`, `unit:` links as in German): noun gender and plurals; the
present tense (two conjugations); the six cases introduced one use at a time (prepositional for "where",
accusative for objects, genitive after *нет*, *у*, *из* and numbers, dative for *мне нра́вится*, instrumental
with *с*), with a case table only once all six have appeared; verbs of motion (*идти́/ходи́ть*) and aspect
pairs are A2 topics.

## What the first two units contain

- `course/data/ru-en-a1.yaml`: the course header (title **Russian · Русский**, level A1) and the
  transliteration scheme. `units/ru-en-a1/u01-alphabet-1.yaml` and `u02-greetings.yaml`: 8 lessons, 67 items,
  2 stories (9 and 12 lines), 2 role-plays; the checkpoint quiz is generated as for every course.
- **Letters** are shown as capital and small together (**Аа**) with the sound in the transliteration and a
  gloss naming an English sound ("v (looks like B)"). The audio does not read the letter's name: a new `say`
  field on items speaks the sound in a syllable (**Бб** → *ба*), so the listening exercises ask for the sound.
- **The first alphabet unit reads only its own letters**: every reading word and every line of its story uses
  the twenty letters taught (a test checks this).
- **Greetings** use letters not taught yet (й, ы, я, ч). The transliteration carries the learner, and the note
  says so; Persian does the same in its first unit.
- **Audio:** all 99 lines rendered in scratch in 10 s (Piper, denis for male and narrator lines, irina for
  female lines). A Whisper (small) round-trip: 42 of 63 lesson words and story lines came back exactly; the
  misses are mostly single words under a second (Whisper guesses wildly on clips that short; the clips
  themselves are normal length) and names (*Дми́трий* → "Нитей", *А́нна* → "Ханна"). Whole sentences
  round-trip well. This is no substitute for a listen: samples are in the notes folder (`ru-voices/`).

## Reused as is

| Machinery | For Russian |
| --- | --- |
| Course loader, Path road, lessons, Fast track, test-out, checkpoint quiz | Unchanged; the course appears in the selector and on the Path once its YAML is there. |
| Exercise generator (choose, listen, order, match, type transliteration) | Unchanged. Script lessons check the sound without transliteration, as in Persian. |
| Script display setting (script · both · transliteration) | The transliteration toggle Russian needs already exists (Settings → Script). |
| Story reader (Play all, shadowing, glosses), dialogue voices | Unchanged; female speakers use the extra voice like German's kerstin. |
| Talk role-plays and the ChatGPT prompt | Unchanged; the scenario `instructions` keep the tutor inside the letters and words the learner knows. |
| Review, STAGE card stages, Stats | Course cards carry `course:ru-en-a1` and work as for Persian (not yet checked on Stats screens). |
| Grammar Lab (discover → rule → practice) | Needs `grammar/ru-en-a1.yaml`; the typed-answer checks need the Cyrillic tolerance below. |
| LOOK tap for meaning, ETYM origin panel | Needs a Russian index: `dictionary/build.py` `SOURCES` has only `de`. Add kaikki.org's Russian extract (English Wiktionary, CC BY-SA), strip stress marks from the tapped word before lookup, and show the stressed headword from Wiktionary in the popover. Check the download size first (German was 99 MB → a 43 MB index). |

## New for Russian

- **Stress marks in text and audio.** Authoring rule: a combining acute (U+0301) after the stressed vowel of
  every word of two or more syllables; none on one-syllable words; none with ё (always stressed). Piper reads
  the mark; answer checks ignore it (`normSentence`, `normalize_tr`). A test enforces the rule on every lesson
  item, story line and role-play phrase. *Not built:* a setting to hide the marks for reading practice later
  on (strip U+0301 at display time in `Target` and `ItemText`).
- **Transliteration.** A learner's BGN/PCGN, letter by letter, with the stress as an accent (*molokó*,
  *zdrávstvuyte*). Where speech differs from the letters (reduced vowels, silent в, voiceless finals) an item
  note gives the pronunciation (*said malakó*). Typed transliteration answers ignore accents.
- **Cyrillic typing and tolerance.** Today learners type only transliteration (in lessons) or free text
  (Talk). From the alphabet III unit on, add a "type it in Russian" exercise: accept answers that differ only
  in case, punctuation, stress marks and ё/е, and accept transliteration as an alternative where the item has
  one. Learners use the phone's Russian keyboard (Gboard: add Russian); a small on-screen phonetic keyboard for
  desktops is optional and can wait.
- **Letter audio.** `say` on course items (above), used by the lesson player, the lesson sheet and every
  exercise's play button.
- **Russian look** (built as option A, below) and Cyrillic weights for the fonts (Inter 600 and Literata 600
  Cyrillic added).

## Voices

All four Russian Piper voices were downloaded to the worktree's scratch data, not into `.lingua-agent`.

| Voice | Sex | Licence (model card) | Notes |
| --- | --- | --- | --- |
| `ru_RU-denis-medium` | male | CC0 (OHF voice-datasets) | Clear, even; **proposed default** (now `DEFAULT_VOICES["ru"]`). |
| `ru_RU-dmitri-medium` | male | CC0 (OHF voice-datasets) | Also clear; a second male voice for dialogues and Hören-style clips later. |
| `ru_RU-irina-medium` | female | "Unknown" (dataset from RHVoice) | The only female Russian Piper voice; **proposed female extra voice** (`EXTRA_VOICES["ru"]`), for Arash's own use until he decides. Without it, female lines use denis at a raised pitch. |
| `ru_RU-ruslan-medium` | male | CC BY-NC-SA 4.0 (RUSLAN corpus) | Non-commercial and share-alike: left out. |

Each voice is 63 MB and renders a line in about 0.1–0.5 s on the XPS. Whisper (small) understood the same test
sentence from all three. The previous default was irina; the code default is now denis (CC0), and irina is
installed by `lingua-agent voices download ru --listening`.

## Russian look

Built as option A so the course doesn't fall back to the Persian carpet and Persian treats; the alternatives
are a token swap (as for German's B and C).

- **A · Вышивка (built, default).** Linen canvas `#efe6d8` with embroidery red `#a3201f` buttons and an ochre
  road `#9a6a12` (a Khokhloma gold); dark mode is warm black lacquer `#1c1210` with light red `#f08a7e`. Border:
  an original cross-stitch tile (`components/Vyshivka.tsx`): a stepped red diamond with a black diamond and a
  red heart inside, black stitches at the seams; every cell is one cross, on the shared 48 × 72 tile. Treats
  after each unit: **блины́**, **самова́р**, **пря́ник**, **матрёшка** (`components/RussianTreats.tsx`, original
  flat drawings). All text pairs pass AA (white on red 7.5:1, ink-3 on canvas ≥ 6:1).
- **B · Хохлома́.** Gold-cream canvas, cinnabar red buttons, black and gold border of berries and curling
  leaves, as on the painted wooden bowls. Warmer and more ornate than A.
- **C · Гжель.** White porcelain with cobalt flowers. Beautiful but too close to German's Berliner Blau: two
  courses would look alike.
- **Souvenirs for later units** (to reach eight, like German): tea in a **подстака́нник** (the metal glass
  holder from train journeys), **пельме́ни**, **ва́ленки** (felt boots), **су́шки** on a string. No flags, state
  symbols, real buildings or brands.

## Sources and licences

Original dialogues, stories and notes only; no Pimsleur, Assimil, Glossika, FME or textbook text. For the
Library later: Leo Tolstoy's *Новая азбука* and *Русские книги для чтения* (1872–1875, public domain) have
very short graded stories written for children learning to read; add stress marks and record the edition and
changes in `source` as the German Library does. Wiktionary data (LOOK) is CC BY-SA with attribution.

## Build order after approval

1. **Review the two units** (Russian idiom, stresses, the transliteration scheme, the notes). Approval is by
   hand: `review: approved`.
2. **Units 3–5** (alphabet II, who's who, alphabet III), with the type-in-Russian exercise and its tolerance
   arriving with alphabet III.
3. **LOOK for Russian** (kaikki index, stress-insensitive lookup) and a first Grammar Lab topic (gender).
4. **Units 6–12** and the grammar topics they carry; a stress-mark display setting once learners read
   unmarked text (A2).
5. **Library**: two or three Tolstoy *азбука* stories with stresses and audio.

Each slice: scratch `LINGUA_DATA_DIR`, pytest and Ruff, web build and lint; Arash approves the live install
(voices, index) and restart separately.

## Open decisions for Arash

1. **Scope and level target.** A1 in 12 units as above, then A2 as a second course stage? Or a shorter A1
   (8 units) and an earlier start on A2?
2. **Order.** Alphabet units interleaved with themes (as above) or all three alphabet units first?
3. **Transliteration scheme.** Letter-by-letter BGN/PCGN with stress accents and pronunciation notes (built),
   or a pronunciation respelling (*malakó*, *zdrástvuyti*) that is easier to say but disagrees with the
   letters? ISO 9 (*č, š, ž*) is precise but hard to type.
4. **Look.** A · Вышивка (built), B · Хохлома́, or C · Гжель; and the four extra souvenirs.
5. **Female voice.** Use irina (licence of its dataset unknown) for female lines, or stay with denis pitched up
   until a clearly licensed female voice exists?
6. **Stress marks later.** Keep them on for the whole course (proposed) and offer a "hide stress marks" setting
   from A2, or start fading them earlier?
