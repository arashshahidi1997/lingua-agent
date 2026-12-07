import { useState } from 'react'
import { Check, Mic, Square } from 'lucide-react'
import { useDictation } from '../lib/dictation'
import { errorMessage, useAsync } from '../lib/hooks'
import { dirOf } from '../lib/rtl'
import { STAGE_INFO, stagesApi, type UseItResult } from '../lib/stages-api'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'
import { Button, Empty, ErrorNote, IconButton, Loading, Screen, inputCls } from '../components/ui'
import { PlayButton } from '../components/PlayButton'
import { isOnline } from '../lib/net'

/**
 * Today's "use it" task: write (or say) one sentence of your own with a semi-active word. ChatGPT checks it
 * where Codex is set up (the owner on the XPS); otherwise a short checklist and an original example, and
 * you decide. An accepted sentence makes the word active.
 */
export default function UseIt() {
  const nav = useNav()
  const { pair } = useSettings()
  const task = useAsync(`useit|${pair.target}`, () => stagesApi.useIt(pair.target))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selfMode, setSelfMode] = useState(false)   // showing the checklist
  const [ticked, setTicked] = useState<Set<number>>(new Set())
  const [result, setResult] = useState<UseItResult | null>(null)
  const dictation = useDictation(pair.target, setText)

  const t = task.data
  const card = t?.card
  const lang = card?.target_language ?? pair.target
  const sentence = text.trim()

  const check = async () => {
    if (!card || busy || sentence.length < 2) return
    if (dictation.listening) dictation.stop()
    // No connection: the model check runs on the server, so use the checklist (it syncs later).
    if (t?.checker !== 'model' || !isOnline()) { setSelfMode(true); return }
    setBusy(true); setError(null)
    try {
      setResult(await stagesApi.check(card.id, sentence))
    } catch (e) {
      const msg = errorMessage(e)
      // No ChatGPT just now: the checklist instead.
      if (msg.startsWith('503')) { setSelfMode(true); setError(msg.replace(/^503 /, '') + ' Use the checklist instead.') }
      else setError(msg)
    } finally {
      setBusy(false)
    }
  }

  const decide = async (ok: boolean) => {
    if (!card || busy) return
    setBusy(true); setError(null)
    try {
      setResult(await stagesApi.selfCheck(card.id, sentence, ok))
      setSelfMode(false)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const again = () => { setResult(null); setSelfMode(false); setTicked(new Set()); setText('') }
  const done = () => { nav.bumpData(); nav.close() }

  return (
    <Screen title="Use it" onBack={done} backIcon="close">
      <div className="mx-auto w-full max-w-xl px-4 pb-10 pt-6">
        {task.loading && !t && <Loading />}
        <ErrorNote error={task.error} onRetry={task.reload} />
        {t && !card && (
          t.done ? (
            <Empty title="Done for today">
              You used <span lang={lang}>{t.done.target ?? t.done.front}</span> in a sentence today
              {t.done.stage ? ` (now ${STAGE_INFO[t.done.stage].label.toLowerCase()})` : ''}. Another word tomorrow.
            </Empty>
          ) : (
            <Empty title="No word is ready yet">
              Words come here once you can recall them (semi-active): review your cards, and words you looked up
              while reading move up step by step.
            </Empty>
          )
        )}

        {card && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-line bg-surface p-6 text-center">
              <p className="text-[13px] text-ink-3">{card.stage ? STAGE_INFO[card.stage].label : ''} · write a sentence</p>
              <p lang={lang} dir={dirOf(lang)} className="mt-2 text-2xl text-ink">{card.target ?? card.back}</p>
              <p className="mt-1 text-[15px] text-ink-2">{card.meaning ?? card.front}</p>
              <div className="mt-3 flex justify-center"><PlayButton text={card.target ?? ''} lang={lang} /></div>
            </div>

            {!result && (
              <div>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-ink-2">
                    One sentence of your own: about your day, your plans, your town.
                  </span>
                  <div className="relative">
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      lang={lang}
                      dir={dirOf(lang)}
                      rows={3}
                      maxLength={400}
                      spellCheck={false}
                      autoCapitalize="sentences"
                      readOnly={selfMode}
                      className={`${inputCls} pe-12 text-lg`}
                    />
                    {dictation.supported && !selfMode && (
                      <span className="absolute end-1.5 top-1.5">
                        <IconButton
                          label={dictation.listening ? 'Stop' : 'Say it'}
                          onClick={dictation.listening ? dictation.stop : dictation.start}
                          tone={dictation.listening ? 'solid' : 'plain'}
                        >
                          {dictation.listening ? <Square size={16} fill="currentColor" /> : <Mic size={20} />}
                        </IconButton>
                      </span>
                    )}
                  </div>
                </label>
                <ErrorNote error={dictation.error ?? error} />
                {!selfMode && (
                  <Button className="mt-4" onClick={check} disabled={busy || sentence.length < 2}>
                    {busy ? 'Checking… (about 10 s)' : t?.checker === 'model' ? 'Check with ChatGPT' : 'Check it myself'}
                  </Button>
                )}
              </div>
            )}

            {selfMode && !result && (
              <div className="rounded-2xl border border-line bg-surface p-5">
                <p className="text-sm font-medium text-ink-2">Check your sentence</p>
                <ul className="mt-3 space-y-2">
                  {(t?.checklist ?? []).map((item, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={ticked.has(i)}
                        onClick={() => setTicked((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })}
                        className="flex w-full items-start gap-3 text-start text-[15px] text-ink"
                      >
                        <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${ticked.has(i) ? 'border-accent bg-accent text-accent-ink' : 'border-line-strong'}`}>
                          {ticked.has(i) && <Check size={14} />}
                        </span>
                        {item}
                      </button>
                    </li>
                  ))}
                </ul>
                {t?.example && (
                  <div className="mt-5 border-t border-line pt-4">
                    <p className="text-[13px] text-ink-3">An example to compare with</p>
                    <p lang={lang} dir={dirOf(lang)} className="mt-1 text-[17px] text-ink">{t.example.text}</p>
                    <p className="text-[14px] text-ink-3">{t.example.translation}</p>
                  </div>
                )}
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button onClick={() => decide(true)} disabled={busy || ticked.size < (t?.checklist.length ?? 0)}>
                    I used it well
                  </Button>
                  <Button variant="secondary" onClick={() => decide(false)} disabled={busy}>Not yet</Button>
                  <Button variant="ghost" onClick={() => setSelfMode(false)} disabled={busy}>Edit</Button>
                </div>
                <p className="mt-3 text-[12px] text-ink-3">Tick every line to count it as used. This is your own check.</p>
              </div>
            )}

            {result && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-line bg-surface p-5">
                  <p className={`text-lg font-medium ${result.accepted ? 'text-accent-strong' : 'text-ink'}`}>
                    {result.accepted ? 'Well used.' : result.verdict === 'almost' ? 'Almost.' : 'Not yet.'}
                  </p>
                  <p lang={lang} dir={dirOf(lang)} className="mt-2 text-[17px] text-ink">{sentence}</p>
                  {result.corrected && result.corrected !== sentence && (
                    <p lang={lang} dir={dirOf(lang)} className="mt-1 text-[17px] text-accent-strong">→ {result.corrected}</p>
                  )}
                  {result.feedback && <p className="mt-3 text-[15px] text-ink-2">{result.feedback}</p>}
                  {result.better && (
                    <p className="mt-2 text-[15px] text-ink-2">More natural: <span lang={lang} className="text-ink">{result.better}</span></p>
                  )}
                  {result.stage_before !== result.stage_after && (
                    <p className="mt-3 text-[14px] text-ink-2" role="status">
                      <span lang={lang}>{card.target}</span>: {STAGE_INFO[result.stage_before].label} → <b className="font-medium">{STAGE_INFO[result.stage_after].label}</b>
                    </p>
                  )}
                  <p className="mt-3 text-[12px] text-ink-3">
                    {result.checker === 'model'
                      ? `${result.provider} · ${result.model ?? ''} · ${result.latency_seconds ?? '?'} s · may contain mistakes`
                      : 'Checked by you'}
                  </p>
                </div>
                {result.checker === 'model' && result.example && (
                  <div className="px-1">
                    <p className="text-[13px] text-ink-3">Another example</p>
                    <p lang={lang} dir={dirOf(lang)} className="mt-1 text-[16px] text-ink">{result.example.text}</p>
                    <p className="text-[14px] text-ink-3">{result.example.translation}</p>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={done}>Done</Button>
                  {!result.accepted && <Button variant="secondary" onClick={again}>Try another sentence</Button>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Screen>
  )
}
