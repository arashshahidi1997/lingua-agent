import { WifiOff } from 'lucide-react'
import { Screen } from './ui'

// AI features (feedback, Talk, Explain, Tell me the story, DW drill, the Use-it model check) run on the
// XPS and need a connection (OFF, docs/adr/0001-offline-first.md). Shown in their place while offline.
export function NeedsConnection({ what, children }: { what: string; children?: React.ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
      <WifiOff size={16} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
      <span>{what} needs a connection: it runs on the server.{children ? <> {children}</> : null}</span>
    </p>
  )
}

/** A whole screen that needs the server (Talk): with no connection, say so instead of failing. */
export function OnlineOnlyScreen({ what, title, onClose }: { what: string; title: string; onClose: () => void }) {
  return (
    <Screen title={title} onBack={onClose} backIcon="close">
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <NeedsConnection what={what}>Lessons, Review, the Lab, phrases, stories and exam practice work offline.</NeedsConnection>
      </div>
    </Screen>
  )
}
