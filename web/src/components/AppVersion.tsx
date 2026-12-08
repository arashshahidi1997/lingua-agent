// Settings → App: which build this device runs, a manual "Check for updates", and offline changes still waiting.
// The update itself still waits for the learner's tap (lib/sw-update.ts), so nothing open is ever cut off.

import { useState, useSyncExternalStore } from 'react'
import { RefreshCw } from 'lucide-react'
import { checkForUpdate, reloadToUpdate, useUpdateWaiting, type UpdateCheck } from '../lib/sw-update'
import { pendingCount, subscribeQueue } from '../lib/offline'
import { Button } from './ui'

const MESSAGE: Record<UpdateCheck, string> = {
  waiting: 'A new version is ready.',
  current: 'You have the latest version.',
  offline: 'You are offline. Check again when you have a connection.',
  unavailable: 'Could not check right now. Try again in a moment.',
}

function builtOn(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function AppVersion() {
  const waiting = useUpdateWaiting()
  const pending = useSyncExternalStore(subscribeQueue, pendingCount)
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<UpdateCheck | null>(null)
  const build = typeof __APP_BUILD__ === 'undefined' ? { sha: 'dev', date: '' } : __APP_BUILD__

  const check = async () => {
    setChecking(true)
    setResult(await checkForUpdate())
    setChecking(false)
  }
  const ready = waiting || result === 'waiting'

  return (
    <div className="space-y-3 py-2">
      <p className="text-sm text-ink-2">
        Version <span className="font-mono">{build.sha}</span>
        {build.date && <span className="text-ink-3"> · built {builtOn(build.date)}</span>}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {ready ? (
          <Button onClick={reloadToUpdate}>
            <RefreshCw size={16} aria-hidden /> Reload to update
          </Button>
        ) : (
          <Button variant="secondary" onClick={check} disabled={checking}>
            <RefreshCw size={16} aria-hidden className={checking ? 'animate-spin' : undefined} />
            {checking ? 'Checking…' : 'Check for updates'}
          </Button>
        )}
      </div>
      {(result || ready) && (
        <p className="text-[13px] text-ink-3" role="status">{ready ? MESSAGE.waiting : MESSAGE[result!]}</p>
      )}
      {pending > 0 && (
        <p className="text-[13px] text-ink-3">
          {pending} {pending === 1 ? 'change' : 'changes'} on this device waiting to sync. Reloading keeps them.
        </p>
      )}
    </div>
  )
}
