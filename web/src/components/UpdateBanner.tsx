import { useState } from 'react'
import { reloadToUpdate, useUpdateWaiting } from '../lib/sw-update'

/** "New version · Reload": shown when a new build is waiting. Nothing reloads until the learner taps it. */
export function UpdateBanner() {
  const waiting = useUpdateWaiting()
  const [later, setLater] = useState(false)
  if (!waiting || later) return null
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-6"
    >
      <div className="flex items-center gap-1 rounded-2xl border border-line-strong bg-surface py-1 ps-4 pe-1 text-sm text-ink shadow-lg">
        <span className="me-2">New version of lingua</span>
        <button type="button" onClick={reloadToUpdate} className="min-h-11 rounded-xl bg-accent px-3 font-medium text-accent-ink">
          Reload
        </button>
        <button type="button" onClick={() => setLater(true)} className="min-h-11 rounded-xl px-3 text-ink-2 hover:bg-hover">
          Later
        </button>
      </div>
    </div>
  )
}
