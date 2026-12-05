import { Quote } from 'lucide-react'
import { courseApi } from '../lib/course-api'
import { useAsync } from '../lib/hooks'
import { phrasesApi } from '../lib/phrases-api'
import { useNav } from '../state/nav'
import { useSettings } from '../state/settings'

/** "Redemittel for this task": the Lab's phrase sets that list this Schreiben task or Talk scenario.
 *  Renders nothing when the course has no phrases or none of the sets is visible to this learner. */
export function PhraseLinks({ kind, id, courseId, className = '' }: {
  kind: 'writing' | 'talk'; id: string; courseId?: string; className?: string
}) {
  const nav = useNav()
  const { pair } = useSettings()
  const courses = useAsync(courseId ? null : `courses|${pair.target}|${pair.support}`, () => courseApi.courses(pair.target, pair.support))
  const cid = courseId ?? courses.data?.[0]?.id ?? null
  const links = useAsync(cid ? `phrase-links|${cid}|${nav.dataVersion}` : null, () => phrasesApi.links(cid!).catch(() => null))
  const sets = links.data?.[kind][id] ?? []
  if (!cid || sets.length === 0) return null
  return (
    <div className={className}>
      <p className="text-[13px] text-ink-3">Redemittel for this task</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {sets.map((s) => (
          <button key={s.id} type="button" onClick={() => nav.open({ kind: 'phrases', courseId: cid, setId: s.id })}
            className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13px] text-ink hover:bg-surface-2">
            <Quote size={13} aria-hidden /> <span lang="de">{s.title}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
