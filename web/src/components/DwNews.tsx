import { ExternalLink, Newspaper } from 'lucide-react'
import { DW_SHOW_URL } from '../lib/news-api'
import { useMe } from '../lib/me'
import { useNav } from '../state/nav'
import { Button } from './ui'

/** German course: DW's slow-spoken news. Everyone gets the link; the owner also gets the one-tap reader + drill. */
export function DwNews() {
  const me = useMe()
  const nav = useNav()
  return (
    <section aria-labelledby="dw-news" className="rounded-2xl border border-line bg-surface p-4">
      <h2 id="dw-news" className="text-lg font-semibold">Nachrichten</h2>
      <p className="mt-1 text-sm text-ink-2">
        Deutsche Welle’s <span lang="de">Langsam gesprochene Nachrichten</span>: the day’s news, read slowly, with the text.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {me?.owner && (
          <Button variant="secondary" onClick={() => nav.open({ kind: 'news' })}>
            <Newspaper size={16} aria-hidden /> Latest DW news
          </Button>
        )}
        <a
          href={DW_SHOW_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-medium text-accent underline underline-offset-4"
        >
          Open on DW <ExternalLink size={14} aria-hidden />
        </a>
      </div>
    </section>
  )
}
