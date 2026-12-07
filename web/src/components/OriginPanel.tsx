// The Origin panel (ETYM): where a word comes from and what it is made of, opened from the reading-help popover
// ("Origin") or from a root in the Lab's Wortfamilien. A side panel in landscape, a bottom sheet in portrait,
// like the phrase explainer. Everything but the story comes from the local Wiktionary index and the app's own
// affix table; family words are buttons that open their own origin (with Back).

import { useState, type ReactNode } from 'react'
import { ArrowLeft, BookOpenText, ExternalLink, Sparkles, X } from 'lucide-react'
import { lookApi, type FamilyWord, type Origin, type OriginGroup, type OriginSource, type WordPart, type WordStory } from '../lib/look-api'
import { errorMessage, useAsync } from '../lib/hooks'
import { PlayButton } from './PlayButton'
import { IconButton } from './ui'
import { useOnline } from '../lib/net'

export interface OriginTarget { word: string; pos: string }

const GROUP_TONE: Record<OriginGroup, string> = {
  germanic: 'bg-accent-soft text-accent',
  latin: 'bg-danger-soft text-ink',
  french: 'bg-danger-soft text-ink',
  greek: 'bg-danger-soft text-ink',
  english: 'bg-surface-2 text-ink-2',
  formed: 'bg-surface-2 text-ink-2',
  other: 'bg-surface-2 text-ink-2',
}
const GROUP_NAME: Record<OriginGroup, string> = {
  germanic: 'Germanic', latin: 'Latin', french: 'French', greek: 'Greek', english: 'English', formed: 'Made in German', other: 'Borrowed',
}
const POS_GROUPS: { label: string; test: (f: FamilyWord) => boolean }[] = [
  { label: 'Verbs', test: (f) => f.pos === 'verb' },
  { label: 'Nouns', test: (f) => f.pos === 'noun' },
  { label: 'Adjectives and more', test: (f) => f.pos !== 'verb' && f.pos !== 'noun' },
]

const cache = new Map<string, Origin>()

export function OriginPanel({ start, lang, support, onClose }: {
  start: OriginTarget
  lang: string
  support: string
  onClose: () => void
}) {
  const [trail, setTrail] = useState<OriginTarget[]>([start])
  const cur = trail[trail.length - 1]
  const key = `${lang}|${cur.word}|${cur.pos}`
  const res = useAsync(key, async () => {
    const hit = cache.get(key)
    if (hit) return hit
    const r = await lookApi.origin(lang, cur.word, cur.pos, support)
    cache.set(key, r)
    return r
  })
  const o = res.data
  const go = (f: FamilyWord) => setTrail([...trail, { word: f.word, pos: f.pos }])

  return (
    <aside
      data-reading-help
      aria-label={`Origin of ${cur.word}`}
      className={'anim-in fixed inset-x-0 bottom-0 z-[66] flex max-h-[70dvh] flex-col rounded-t-3xl border-t border-line bg-surface text-ink shadow-2xl '
        + 'md:landscape:inset-x-auto md:landscape:end-0 md:landscape:top-0 md:landscape:max-h-none md:landscape:w-[26rem] '
        + 'md:landscape:rounded-none md:landscape:border-s md:landscape:border-t-0'}
    >
      <header className="pt-safe flex shrink-0 items-start gap-1 border-b border-line px-3 py-2">
        {trail.length > 1 && (
          <IconButton label="Back" size="sm" onClick={() => setTrail(trail.slice(0, -1))}><ArrowLeft size={16} /></IconButton>
        )}
        <div className="min-w-0 flex-1 px-1 py-1.5">
          <p className="text-[12px] uppercase tracking-[0.08em] text-ink-3">Origin</p>
          <p className="text-[1.1rem] font-semibold leading-snug">
            <span lang={lang}>{cur.word}</span>
            {o?.gloss && <span className="ms-2 text-[13px] font-normal text-ink-3">{o.gloss}</span>}
          </p>
        </div>
        <PlayButton text={cur.word} lang={lang} size="sm" />
        <IconButton label="Close origin" size="sm" onClick={onClose}><X size={16} /></IconButton>
      </header>
      <div className="pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-[14.5px] leading-relaxed">
        {res.loading && <p className="text-ink-3" role="status">Looking up the origin…</p>}
        {res.error && <p className="text-danger">{res.error}</p>}
        {o && !o.available && (
          <p className="text-ink-2">
            Origins need a newer dictionary index. On the server, run{' '}
            <code className="rounded bg-surface-2 px-1 text-[13px]">lingua-agent download dictionaries --lang {lang}</code> once.
          </p>
        )}
        {o && o.available && <OriginBody key={key} o={o} lang={lang} support={support} onWord={go} />}
      </div>
    </aside>
  )
}

function OriginBody({ o, lang, support, onWord }: { o: Origin; lang: string; support: string; onWord: (f: FamilyWord) => void }) {
  return (
    <div className="space-y-4">
      {!o.found && <p className="text-ink-2">Wiktionary has no etymology for „<span lang={lang}>{o.word}</span>“ yet.</p>}
      {(o.source || o.root_source) && (
        <div className="flex flex-wrap items-center gap-2">
          {o.source && <SourceChip s={o.source} />}
          {o.root && o.root_source && (!o.source || o.source.group === 'formed') && (
            <span className="text-[13px] text-ink-2">
              root <span lang={lang} className="font-medium text-ink">{o.root}</span>: <SourceChip s={o.root_source} small />
            </span>
          )}
        </div>
      )}

      {o.parts.length > 0 && (
        <Block title="Made of">
          <p className="mb-2 flex flex-wrap items-center gap-1 text-[1.05rem]" lang={lang}>
            {o.parts.map((p, i) => (
              <span key={i} className="contents">
                {i > 0 && <span className="text-ink-3">+</span>}
                <span className={`rounded-lg px-2 py-0.5 font-medium ${p.kind === 'root' ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-ink'}`}>{p.text}</span>
              </span>
            ))}
          </p>
          <ul className="space-y-2">
            {o.parts.map((p, i) => <PartRow key={i} p={p} lang={lang} />)}
          </ul>
          {o.parts_guessed && <p className="mt-1 text-[12px] text-ink-3">Split by the app's affix table: Wiktionary gives no analysis for this word.</p>}
          {o.base && <p className="mt-1 text-[13px] text-ink-2">Made from <span lang={lang} className="font-medium text-ink">{o.base}</span>, which goes back to <span lang={lang} className="font-medium text-ink">{o.root}</span>.</p>}
        </Block>
      )}

      {o.english.length > 0 && (
        <Block title="English relatives">
          <p>
            Compare English {o.english.map((e, i) => <span key={e}>{i > 0 && ', '}<i>{e}</i></span>)}
            {o.english_of && o.english_of !== o.word && <span className="text-ink-3"> (through the root <span lang={lang}>{o.english_of}</span>)</span>}.
          </p>
        </Block>
      )}

      {o.text && (
        <Block title="Etymology · Wiktionary">
          {o.text.split('\n').map((line, i) => <p key={i} className="text-[13.5px] text-ink-2">{line}</p>)}
          {o.pie_root && <p className="mt-1 text-[12.5px] text-ink-3">Reconstructed Indo-European root: {o.pie_root} (the * marks a form no text records)</p>}
        </Block>
      )}

      {o.family.length > 0 && (
        <Block title={`Family${o.root ? ` of ${o.root}` : ''}`}>
          {POS_GROUPS.map((g) => {
            const words = o.family.filter(g.test)
            if (!words.length) return null
            return (
              <div key={g.label} className="mt-1.5">
                <p className="text-[12px] text-ink-3">{g.label}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {words.map((f) => (
                    <button key={`${f.word}|${f.pos}`} type="button" onClick={() => onWord(f)} title={f.gloss}
                      className="rounded-full border border-line-strong bg-surface px-2.5 py-1 text-[13.5px] text-ink hover:bg-surface-2">
                      <span lang={lang}>{f.article ? `${f.article} ` : ''}{f.word}</span>
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          <p className="mt-1.5 text-[12px] text-ink-3">Tap a word for its own origin. Gathered from Wiktionary's word lists, so rare words turn up too.</p>
        </Block>
      )}

      {(o.story || o.story_cached) && o.found && <StoryBlock o={o} lang={lang} support={support} />}

      <Block title="Read more">
        <ul className="space-y-1">
          {o.links.map((l) => (
            <li key={l.url}>
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
                {l.label} <ExternalLink size={13} aria-hidden />
              </a>
              {l.note && <span className="ms-1.5 text-[12.5px] text-ink-3">{l.note}</span>}
            </li>
          ))}
        </ul>
      </Block>

      <p className="border-t border-line pt-2 text-[10.5px] leading-tight text-ink-3">{o.attribution}<br />{o.affix_note}</p>
    </div>
  )
}

function SourceChip({ s, small }: { s: OriginSource; small?: boolean }) {
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${small ? '' : 'text-[13.5px]'}`}>
      <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${GROUP_TONE[s.group]}`}>{GROUP_NAME[s.group]}</span>
      {!small && <span className="text-ink-2">{s.label}</span>}
      {s.further && <span className="text-[12.5px] text-ink-3">· earlier from {s.further}</span>}
    </span>
  )
}

function PartRow({ p, lang }: { p: WordPart; lang: string }) {
  const kind = p.kind === 'prefix'
    ? `prefix${p.separable === true ? ' · separable' : p.separable === false ? ' · inseparable' : p.separable === 'both' ? ' · separable or not' : ''}`
    : p.kind
  return (
    <li className="text-[14px] leading-snug">
      <span lang={lang} className="font-semibold">{p.text}</span>
      <span className="ms-1.5 text-[12px] text-ink-3">{kind}</span>
      {p.meaning && <span className="ms-1.5 text-ink-2">“{p.meaning}”</span>}
      {p.does && <span className="block text-[13px] text-ink-2">{p.does}</span>}
      {p.makes && <span className="block text-[12.5px] text-ink-3">makes: {p.makes}</span>}
      {p.english && <span className="block text-[12.5px] text-ink-3">compare English {p.english}</span>}
    </li>
  )
}

function StoryBlock({ o, lang, support }: { o: Origin; lang: string; support: string }) {
  const [story, setStory] = useState<WordStory | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const saved = useAsync(o.story_cached ? `story|${lang}|${o.word}|${o.pos}` : null, () => lookApi.savedStory(lang, o.word, o.pos, support))
  const shown = story ?? saved.data ?? null
  const online = useOnline()
  const ask = async () => {
    setBusy(true); setErr(null)
    try { setStory(await lookApi.story({ lang, support, word: o.word, pos: o.pos, gloss: o.gloss })) } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Block title="The story">
      {!shown && o.story && !online && <p className="text-[13.5px] text-ink-3">Tell me the story needs a connection.</p>}
      {!shown && o.story && online && (
        <button type="button" disabled={busy} onClick={ask}
          className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-[14px] font-medium text-accent disabled:opacity-60">
          <Sparkles size={15} aria-hidden /> {busy ? 'Asking ChatGPT… (10–30 s)' : 'Tell me the story'}
        </button>
      )}
      {err && <p className="text-[13.5px] text-danger">{err}</p>}
      {shown && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 font-semibold"><BookOpenText size={15} aria-hidden /> {shown.title}</p>
          {shown.story.split(/\n+/).map((para, i) => <p key={i}>{para}</p>)}
          {shown.words.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13.5px]">
              {shown.words.map((w) => (
                <div key={w.word} className="contents"><dt lang={lang} className="font-medium">{w.word}</dt><dd className="text-ink-2">{w.note}</dd></div>
              ))}
            </dl>
          )}
          {shown.hook && <p className="rounded-xl bg-surface-2 px-3 py-2 text-[14px]">{shown.hook}</p>}
          <p className="text-[11.5px] text-ink-3">
            {shown.sources_note} · {shown.provider}{shown.model ? ` · ${shown.model}` : ''}{shown.cached ? ' · saved story' : ` · ${shown.latency_seconds} s`} · may be wrong: check the etymology above
          </p>
        </div>
      )}
    </Block>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-[12px] font-medium uppercase tracking-[0.08em] text-ink-3">{title}</h3>
      {children}
    </section>
  )
}
