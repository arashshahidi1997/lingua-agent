// The decorative border in the page margins, in the selected course's look: the Persian carpet
// (Carpet.tsx), for German Blaudruck (Blaudruck.tsx), for Russian cross-stitch (Vyshivka.tsx). All tiles are 48 × 72 and repeat without seams.
// German alternatives under comparison (GermanBorders.tsx) show with localStorage lingua.deBorder set to
// "fachwerk" or "brezel"; Blaudruck stays the default until Arash picks.

import { useId, type ReactNode } from 'react'
import { useCourseLook } from '../lib/look'
import { CarpetTile } from './Carpet'
import { BlaudruckTile } from './Blaudruck'
import { BrezelTile, FachwerkTile } from './GermanBorders'
import { VyshivkaTile } from './Vyshivka'

function germanTile(): [ReactNode, string] {
  let pick: string | null = null
  try { pick = window.localStorage.getItem('lingua.deBorder') } catch { /* no storage */ }
  if (pick === 'fachwerk') return [<FachwerkTile />, 'fachwerk']
  if (pick === 'brezel') return [<BrezelTile />, 'brezel']
  return [<BlaudruckTile />, 'blaudruck']
}

function Band({ id, horizontal = false }: { id: string; horizontal?: boolean }) {
  const look = useCourseLook()
  const [tile, cls]: [ReactNode, string] =
    look === 'de' ? germanTile() : look === 'ru' ? [<VyshivkaTile />, 'vyshivka'] : [<CarpetTile />, 'carpet']
  return (
    <svg aria-hidden focusable="false" className={`${cls} block h-full w-full`} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern
          id={id}
          width="48"
          height="72"
          patternUnits="userSpaceOnUse"
          // The phone band lies the border on its side, small: the carpet at a quarter (12 px band); German
          // at half (24 px), since a quarter-size Blaudruck shrank to beads that read as a kilim strip.
          patternTransform={horizontal ? `rotate(-90) scale(${look === 'fa' ? 0.25 : 0.5})` : undefined}
        >
          {tile}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}

/** Two vertical borders in the page margins, on wide screens only (beside the content, clear of the rail). */
export function CourseMargins() {
  const id = useId().replace(/:/g, '')
  return (
    <div aria-hidden className="carpet-margins pointer-events-none hidden lg:block">
      <div className="carpet-side carpet-start"><Band id={`cm-s-${id}`} /></div>
      <div className="carpet-side carpet-end"><Band id={`cm-e-${id}`} /></div>
    </div>
  )
}

/** A slim band for the top of Today on phones and tablets. */
export function CourseBand({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '')
  const look = useCourseLook()
  return (
    <div aria-hidden className={`carpet-band pointer-events-none ${look === 'fa' ? 'h-3' : 'h-6'} overflow-hidden rounded-sm ${className}`}>
      <Band id={`cb-${id}`} horizontal />
    </div>
  )
}
