// Two German alternatives to the Blaudruck border, for Arash to compare (PATHDE, 2026-12-05). Original
// drawings on the same 48 × 72 tile as Carpet.tsx and Blaudruck.tsx, so they repeat without seams.
// Blaudruck stays the default until he picks; CourseBorder.tsx shows one of these when localStorage
// `lingua.deBorder` is "fachwerk" or "brezel".

/** Fachwerk: dark oak timbers on cream plaster, a St Andrew's cross in one panel and a small window in the next. */
export function FachwerkTile() {
  return (
    <>
      <rect className="fw-pl" width="48" height="72" />
      {/* posts at both edges, rails at the seams and in the middle */}
      <rect className="fw-tb" x="0" width="6" height="72" />
      <rect className="fw-tb" x="42" width="6" height="72" />
      <rect className="fw-tb" y="0" width="48" height="2.5" />
      <rect className="fw-tb" y="69.5" width="48" height="2.5" />
      <rect className="fw-tb" y="34" width="48" height="4" />
      {/* Andreaskreuz in the upper panel */}
      <path className="fw-tb" d="M6 2.5 L10 2.5 L42 30 L42 34 L38 34 L6 6.5 Z" />
      <path className="fw-tb" d="M42 2.5 L38 2.5 L6 30 L6 34 L10 34 L42 6.5 Z" />
      {/* a window with four panes in the lower panel, short braces under it */}
      <rect className="fw-tb" x="13" y="42" width="22" height="19" />
      <rect className="fw-gl" x="15" y="44" width="8" height="6.5" />
      <rect className="fw-gl" x="25" y="44" width="8" height="6.5" />
      <rect className="fw-gl" x="15" y="52.5" width="8" height="6.5" />
      <rect className="fw-gl" x="25" y="52.5" width="8" height="6.5" />
      <path className="fw-tb" d="M6 62 L13 69.5 L9.5 69.5 L6 65.5 Z" />
      <path className="fw-tb" d="M42 62 L35 69.5 L38.5 69.5 L42 65.5 Z" />
      {/* wooden pegs */}
      <circle className="fw-pl" cx="3" cy="36" r="0.8" />
      <circle className="fw-pl" cx="45" cy="36" r="0.8" />
    </>
  )
}

/** Brezel & Bierdeckel: a round beer mat and a pretzel in turn on a blue ground, dotted edges. */
export function BrezelTile() {
  const mat = (y: number) => (
    <g key={`m${y}`}>
      <circle className="bz-mat" cx="24" cy={y} r="13" />
      <circle className="bz-gr" cx="24" cy={y} r="10.5" />
      <circle className="bz-mat" cx="24" cy={y} r="9.5" />
      <circle className="bz-au" cx="24" cy={y} r="5" />
      <circle className="bz-mat" cx="24" cy={y} r="3.6" />
      {Array.from({ length: 12 }, (_, i) => (
        <circle key={i} className="bz-gr" cx="24" cy={y - 11.75} r="0.7" transform={`rotate(${i * 30} 24 ${y})`} />
      ))}
    </g>
  )
  // A heart-shaped loop with crossed arms: two holes above, one below, salt on the crust.
  const brezel = (y: number) => (
    <g key={`b${y}`} fill="none" strokeLinecap="round">
      <path
        className="bz-crust"
        strokeWidth="3.4"
        d={`M24 ${y - 6} C19 ${y - 13} 9 ${y - 10} 11 ${y - 1} C12.5 ${y + 6} 19 ${y + 10} 24 ${y + 10} C29 ${y + 10} 35.5 ${y + 6} 37 ${y - 1} C39 ${y - 10} 29 ${y - 13} 24 ${y - 6}`}
      />
      <path className="bz-crust" strokeWidth="3" d={`M24 ${y - 6} C23 ${y - 1} 21 ${y + 2} 15 ${y + 5}`} />
      <path className="bz-crust" strokeWidth="3" d={`M24 ${y - 6} C25 ${y - 1} 27 ${y + 2} 33 ${y + 5}`} />
      {[[14, -4], [19, -9], [30, -9], [34, -4], [20, 8], [28, 8], [24, -1]].map(([x, dy]) => (
        <rect key={`${x}${dy}`} className="bz-salt" stroke="none" x={x - 0.6} y={y + dy - 0.6} width="1.2" height="1.2" />
      ))}
    </g>
  )
  const dots = (x: number) =>
    [6, 18, 30, 42, 54, 66].map((y) => <circle key={`e${x}-${y}`} className="bz-mat" cx={x} cy={y} r="1.1" />)
  return (
    <>
      <rect className="bz-gr" width="48" height="72" />
      {dots(3.5)}
      {dots(44.5)}
      <rect className="bz-au" x="7" width="0.6" height="72" />
      <rect className="bz-au" x="40.4" width="0.6" height="72" />
      {mat(18)}
      {brezel(54)}
    </>
  )
}
