// German exam path: a shelf of treats and souvenirs collected along the way, one more after each few
// finished practice sessions (placement, Lesen, drills). The German counterpart to the milestone treats
// that close each unit on a lesson course.

import { GERMAN_TREATS, TREATS } from '../lib/treats'
import { Treat } from './Treats'
import { Target } from './Text'

/** Finished sessions needed for each souvenir, in order: the first comes quickly, then they space out. */
const SOUVENIR_AT = [1, 3, 6, 10, 15, 21, 28, 36]

export default function SouvenirShelf({ sessions }: { sessions: number }) {
  const earned = SOUVENIR_AT.filter((n) => sessions >= n).length
  const next = SOUVENIR_AT[earned]
  return (
    <section aria-labelledby="souvenirs" className="mt-10">
      <h2 id="souvenirs" className="text-xl font-semibold tracking-tight">Souvenirs</h2>
      <p className="mt-1 text-sm text-ink-2">
        {earned} of {SOUVENIR_AT.length} collected
        {next !== undefined && ` · the next after ${next} finished session${next === 1 ? '' : 's'} (${sessions} so far)`}
      </p>
      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {GERMAN_TREATS.map((kind, i) => {
          const got = i < earned
          const t = TREATS[kind]
          return (
            <li
              key={kind}
              className="flex flex-col items-center rounded-2xl border border-line bg-surface px-2 pb-3 pt-2 text-center"
              aria-label={`${t.gloss}${got ? ', collected' : `, after ${SOUVENIR_AT[i]} sessions`}`}
            >
              <Treat kind={kind} earned={got} size={64} />
              <Target text={t.text} lang={t.lang} className={`mt-1 text-[14px] leading-tight ${got ? 'text-ink' : 'text-ink-3'}`} />
              <span className="mt-0.5 block text-[12px] leading-snug text-ink-3">{got ? t.gloss : `${t.gloss} · ${SOUVENIR_AT[i]}`}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
