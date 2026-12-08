// Reading help, for any target-language text in the app (stories, exam passages, cloze, grammar examples):
//  - tap a word (touch) or rest the mouse on it → a popover with its dictionary entry (local Wiktionary
//    index: lemma, part of speech, gender/plural, IPA, English senses) and the Piper audio button;
//  - select a phrase → "Explain" → a side panel (bottom sheet in portrait) with ChatGPT's breakdown;
//  - either can go into Review, by an "Add" button or by itself (Settings → Reading help).
// It works on the rendered page: any element with lang="<target>" takes part, so readers need no changes.
// Buttons, links, form controls, labels and anything under [data-lookup="off"] (e.g. a timed exam run)
// are left alone. Overlays are position: fixed, so the text never moves.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { BookPlus, Check, Sparkles, Sprout, Undo2, X } from 'lucide-react'
import { cardMeaning, cardText, lookApi, type CardResult, type DictEntry, type Explanation, type LookupResult } from '../lib/look-api'
import { errorMessage, useAsync } from '../lib/hooks'
import { useSettings } from '../state/settings'
import { PlayButton } from './PlayButton'
import { OriginPanel, type OriginTarget } from './OriginPanel'
import { IconButton } from './ui'
import { useOnline } from '../lib/net'

const SKIP = 'button, a, input, textarea, select, label, summary, [role="button"], [role="switch"], [role="radio"], '
  + '[role="checkbox"], [contenteditable="true"], [contenteditable=""], [data-lookup="off"], [data-reading-help]'
const WORD_CHAR = /[\p{L}\p{M}\p{N}'’-]/u
const HOVER_MS = 380
const HIGHLIGHT = 'lingua-look'

interface Spot { word: string; context: string; rect: DOMRect; range: Range }
interface Look extends Spot { mode: 'hover' | 'pin'; id: number }
interface Chip { text: string; context: string; rect: DOMRect; single: boolean }
interface Panel { phrase: string; context: string; id: number }

function langOk(el: Element | null, lang: string): boolean {
  const code = el?.closest('[lang]')?.getAttribute('lang')?.toLowerCase()
  return !!code && (code === lang || code.startsWith(`${lang}-`))
}

function eligible(el: Element | null, lang: string): boolean {
  return !!el && !el.closest(SKIP) && langOk(el, lang)
}

function caretAt(x: number, y: number): { node: Text; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y)
    if (p && p.offsetNode.nodeType === Node.TEXT_NODE) return { node: p.offsetNode as Text, offset: p.offset }
  } else if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(x, y)
    if (r && r.startContainer.nodeType === Node.TEXT_NODE) return { node: r.startContainer as Text, offset: r.startOffset }
  }
  return null
}

/** The target-language text of the block around `node`, and where `node` + `offset` falls in it. */
function blockText(node: Node, offset: number, lang: string): { text: string; at: number } {
  const start = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element)
  const block = start?.closest('p, li, blockquote, h1, h2, h3, h4, dd, td, legend, figcaption') ?? start?.closest('[lang]')
  if (!block) return { text: node.textContent ?? '', at: offset }
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  let text = ''
  let at = -1
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n === node) at = text.length + offset
    if (langOk(n.parentElement, lang)) text += n.textContent ?? ''
    else if (text && !text.endsWith(' ')) text += ' '
  }
  return { text, at: at < 0 ? 0 : at }
}

/** The sentence of `text` around position `at` (at most 600 characters). */
function sentenceAround(text: string, at: number, end = at): string {
  const stop = /[.!?…]/
  let s = at
  while (s > 0 && !(stop.test(text[s - 1]) && /\s/.test(text[s] ?? ' '))) s--
  let e = end
  while (e < text.length && !(stop.test(text[e]) && /\s|$/.test(text[e + 1] ?? ''))) e++
  return text.slice(s, e + 1).replace(/\s+/g, ' ').trim().slice(0, 600)
}

function spotAt(x: number, y: number, lang: string): Spot | null {
  const caret = caretAt(x, y)
  if (!caret || !eligible(caret.node.parentElement, lang)) return null
  const data = caret.node.data
  let s = caret.offset
  let e = caret.offset
  while (s > 0 && WORD_CHAR.test(data[s - 1])) s--
  while (e < data.length && WORD_CHAR.test(data[e])) e++
  while (s < e && /['’-]/.test(data[s])) s++
  while (e > s && /['’-]/.test(data[e - 1])) e--
  const word = data.slice(s, e)
  if (!/\p{L}/u.test(word)) return null
  const range = document.createRange()
  range.setStart(caret.node, s)
  range.setEnd(caret.node, e)
  const rect = range.getBoundingClientRect()
  // The caret API snaps to the nearest text, also from blank space beside a line: only take real hits.
  if (x < rect.left - 3 || x > rect.right + 3 || y < rect.top - 3 || y > rect.bottom + 3) return null
  const { text, at } = blockText(caret.node, s, lang)
  return { word, context: sentenceAround(text, at), rect, range }
}

function highlight(range: Range | null) {
  const css = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS
  const H = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight
  if (!css?.highlights || !H) return
  if (range) css.highlights.set(HIGHLIGHT, new H(range))
  else css.highlights.delete(HIGHLIGHT)
}

/** Fixed position next to `rect`: below it, or above when there's more room there. */
function placeNear(rect: DOMRect, width: number): CSSProperties {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const w = Math.min(width, vw - 16)
  const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, vw - w - 8))
  const below = vh - rect.bottom
  if (below >= 330 || below >= rect.top) {
    return { left, width: w, top: rect.bottom + 6, maxHeight: below - 14 }
  }
  return { left, width: w, bottom: vh - rect.top + 6, maxHeight: rect.top - 14 }
}

export function ReadingHelp() {
  const { settings, pair } = useSettings()
  const lang = pair.target
  const status = useAsync(`look-status|${lang}`, () => lookApi.status(lang))
  const online = useOnline()
  const wordsOn = settings.lookWords && !!status.data?.dictionary
  const explainOn = settings.lookExplain && !!status.data?.explain && online
  const [look, setLook] = useState<Look | null>(null)
  const [chip, setChip] = useState<Chip | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [origin, setOrigin] = useState<(OriginTarget & { id: number }) | null>(null)
  const lookRef = useRef(look)
  useEffect(() => { lookRef.current = look })
  const overPop = useRef(false)
  const nextId = useRef(1)
  // overPop is reset on both: a popover that closes under the mouse never sends mouseleave.
  const close = useCallback(() => { overPop.current = false; setLook(null); highlight(null) }, [])
  const open = useCallback((spot: Spot, mode: Look['mode']) => {
    overPop.current = false
    highlight(spot.range)
    setLook({ ...spot, mode, id: nextId.current++ })
  }, [])

  // Tap / click a word.
  useEffect(() => {
    if (!wordsOn) return
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null
      if (t?.closest('[data-reading-help]')) return
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && sel.toString().trim()) return
      const spot = e.defaultPrevented ? null : spotAt(e.clientX, e.clientY, lang)
      if (spot) open(spot, 'pin')
      else if (lookRef.current) close()
    }
    document.addEventListener('click', onClick)
    // Turning the feature off (or switching course) clears the highlight; the popover isn't rendered then.
    return () => { document.removeEventListener('click', onClick); highlight(null) }
  }, [wordsOn, lang, open, close])

  // Rest the mouse on a word.
  useEffect(() => {
    if (!wordsOn) return
    let timer = 0
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons) return
      window.clearTimeout(timer)
      const { clientX: x, clientY: y } = e
      timer = window.setTimeout(() => {
        const cur = lookRef.current
        if (cur?.mode === 'pin' || overPop.current) return
        const spot = spotAt(x, y, lang)
        if (spot) {
          if (!cur || cur.word !== spot.word || cur.rect.top !== spot.rect.top || cur.rect.left !== spot.rect.left) open(spot, 'hover')
        } else if (cur) {
          close()
        }
      }, HOVER_MS)
    }
    document.addEventListener('pointermove', onMove, { passive: true })
    return () => { window.clearTimeout(timer); document.removeEventListener('pointermove', onMove) }
  }, [wordsOn, lang, open, close])

  // Select a phrase → a small chip under the selection (Android puts its own menu above it).
  useEffect(() => {
    if (!wordsOn && !explainOn) return
    let timer = 0
    const onChange = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const sel = window.getSelection()
        const text = sel?.toString().replace(/\s+/g, ' ').trim() ?? ''
        if (!sel || sel.isCollapsed || !text || text.length > 200 || sel.rangeCount === 0) { setChip(null); return }
        const range = sel.getRangeAt(0)
        const anchor = range.commonAncestorContainer
        const el = anchor.nodeType === Node.TEXT_NODE ? anchor.parentElement : anchor as Element
        if (!el || el.closest('input, textarea, [contenteditable="true"], [data-lookup="off"], [data-reading-help]')) { setChip(null); return }
        const startEl = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer as Element
        if (!langOk(startEl, lang)) { setChip(null); return }
        const single = !/\s/.test(text)
        if (!explainOn && !single) { setChip(null); return }
        const { text: block, at } = blockText(range.startContainer, range.startOffset, lang)
        const rects = range.getClientRects()
        const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect()
        setChip({ text, context: sentenceAround(block, at, at + text.length), rect, single })
      }, 300)
    }
    document.addEventListener('selectionchange', onChange)
    return () => { window.clearTimeout(timer); document.removeEventListener('selectionchange', onChange) }
  }, [wordsOn, explainOn, lang])

  // Scrolling, resizing or Escape closes the popover (the panel stays: it is meant to be read alongside).
  useEffect(() => {
    if (!look && !chip) return
    const onScroll = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('[data-reading-help]')) return
      close(); setChip(null)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); setChip(null) } }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
      document.removeEventListener('keydown', onKey)
    }
  }, [look, chip, close])

  useEffect(() => {
    if (!panel) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !lookRef.current) setPanel(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [panel])
  useEffect(() => {
    if (!origin) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !lookRef.current) setOrigin(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [origin])


  const explain = (phrase: string, context: string) => {
    close()
    setChip(null)
    window.getSelection()?.removeAllRanges()
    setOrigin(null)
    setPanel({ phrase, context, id: nextId.current++ })
  }

  return (
    <>
      {look && wordsOn && (
        <WordPopover
          key={look.id}
          look={look}
          lang={lang}
          support={pair.support}
          autoAdd={settings.lookAutoAdd && look.mode === 'pin'}
          canExplain={explainOn}
          onExplain={() => explain(look.word, look.context)}
          onOrigin={(e) => { close(); setPanel(null); setOrigin({ word: e.word, pos: e.pos, id: nextId.current++ }) }}
          onClose={close}
          onHover={(over) => {
            overPop.current = over
            if (!over && lookRef.current?.mode === 'hover') window.setTimeout(() => { if (!overPop.current && lookRef.current?.mode === 'hover') close() }, 500)
          }}
        />
      )}
      {chip && !look && (
        <div
          data-reading-help
          className="fixed z-[70] flex gap-1 rounded-full border border-line bg-surface p-1 shadow-lg"
          style={{ ...placeNear(chip.rect, chip.single && explainOn && wordsOn ? 220 : 120), width: 'auto', maxHeight: undefined, top: chip.rect.bottom + 10, bottom: undefined }}
          onPointerDown={(e) => e.preventDefault()}
        >
          {chip.single && wordsOn && (
            <ChipButton onClick={() => {
              const sel = window.getSelection()
              const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null
              sel?.removeAllRanges()
              setChip(null)
              if (range) open({ word: chip.text, context: chip.context, rect: chip.rect, range }, 'pin')
            }}>Look up</ChipButton>
          )}
          {explainOn && <ChipButton onClick={() => explain(chip.text, chip.context)}><Sparkles size={15} aria-hidden /> Explain</ChipButton>}
        </div>
      )}
      {panel && explainOn && (
        <ExplainPanel
          key={panel.id}
          panel={panel}
          lang={lang}
          support={pair.support}
          autoAdd={settings.lookAutoAdd}
          onClose={() => setPanel(null)}
        />
      )}
      {origin && wordsOn && (
        <OriginPanel key={origin.id} start={origin} lang={lang} support={pair.support} onClose={() => setOrigin(null)} />
      )}
    </>
  )
}

function ChipButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-accent hover:bg-accent-soft">
      {children}
    </button>
  )
}

// ---- cards -------------------------------------------------------------------------------------

type CardState = { phase: 'idle' } | { phase: 'busy' } | { phase: 'done'; card: CardResult } | { phase: 'error'; error: string }

function useCard() {
  const [state, setState] = useState<CardState>({ phase: 'idle' })
  const add = useCallback(async (body: Parameters<typeof lookApi.addCard>[0]) => {
    setState({ phase: 'busy' })
    try { setState({ phase: 'done', card: await lookApi.addCard(body) }) } catch (e) { setState({ phase: 'error', error: errorMessage(e) }) }
  }, [])
  const undo = useCallback(async (id: string) => {
    try { await lookApi.removeCard(id); setState({ phase: 'idle' }) } catch (e) { setState({ phase: 'error', error: errorMessage(e) }) }
  }, [])
  return { state, add, undo }
}

function CardControl({ state, onAdd, onUndo }: { state: CardState; onAdd: () => void; onUndo: (id: string) => void }) {
  if (state.phase === 'done') {
    return (
      <span className="inline-flex items-center gap-1 text-[13px] text-ink-2" role="status">
        <Check size={15} className="text-accent" aria-hidden />
        {state.card.created ? 'Added to Review' : 'In Review already'}
        {state.card.created && (
          <button type="button" onClick={() => onUndo(state.card.id)} className="ms-1 inline-flex items-center gap-1 rounded-full px-2 py-1 font-medium text-accent hover:bg-accent-soft">
            <Undo2 size={14} aria-hidden /> Undo
          </button>
        )}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={onAdd} disabled={state.phase === 'busy'}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-accent hover:bg-accent-soft disabled:opacity-50">
        <BookPlus size={16} aria-hidden /> Add to Review
      </button>
      {state.phase === 'error' && <span className="text-[12px] text-danger">{state.error}</span>}
    </span>
  )
}

// ---- word popover ------------------------------------------------------------------------------

const cache = new Map<string, LookupResult>()

function WordPopover({ look, lang, support, autoAdd, canExplain, onExplain, onOrigin, onClose, onHover }: {
  look: Look
  lang: string
  support: string
  autoAdd: boolean
  canExplain: boolean
  onExplain: () => void
  onOrigin: (entry: DictEntry) => void
  onClose: () => void
  onHover: (over: boolean) => void
}) {
  const key = `${lang}|${look.word}|${look.context}`
  const result = useAsync(key, async () => {
    const hit = cache.get(key)
    if (hit) return hit
    const r = await lookApi.word(lang, look.word, look.context)
    cache.set(key, r)
    return r
  })
  const [pick, setPick] = useState(0)
  const [more, setMore] = useState(false)
  const card = useCard()
  const entry: DictEntry | undefined = result.data?.entries[pick]
  const addBody = useMemo(() => entry && {
    kind: 'word' as const, lang, support, text: cardText(entry), meaning: cardMeaning(entry), sentence: look.context,
  }, [entry, lang, support, look.context])

  const autoDone = useRef(false)
  const { add } = card
  useEffect(() => {
    if (autoAdd && addBody && !autoDone.current) { autoDone.current = true; void add(addBody) }
  }, [autoAdd, addBody, add])

  const style = placeNear(look.rect, 340)
  return (
    <div
      data-reading-help
      role="dialog"
      aria-label={`Dictionary: ${look.word}`}
      className="anim-in fixed z-[70] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-xl"
      style={style}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2 pt-3">
        {result.loading && <p className="py-2 text-[14px] text-ink-3">Looking up „{look.word}“…</p>}
        {result.error && <p className="py-2 text-[14px] text-danger">{result.error}</p>}
        {result.data && result.data.entries.length === 0 && (
          <p className="py-2 text-[14px] text-ink-2">No dictionary entry for „{look.word}“.</p>
        )}
        {result.data && result.data.entries.length > 1 && (
          <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label="Entries">
            {result.data.entries.map((e, i) => (
              <button key={`${e.word}|${e.pos}`} type="button" role="tab" aria-selected={i === pick}
                onClick={() => { setPick(i); setMore(false) }}
                className={`rounded-full px-2.5 py-1 text-[12px] ${i === pick ? 'bg-accent-soft font-medium text-accent' : 'text-ink-3 hover:bg-surface-2'}`}>
                <span lang={lang}>{e.word}</span> · {e.pos_label}
              </button>
            ))}
          </div>
        )}
        {entry && <EntryView entry={entry} lang={lang} more={more} />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-line px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {addBody && <CardControl state={card.state} onAdd={() => void card.add(addBody)} onUndo={(id) => void card.undo(id)} />}
          {canExplain && (
            <button type="button" onClick={onExplain}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-accent hover:bg-accent-soft">
              <Sparkles size={15} aria-hidden /> Explain
            </button>
          )}
          {entry && (
            <button type="button" onClick={() => onOrigin(entry)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium text-accent hover:bg-accent-soft">
              <Sprout size={15} aria-hidden /> Origin
            </button>
          )}
        </div>
        <div className="flex items-center">
          {entry && (entry.senses.length > 3 || entry.senses.some((s) => s.example)) && (
            <button type="button" onClick={() => setMore(!more)} className="rounded-full px-2 py-1 text-[13px] text-ink-2 hover:bg-surface-2">
              {more ? 'Less' : 'More'}
            </button>
          )}
          <IconButton label="Close" size="sm" onClick={onClose}><X size={16} /></IconButton>
        </div>
      </div>
      {result.data?.attribution && <p className="px-4 pb-2 text-[10.5px] leading-tight text-ink-3">{result.data.attribution}</p>}
    </div>
  )
}

function EntryView({ entry, lang, more }: { entry: DictEntry; lang: string; more: boolean }) {
  const head = entry.article ? `${entry.article} ${entry.word}` : entry.word
  const x = entry.extra
  const aux = x.aux === 'sein' ? 'ist' : x.aux === 'haben' ? 'hat' : x.aux ? 'hat/ist' : null
  const parts = entry.pos === 'verb'
    ? [x.pres3, x.past, x.pp && (aux ? `${aux} ${x.pp}` : x.pp)].filter(Boolean).join(' · ')
    : entry.pos === 'noun'
      ? [entry.genitive && `${entry.gender === 'f' ? 'der' : 'des'} ${entry.genitive}`, entry.plural && `die ${entry.plural}`].filter(Boolean).join(' · ')
      : [x.comp, x.sup].filter(Boolean).join(' · ')
  const senses = more ? entry.senses : entry.senses.slice(0, 3)
  return (
    <div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[1.15rem] font-semibold leading-snug">
            <span lang={lang}>{head}</span>
            <span className="ms-2 text-[13px] font-normal text-ink-3">{entry.pos_label}{entry.gender && !entry.article ? ` · ${entry.gender}` : ''}</span>
          </p>
          {parts && <p lang={lang} className="text-[13px] text-ink-2">{parts}</p>}
          {entry.ipa && <p className="text-[13px] text-ink-3">{entry.ipa}</p>}
          {entry.form && (
            <p className="mt-0.5 text-[13px] text-ink-2">
              <span lang={lang}>{entry.form}</span>{' '}
              {entry.separable ? '(separable verb, prefix at the end)' : entry.form_note ? `= ${entry.form_note}` : '= a form of this word'}
            </p>
          )}
        </div>
        <PlayButton text={head} lang={lang} size="sm" />
      </div>
      <ol className="mt-2 space-y-1.5">
        {senses.map((s, i) => (
          <li key={i} className="text-[14.5px] leading-snug">
            <span className="me-1.5 text-ink-3">{i + 1}.</span>
            {s.labels.length > 0 && <span className="me-1 text-[12px] italic text-ink-3">({s.labels.join(', ').replace(/-/g, ' ')})</span>}
            {s.gloss}
            {more && s.example && (
              <span className="mt-0.5 block border-s-2 border-line ps-2 text-[13px] text-ink-2">
                <span lang={lang}>{s.example}</span>
                {s.example_en && <span className="block text-ink-3">{s.example_en}</span>}
              </span>
            )}
          </li>
        ))}
      </ol>
      {!more && entry.senses.length > 3 && <p className="mt-1 text-[12px] text-ink-3">{entry.senses.length - 3} more senses</p>}
    </div>
  )
}

// ---- phrase explainer --------------------------------------------------------------------------

const explained = new Map<string, Explanation>()

function ExplainPanel({ panel, lang, support, autoAdd, onClose }: {
  panel: Panel
  lang: string
  support: string
  autoAdd: boolean
  onClose: () => void
}) {
  const key = `${lang}|${support}|${panel.phrase}|${panel.context}`
  const res = useAsync(key, async () => {
    const hit = explained.get(key)
    if (hit) return hit
    const r = await lookApi.explain({ lang, support, phrase: panel.phrase, context: panel.context })
    explained.set(key, r)
    return r
  })
  const card = useCard()
  const x = res.data
  const addBody = useMemo(() => x && {
    kind: (/\s/.test(x.base_form || x.phrase) ? 'phrase' : 'word') as 'phrase' | 'word',
    lang, support, text: x.base_form || x.phrase, meaning: x.meaning.slice(0, 300), sentence: panel.context,
  }, [x, lang, support, panel.context])
  const autoDone = useRef(false)
  const { add } = card
  useEffect(() => {
    if (autoAdd && addBody && !autoDone.current) { autoDone.current = true; void add(addBody) }
  }, [autoAdd, addBody, add])

  return (
    <aside
      data-reading-help
      aria-label="Phrase explanation"
      className={'anim-in fixed inset-x-0 bottom-0 z-[65] flex max-h-[62dvh] flex-col rounded-t-3xl border-t border-line bg-surface text-ink shadow-2xl '
        + 'md:landscape:inset-x-auto md:landscape:end-0 md:landscape:top-0 md:landscape:max-h-none md:landscape:w-[24rem] '
        + 'md:landscape:rounded-none md:landscape:border-s md:landscape:border-t-0'}
    >
      <header className="pt-safe flex shrink-0 items-start gap-2 border-b border-line px-4 py-2">
        <div className="min-w-0 flex-1 py-1.5">
          <p className="text-[12px] uppercase tracking-[0.08em] text-ink-3">Explain</p>
          <p lang={lang} className="text-[1.05rem] font-semibold leading-snug">{panel.phrase}</p>
        </div>
        <PlayButton text={panel.phrase} lang={lang} size="sm" />
        <IconButton label="Close explanation" size="sm" onClick={onClose}><X size={16} /></IconButton>
      </header>
      <div className="pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 text-[14.5px] leading-relaxed">
        {panel.context && panel.context !== panel.phrase && (
          <p lang={lang} className="mb-3 border-s-2 border-line ps-2 text-[13.5px] text-ink-2">{panel.context}</p>
        )}
        {res.loading && <p className="text-ink-3" role="status">Asking ChatGPT… this usually takes 10–30 seconds.</p>}
        {res.error && (
          <div className="space-y-2">
            <p className="text-danger">{res.error}</p>
            <button type="button" onClick={res.reload} className="rounded-full px-3 py-1.5 text-[14px] font-medium text-accent hover:bg-accent-soft">Try again</button>
          </div>
        )}
        {x && (
          <div className="space-y-3">
            <Block title="Meaning"><p>{x.meaning}</p>
              {x.base_form && x.base_form !== x.phrase && <p className="text-[13px] text-ink-2">Base form: <span lang={lang} className="font-medium text-ink">{x.base_form}</span></p>}
            </Block>
            <Block title="Literally"><p className="text-ink-2">{x.literal}</p>
              {x.parts.length > 0 && (
                <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13.5px]">
                  {x.parts.map((p, i) => (
                    <div key={i} className="contents"><dt lang={lang} className="font-medium">{p.text}</dt><dd className="text-ink-2">{p.gloss}</dd></div>
                  ))}
                </dl>
              )}
            </Block>
            {x.grammar.length > 0 && (
              <Block title="Grammar"><ul className="list-disc space-y-0.5 ps-5">{x.grammar.map((g, i) => <li key={i}>{g}</li>)}</ul></Block>
            )}
            {x.register_note && <Block title="Register"><p>{x.register_note}</p></Block>}
            {x.example && (
              <Block title="Another example">
                <div className="flex items-start gap-1">
                  <p className="min-w-0 flex-1"><span lang={lang}>{x.example}</span><span className="block text-[13px] text-ink-3">{x.example_translation}</span></p>
                  <PlayButton text={x.example} lang={lang} size="sm" />
                </div>
              </Block>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
              {addBody && <CardControl state={card.state} onAdd={() => void card.add(addBody)} onUndo={(id) => void card.undo(id)} />}
              <p className="text-[11.5px] text-ink-3">
                {x.provider}{x.model ? ` · ${x.model}` : ''}{x.cached ? ' · saved answer' : ` · ${x.latency_seconds} s`} · may contain mistakes
              </p>
            </div>
          </div>
        )}
      </div>
    </aside>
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
