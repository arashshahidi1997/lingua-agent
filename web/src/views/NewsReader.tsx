import { useState } from 'react'
import { Check, ExternalLink, RefreshCw, X } from 'lucide-react'
import { newsApi, DW_SHOW_URL, type Cloze, type Drill, type Episode, type Question, type Reading } from '../lib/news-api'
import { errorMessage, useAsync } from '../lib/hooks'
import { useNav } from '../state/nav'
import { Button, ErrorNote, IconButton, Loading, Screen, SectionLabel, Spinner, inputCls } from '../components/ui'
import { useOnline } from '../lib/net'

const linkCls = 'inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent underline underline-offset-4'

function DwLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={linkCls}>{children} <ExternalLink size={14} aria-hidden /></a>
}

/** The newest DW "Langsam gesprochene Nachrichten": audio from DW, the text you paste, a drill (owner only). */
export default function NewsReader() {
  const nav = useNav()
  const [refresh, setRefresh] = useState(0)
  const status = useAsync('news-status', () => newsApi.status())
  const latest = useAsync(status.data?.available ? `news-latest|${refresh}` : null, () => newsApi.latest(refresh > 0))
  const ep = latest.data?.episode
  const state = useAsync(ep ? `news-ep|${ep.id}` : null, () => newsApi.episode(ep!.id))

  return (
    <Screen
      title="Langsam gesprochene Nachrichten"
      onBack={nav.close}
      actions={status.data?.available && (
        <IconButton label="Check for a newer episode" onClick={() => setRefresh((n) => n + 1)}><RefreshCw size={18} /></IconButton>
      )}
    >
      <div className="mx-auto w-full max-w-2xl px-4 pb-20 pt-6">
        {(!status.data && !status.error) && <Loading />}
        <ErrorNote error={status.error} onRetry={status.reload} />
        {status.data && !status.data.available && (
          <p className="text-[15px] text-ink-2">Open the news on DW: <DwLink href={DW_SHOW_URL}>Langsam gesprochene Nachrichten</DwLink></p>
        )}
        {status.data?.available && !latest.data && !latest.error && <Loading label="Checking DW’s feed" />}
        {latest.error && (
          <div className="space-y-2">
            <ErrorNote error={latest.error} onRetry={latest.reload} />
            <DwLink href={DW_SHOW_URL}>Open the news on DW</DwLink>
          </div>
        )}
        {ep && (
          <article className="space-y-8">
            <EpisodeHeader episode={ep} note={latest.data?.stale ? latest.data.note : ''} />
            {!state.data && !state.error && <Loading />}
            <ErrorNote error={state.error} onRetry={state.reload} />
            {state.data && (
              <EpisodeBody
                key={ep.id}
                episode={ep}
                reading={state.data.reading}
                drill={state.data.drill}
                canDrill={!!status.data?.drill}
                onDrill={() => nav.bumpData()}
              />
            )}
          </article>
        )}
      </div>
    </Screen>
  )
}

function EpisodeHeader({ episode, note }: { episode: Episode; note: string }) {
  const date = new Date(episode.published).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <header>
      <p className="text-[13px] uppercase tracking-[0.08em] text-ink-3">DW · {date}{episode.duration ? ` · ${episode.duration}` : ''}</p>
      <h1 className="mt-1 text-[1.5rem] font-semibold leading-tight tracking-tight" lang="de">{episode.title}</h1>
      {note && <p className="mt-2 text-sm text-ink-2">{note}</p>}
      {episode.audio_url && (
        // Played straight from DW, like a podcast app; lingua doesn't keep a copy.
        <audio className="mt-4 w-full" controls preload="none" src={episode.audio_url}>
          <a href={episode.audio_url}>Listen on DW</a>
        </audio>
      )}
      <div className="mt-1"><DwLink href={episode.page_url}>Text and audio on DW</DwLink></div>
    </header>
  )
}

function EpisodeBody({ episode, reading: initial, drill: initialDrill, canDrill, onDrill }: {
  episode: Episode; reading: Reading | null; drill: Drill | null; canDrill: boolean; onDrill: () => void
}) {
  const [reading, setReading] = useState(initial)
  const [editing, setEditing] = useState(!initial)
  const [drill, setDrill] = useState(initialDrill)

  return (
    <>
      {editing
        ? <PasteText episode={episode} initial={reading?.paragraphs.join('\n\n') ?? ''}
            onSaved={(r) => { setReading(r); setEditing(false) }} onCancel={reading ? () => setEditing(false) : undefined} />
        : reading && (
          <section>
            <div className="mb-2 flex items-center justify-between gap-4">
              <SectionLabel className="mb-0">Text</SectionLabel>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Replace text</Button>
            </div>
            <p className="mb-3 text-sm text-ink-3">Tap a word for its meaning.</p>
            <div className="space-y-4 font-serif text-[1.125rem] leading-relaxed" lang="de">
              {reading.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
            </div>
          </section>
        )}
      {reading && !editing && (
        drill
          ? <DrillView drill={drill} />
          : canDrill
            ? <BuildDrill episodeId={episode.id} onBuilt={(d) => { setDrill(d); onDrill() }} />
            : <p className="text-sm text-ink-3">A drill from this text needs ChatGPT through Codex on this computer.</p>
      )}
    </>
  )
}

function PasteText({ episode, initial, onSaved, onCancel }: {
  episode: Episode; initial: string; onSaved: (r: Reading) => void; onCancel?: () => void
}) {
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const save = async () => {
    setBusy(true)
    setError(undefined)
    try { onSaved(await newsApi.saveText(episode.id, text)) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <section className="space-y-3">
      <SectionLabel>Text</SectionLabel>
      <p className="text-[15px] text-ink-2">
        DW doesn’t allow apps to copy its pages automatically, so bring the text over yourself: open the episode on DW,
        select the news text, copy it and paste it here. It stays on this computer, for your study only.
      </p>
      <DwLink href={episode.page_url}>Open the episode on DW</DwLink>
      <textarea
        lang="de"
        className={`${inputCls} min-h-48 font-serif`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste the news text here"
        aria-label="News text"
      />
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Button onClick={() => void save()} disabled={busy || text.trim().length === 0}>{busy ? 'Saving…' : 'Read it'}</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </section>
  )
}

function BuildDrill({ episodeId, onBuilt }: { episodeId: string; onBuilt: (d: Drill) => void }) {
  const online = useOnline()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const build = async () => {
    setBusy(true)
    setError(undefined)
    try { onBuilt(await newsApi.drill(episodeId)) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <h2 className="text-lg font-semibold">Drill</h2>
      <p className="mt-1 text-sm text-ink-2">
        ChatGPT picks 8–12 new words (they go into Review), writes a few questions and some gap sentences. About 20 seconds.
      </p>
      <div className="mt-3 flex items-center gap-3">
        <Button onClick={() => void build()} disabled={busy || !online}>{busy ? 'Building…' : 'Build the drill'}</Button>
        {!online && <span className="text-sm text-ink-3">Needs a connection</span>}
        {busy && <Spinner label="Building the drill" />}
      </div>
      <div className="mt-2"><ErrorNote error={error} /></div>
    </section>
  )
}

function DrillView({ drill }: { drill: Drill }) {
  const added = drill.cards.filter((c) => c.created).length
  return (
    <>
      <section>
        <SectionLabel>New words · {drill.words.length}</SectionLabel>
        <p className="mb-2 text-sm text-ink-3">
          {added > 0 ? `${added} added to Review` : 'Already in Review'}{added && added < drill.cards.length ? `, ${drill.cards.length - added} were there already` : ''}.
        </p>
        <ul className="divide-y divide-line border-t border-line">
          {drill.words.map((w) => (
            <li key={w.lemma} className="py-3">
              <p><span lang="de" className="font-medium">{w.lemma}</span> <span className="text-ink-2">· {w.meaning}</span></p>
              <p className="mt-1 text-sm text-ink-3" lang="de">{w.sentence}</p>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <SectionLabel>Questions</SectionLabel>
        <ol className="space-y-5">{drill.questions.map((q, i) => <QuestionItem key={i} q={q} />)}</ol>
      </section>
      <section>
        <SectionLabel>Gaps</SectionLabel>
        <ol className="space-y-5">{drill.cloze.map((c, i) => <ClozeItem key={i} c={c} />)}</ol>
      </section>
      <p className="text-xs text-ink-3">
        {drill.provider}{drill.model ? ` · ${drill.model}` : ''}{drill.latency_seconds ? ` · ${drill.latency_seconds} s` : ''} · may contain mistakes
      </p>
    </>
  )
}

function QuestionItem({ q }: { q: Question }) {
  const [picked, setPicked] = useState<number | null>(null)
  return (
    <li>
      <p className="font-medium" lang="de">{q.question}</p>
      <div className="mt-2 grid gap-2">
        {q.options.map((o, i) => {
          const shown = picked !== null && (i === q.answer || i === picked)
          const right = i === q.answer
          return (
            <button
              key={i}
              type="button"
              lang="de"
              disabled={picked !== null}
              onClick={() => setPicked(i)}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-[15px] ${
                shown ? (right ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2 text-ink-3 line-through') : 'border-line bg-surface hover:bg-hover'
              }`}
            >
              {o}
              {shown && (right ? <Check size={16} aria-label="right" /> : <X size={16} aria-label="wrong" />)}
            </button>
          )
        })}
      </div>
      {picked !== null && q.evidence && <p className="mt-2 text-sm text-ink-2"><span className="text-ink-3">In the text: </span><span lang="de">{q.evidence}</span></p>}
    </li>
  )
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/[.,!?;:]$/, '').toLocaleLowerCase('de')

function ClozeItem({ c }: { c: Cloze }) {
  const [value, setValue] = useState('')
  const [checked, setChecked] = useState(false)
  const [before, after] = c.sentence.split('___')
  const ok = norm(value) === norm(c.answer)
  return (
    <li>
      <form onSubmit={(e) => { e.preventDefault(); setChecked(true) }}>
        <p className="font-serif text-[1.0625rem] leading-loose" lang="de">
          {before}
          <input
            className={`${inputCls} mx-1 inline-block w-40! py-1! align-baseline font-sans`}
            value={value}
            onChange={(e) => { setValue(e.target.value); setChecked(false) }}
            aria-label={`Gap: ${c.hint}`}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {after}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" type="submit" disabled={!value.trim()}>Check</Button>
          <span className="text-sm text-ink-3">{c.hint}</span>
        </div>
      </form>
      {checked && (
        <p className={`mt-1 text-sm ${ok ? 'text-accent' : 'text-ink-2'}`} role="status">
          {ok ? 'Right.' : <>Answer: <span lang="de" className="font-medium">{c.answer}</span></>}
        </p>
      )}
    </li>
  )
}
