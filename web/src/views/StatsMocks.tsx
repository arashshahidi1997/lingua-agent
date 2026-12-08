import { useState, type CSSProperties } from 'react'
import { AlertTriangle, CalendarClock, CheckCircle2, CloudOff, Pencil, Plus, Trash2 } from 'lucide-react'
import { errorMessage } from '../lib/hooks'
import {
  mocksApi, newMockId, type MockFormat, type MockIn, type MockKindId, type MockResult, type Mocks,
} from '../lib/stats-api'
import { useSettings } from '../state/settings'
import { Button, ErrorNote, Field, Page, Panel, Screen, SectionLabel, Segmented, Toggle, inputCls } from '../components/ui'

/**
 * Official mock exams (MOCK): the learner logs their score on a free official practice set taken on paper,
 * module by module. Only the scores are stored, never the exam material. Shown in Stats: a mark per module
 * on the skill bars (`latestMockBySkill` in lib/stats-api.ts), a verdict per mock and a short history with edit and delete.
 */

const pct = (x: number) => `${Math.round(x * 100)}%`
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** The official-mock mark: a small diamond outlined in the surface colour, distinct from the bar and the dashed pass line. */
export function MockDiamond({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return (
    <span aria-hidden style={style} className={`inline-block h-2.5 w-2.5 rotate-45 rounded-[2px] bg-ink ring-2 ring-surface ${className}`} />
  )
}

const VERDICT_STYLE = {
  ready: { icon: CheckCircle2, cls: 'bg-accent-soft text-ink' },
  'book-later': { icon: CalendarClock, cls: 'bg-surface-2 text-ink' },
  train: { icon: AlertTriangle, cls: 'bg-danger-soft text-ink' },
} as const

// ---- the section in Stats --------------------------------------------------------------------

export function MocksSection({ mocks, error, onRetry, onChanged }: {
  mocks: Mocks | undefined
  error: string | undefined
  onRetry: () => void
  onChanged: () => void
}) {
  const [editing, setEditing] = useState<MockResult | 'new' | null>(null)
  if (editing && mocks) {
    return (
      <MockForm
        mocks={mocks}
        initial={editing === 'new' ? null : editing}
        onDone={() => { setEditing(null); onChanged() }}
        onCancel={() => setEditing(null)}
      />
    )
  }
  const results = mocks?.results ?? []
  return (
    <section aria-labelledby="stats-mocks">
      <SectionLabel><span id="stats-mocks">Official mock exams</span></SectionLabel>
      <ErrorNote error={error} onRetry={onRetry} />
      <Panel className="p-4 sm:p-5">
        {results.length === 0 ? (
          <p className="text-[15px] text-ink-2">
            Took a Goethe or telc practice set on paper? Log your points per module here, and they show next to the
            skill bars with a verdict on booking.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {results.map((m, i) => <MockItem key={m.id} m={m} open={i === 0} onEdit={() => setEditing(m)} onDeleted={onChanged} />)}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={() => setEditing('new')} disabled={!mocks}><Plus size={16} aria-hidden /> Log a mock result</Button>
        </div>
        <p className="mt-3 text-[12px] text-ink-3">
          {mocks?.note}{' '}
          Rule used: 70% or more in every module → ready to book; 60–70% in any → book 4–6 weeks out; under 60% in any →
          two weeks on that module, then another mock.
        </p>
      </Panel>
    </section>
  )
}

function MockItem({ m, open, onEdit, onDeleted }: { m: MockResult; open: boolean; onEdit: () => void; onDeleted: () => void }) {
  const { pair } = useSettings()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const v = VERDICT_STYLE[m.verdict.level]
  const remove = async () => {
    setBusy(true); setError(null)
    try { await mocksApi.remove(pair.target, m.id); onDeleted() } catch (e) { setError(errorMessage(e)); setBusy(false) }
  }
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <details open={open} className="group">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[15px] font-medium text-ink" lang="de">{m.title}</span>
            <span className="block text-[13px] text-ink-3">
              {day(m.taken_on)} · {m.timed ? 'timed' : 'untimed'} · {m.results.map((r) => `${r.label} ${pct(r.share)}`).join(' · ')}
            </span>
            {m.pending && (
              <span className="mt-0.5 flex items-center gap-1 text-[12px] text-ink-3">
                <CloudOff size={13} aria-hidden /> Saved on this device, waiting to sync
              </span>
            )}
          </span>
          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium ${v.cls}`}>
            <v.icon size={14} aria-hidden />
            <span className="hidden sm:inline">{m.verdict.level === 'ready' ? 'Ready' : m.verdict.level === 'book-later' ? 'Book later' : 'Train first'}</span>
          </span>
        </summary>
        <div className="mt-3 space-y-3">
          <div className={`rounded-xl p-3 ${v.cls}`}>
            <p className="flex items-center gap-2 text-[15px] font-medium"><v.icon size={16} aria-hidden />{m.verdict.headline}</p>
            <p className="mt-1 text-[13px] text-ink-2">{m.verdict.detail}</p>
          </div>
          <table className="w-full text-[14px]">
            <caption className="sr-only">Points per module on this mock</caption>
            <thead>
              <tr className="text-[12px] text-ink-3">
                <th scope="col" className="py-1 text-start font-normal">Module</th>
                <th scope="col" className="py-1 text-end font-normal">Points</th>
                <th scope="col" className="w-[40%] py-1 ps-3 text-start font-normal"><span className="sr-only">Share</span></th>
              </tr>
            </thead>
            <tbody>
              {m.results.map((r) => (
                <tr key={r.module} className="border-t border-line">
                  <th scope="row" className="py-1.5 text-start font-normal">
                    <span lang="de">{r.label}</span> <span className="hidden text-[12px] text-ink-3 sm:inline">{r.english}</span>
                  </th>
                  <td className="py-1.5 text-end tabular-nums">{r.points}/{r.max}</td>
                  <td className="py-1.5 ps-3">
                    <div className="flex items-center gap-2">
                      <ShareBar share={r.share} />
                      <span className={`w-10 text-end tabular-nums ${r.band === 'weak' ? 'font-semibold' : ''}`}>{pct(r.share)}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[13px] text-ink-2">{m.verdict.pass_rule}</p>
          {m.note && <p className="whitespace-pre-line text-[13px] text-ink-2">Note: {m.note}</p>}
          <ErrorNote error={error} />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onEdit}><Pencil size={14} aria-hidden /> Edit</Button>
            {confirm ? (
              <>
                <span className="text-[13px] text-ink-2">Delete this result?</span>
                <Button variant="quiet-danger" size="sm" onClick={() => void remove()} disabled={busy}>Delete</Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirm(false)} disabled={busy}>Keep</Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}><Trash2 size={14} aria-hidden /> Delete</Button>
            )}
          </div>
        </div>
      </details>
    </li>
  )
}

function ShareBar({ share }: { share: number }) {
  return (
    <div className="relative h-2 min-w-0 flex-1 rounded-full bg-surface-2 ring-1 ring-line ring-inset" aria-hidden>
      <div className="h-full rounded-full bg-ink-2" style={{ width: `${Math.max(2, share * 100)}%` }} />
      <div className="absolute -top-1 -bottom-1 border-s-2 border-dashed border-ink-3" style={{ insetInlineStart: '60%' }} />
    </div>
  )
}

// ---- the form ----------------------------------------------------------------------------

interface Row { points: string; max: string }

const numCls = `${inputCls.replace('block w-full', 'inline-block')} w-20`

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function MockForm({ mocks, initial, onDone, onCancel }: {
  mocks: Mocks
  initial: MockResult | null
  onDone: () => void
  onCancel: () => void
}) {
  const { pair } = useSettings()
  const fixedFormat = (k: MockKindId) => mocks.kinds.find((x) => x.kind === k)?.format ?? null
  const blankRows = (f: MockFormat): Record<string, Row> =>
    Object.fromEntries(mocks.formats[f].map((m) => [m.module, { points: '', max: String(m.max) }]))

  const [kind, setKind] = useState<MockKindId>(initial?.kind ?? 'goethe-modellsatz')
  const [name, setName] = useState(initial?.name ?? '')
  const [otherFormat, setOtherFormat] = useState<MockFormat>(initial?.kind === 'other' && initial.format ? initial.format : 'goethe')
  const format: MockFormat = fixedFormat(kind) ?? otherFormat
  const [rowsByFormat, setRowsByFormat] = useState<Record<MockFormat, Record<string, Row>>>(() => {
    const base = { goethe: blankRows('goethe'), telc: blankRows('telc') }
    if (initial?.format) {
      for (const m of initial.modules) base[initial.format][m.module] = { points: String(m.points), max: String(m.max) }
    }
    return base
  })
  const [takenOn, setTakenOn] = useState(initial?.taken_on ?? today())
  const [timed, setTimed] = useState(initial?.timed ?? true)
  const [note, setNote] = useState(initial?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rows = rowsByFormat[format]
  const setRow = (module: string, patch: Partial<Row>) =>
    setRowsByFormat((all) => ({ ...all, [format]: { ...all[format], [module]: { ...all[format][module], ...patch } } }))

  const num = (s: string) => Number(s.replace(',', '.'))
  const filled = mocks.formats[format].filter((m) => rows[m.module].points.trim() !== '')
  const problems = filled.flatMap((m) => {
    const p = num(rows[m.module].points), mx = num(rows[m.module].max)
    if (!Number.isFinite(p) || p < 0) return [`${m.label}: points must be a number`]
    if (!Number.isFinite(mx) || mx <= 0) return [`${m.label}: the maximum must be above 0`]
    if (p > mx) return [`${m.label}: more points than the maximum`]
    return []
  })
  const canSave = filled.length > 0 && problems.length === 0 && (kind !== 'other' || name.trim() !== '') && !!takenOn

  const save = async () => {
    const body: MockIn = {
      kind, name: kind === 'other' ? name.trim() : '', format: kind === 'other' ? otherFormat : null,
      taken_on: takenOn, timed, note: note.trim(),
      modules: filled.map((m) => ({ module: m.module, points: num(rows[m.module].points), max: num(rows[m.module].max) })),
    }
    setBusy(true); setError(null)
    try {
      await mocksApi.save(pair.target, initial?.id ?? newMockId(), body, initial ?? undefined)
      onDone()
    } catch (e) {
      setError(errorMessage(e)); setBusy(false)
    }
  }

  return (
    <Screen
      title={initial ? 'Edit mock result' : 'Log a mock result'}
      onBack={onCancel}
      backIcon="close"
      label={initial ? 'Edit mock result' : 'Log a mock result'}
      footer={
        <div className="mx-auto flex w-full max-w-3xl items-center justify-end gap-3 px-4 py-3">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} disabled={!canSave || busy}>{initial ? 'Save' : 'Log result'}</Button>
        </div>
      }
    >
      <Page className="py-6">
        <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); if (canSave) void save() }}>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink-2">Which mock</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {mocks.kinds.map((k) => (
                <label key={k.kind} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-[15px] ${
                  kind === k.kind ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface hover:bg-hover'}`}>
                  <input type="radio" name="mock-kind" value={k.kind} checked={kind === k.kind}
                    onChange={() => setKind(k.kind)} className="accent-(--accent)" />
                  <span lang={k.kind === 'other' ? undefined : 'de'}>{k.title}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {kind === 'other' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name">
                <input className={inputCls} value={name} maxLength={80} onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Mit Erfolg zum Goethe B1, Test 3" />
              </Field>
              <div>
                <span className="mb-1.5 block text-sm font-medium text-ink-2">Format</span>
                <Segmented label="Format" value={otherFormat} onChange={setOtherFormat}
                  options={[{ value: 'goethe', label: 'Goethe (4 modules)' }, { value: 'telc', label: 'telc (written + oral)' }]} />
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date taken">
              <input type="date" className={inputCls} value={takenOn} max={today()} onChange={(e) => setTakenOn(e.target.value)} required />
            </Field>
            <div className="sm:pt-5">
              <Toggle checked={timed} onChange={setTimed} label="Timed" description="Under exam time limits, in one sitting" />
            </div>
          </div>

          <fieldset>
            <legend className="mb-1 text-sm font-medium text-ink-2">Points per module</legend>
            <p className="mb-3 text-[13px] text-ink-3">
              {format === 'goethe'
                ? 'Goethe B1: each module is scored to 100 and passes on its own at 60.'
                : 'telc B1: Lesen 75, Sprachbausteine 30, Hören 75, Schreiben 45 make the written part (225); Sprechen 75 is the oral part. A pass needs 60% of each part.'}
              {' '}Leave a module empty if you didn't take it.
            </p>
            <div className="divide-y divide-line rounded-xl border border-line bg-surface">
              {mocks.formats[format].map((m) => {
                const r = rows[m.module]
                const share = r.points.trim() !== '' && num(r.max) > 0 ? num(r.points) / num(r.max) : null
                return (
                  <div key={m.module} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3">
                    <label htmlFor={`pts-${m.module}`} className="min-w-[9rem] flex-1 text-[15px]">
                      <span lang="de">{m.label}</span> <span className="text-[13px] text-ink-3">{m.english}</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input id={`pts-${m.module}`} inputMode="decimal" className={`${numCls} text-end tabular-nums`}
                        value={r.points} placeholder="–" aria-label={`${m.label} points`}
                        onChange={(e) => setRow(m.module, { points: e.target.value })} />
                      <span className="text-ink-3">/</span>
                      <input inputMode="decimal" className={`${numCls} text-end tabular-nums`} value={r.max}
                        aria-label={`${m.label} maximum`} onChange={(e) => setRow(m.module, { max: e.target.value })} />
                      <span className={`w-11 text-end text-[14px] tabular-nums ${share !== null && share < 0.6 ? 'font-semibold text-ink' : 'text-ink-2'}`}>
                        {share !== null && Number.isFinite(share) ? pct(share) : ''}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
            {problems.length > 0 && <p className="mt-2 text-[13px] text-danger">{problems.join(' · ')}</p>}
          </fieldset>

          <Field label="Note (optional)" hint="Your own words only: no exam texts or questions.">
            <textarea className={`${inputCls} min-h-20`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. ran out of time in Lesen Teil 5; marked Schreiben with the official criteria" />
          </Field>

          <ErrorNote error={error} />
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </Page>
    </Screen>
  )
}

