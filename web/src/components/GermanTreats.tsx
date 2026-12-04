// German treats and souvenirs for the Path: a pretzel, a beer stein, a bratwurst in a roll, a gingerbread
// heart, a cuckoo clock, a garden gnome, Black Forest cake and a Christmas-market mug of Glühwein.
// Original drawings, flat colours, on the same 64 × 64 grid as the Persian treats in Treats.tsx.

const BROWN = '#8b5a2b'      // pretzel brown
const BROWN_DARK = '#5e3a19'
const BROWN_LIGHT = '#b9803f'
const GOLD = '#e0a526'       // beer gold
const GOLD_DARK = '#b47d12'
const CREAM = '#fbf6ea'
const BLUE = '#1d4f78'       // Berliner Blau, lifted so it reads on the dark canvas too
const RED = '#b3242f'

export function Brezel() {
  // One rope: from the left end up into the right lobe, round the belly, back through the left lobe and
  // across to the right end; the two arms cross in the middle.
  const rope = 'M22 48 C30 36 40 28 44 20 C48 12 58 18 56 30 C54 44 40 52 32 52 C24 52 10 44 8 30 C6 18 16 12 20 20 C24 28 34 36 42 48'
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={rope} stroke={BROWN_DARK} strokeWidth="9" />
      <path d={rope} stroke={BROWN} strokeWidth="7" />
      <path d={rope} stroke={BROWN_LIGHT} strokeWidth="2" opacity=".7" transform="translate(-.8 -1.2)" />
      {/* coarse salt */}
      <g fill={CREAM} stroke="none">
        <rect x="47" y="15" width="2" height="1.6" rx=".4" transform="rotate(20 48 16)" />
        <rect x="54" y="27" width="2" height="1.6" rx=".4" />
        <rect x="12" y="21" width="2" height="1.6" rx=".4" transform="rotate(-25 13 22)" />
        <rect x="9" y="33" width="2" height="1.6" rx=".4" />
        <rect x="30" y="50.5" width="2" height="1.6" rx=".4" />
        <rect x="41" y="46" width="2" height="1.6" rx=".4" transform="rotate(30 42 47)" />
        <rect x="26" y="34" width="2" height="1.6" rx=".4" transform="rotate(-15 27 35)" />
      </g>
    </g>
  )
}

export function Bierkrug() {
  return (
    <g>
      {/* handle */}
      <path d="M43 24 C55 24 55 46 43 46" fill="none" stroke="#9aa9b5" strokeWidth="5" strokeLinecap="round" />
      {/* glass with beer */}
      <path d="M15 18 L45 18 L43 55 C43 57 41 58 39 58 L21 58 C19 58 17 57 17 55 Z" fill="#dfe8ee" opacity=".7" stroke="#9aa9b5" strokeWidth="1.2" />
      <path d="M16.5 24 L43.5 24 L42 54.5 C42 56 40.8 57 39 57 L21 57 C19.2 57 18 56 18 54.5 Z" fill={GOLD} />
      <path d="M18.5 26 L22 26 L22.5 55 L19.5 55 Z" fill="#f2c55a" opacity=".8" />
      <path d="M38 26 L41.5 26 L40.6 54 L38 54 Z" fill={GOLD_DARK} opacity=".45" />
      {/* bubbles */}
      <g fill="#f8dc8c">
        <circle cx="29" cy="46" r="1" /><circle cx="33" cy="38" r=".8" /><circle cx="27" cy="33" r=".7" /><circle cx="35" cy="50" r=".9" />
      </g>
      {/* foam */}
      <path d="M13 22 C13 14 19 13 22 15 C24 10 32 10 34 14 C37 11 46 12 46 19 C47 22 45 25 42 24 C40 27 35 26 34 24 C31 27 25 27 23 24 C20 27 13 26 13 22 Z" fill={CREAM} stroke="#e2dccd" strokeWidth=".8" />
      <path d="M43 22 C45 25 44 29 42 29 C40 29 40 26 41 24 Z" fill={CREAM} />
    </g>
  )
}

export function Bratwurst() {
  return (
    <g>
      {/* roll, back half */}
      <path d="M6 36 C6 28 14 26 32 26 C50 26 58 28 58 36 Z" fill="#d9a35e" />
      {/* sausage */}
      <rect x="3" y="27" width="58" height="13" rx="6.5" fill="#9c4a24" />
      <rect x="6" y="28.5" width="50" height="4" rx="2" fill="#c06a3a" opacity=".7" />
      <g stroke="#5e2a12" strokeWidth="1.6" strokeLinecap="round" opacity=".8">
        <path d="M16 29 L13 38" /><path d="M28 29 L25 38" /><path d="M40 29 L37 38" /><path d="M52 29 L49 38" />
      </g>
      {/* mustard */}
      <path d="M9 31 C13 27 15 35 19 31 C23 27 25 35 29 31 C33 27 35 35 39 31 C43 27 45 35 49 31 C52 28 54 33 56 31"
        fill="none" stroke="#e8c21e" strokeWidth="2" strokeLinecap="round" />
      {/* roll, front half */}
      <path d="M5 37 C5 47 14 50 32 50 C50 50 59 47 59 37 C50 41 14 41 5 37 Z" fill="#e2b06c" />
      <path d="M10 44 C20 47 44 47 54 44" fill="none" stroke="#c48a45" strokeWidth="1" opacity=".7" />
      <g fill="#f4dcb0"><circle cx="20" cy="45" r=".7" /><circle cx="33" cy="46.5" r=".7" /><circle cx="46" cy="45" r=".7" /></g>
    </g>
  )
}

export function Lebkuchenherz() {
  const heart = 'M32 58 C14 46 6 36 8 25 C10 15 23 11 32 21 C41 11 54 15 56 25 C58 36 50 46 32 58 Z'
  return (
    <g>
      {/* ribbon to hang it round your neck */}
      <path d="M19 17 C20 6 44 6 45 17" fill="none" stroke={BLUE} strokeWidth="2.2" strokeLinecap="round" />
      <path d={heart} fill="#a0602a" stroke={BROWN_DARK} strokeWidth="1" />
      {/* icing: scalloped edge, flowers, a squiggle where the words would go */}
      <path d="M32 52 C18 43 12 35 13.5 26.5 C15 19 24 17 32 26 C40 17 49 19 50.5 26.5 C52 35 46 43 32 52 Z"
        fill="none" stroke={CREAM} strokeWidth="1.8" strokeDasharray="0.1 3.2" strokeLinecap="round" />
      <path d="M20 35 C23 31 25 39 28 35 C31 31 33 39 36 35 C39 31 41 39 44 35" fill="none" stroke={CREAM} strokeWidth="1.8" strokeLinecap="round" />
      <g>
        {[[24, 27], [40, 27], [32, 45]].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x - 2} cy={y} r="1.5" fill="#e86a8a" /><circle cx={x + 2} cy={y} r="1.5" fill="#e86a8a" />
            <circle cx={x} cy={y - 2} r="1.5" fill="#e86a8a" /><circle cx={x} cy={y + 2} r="1.5" fill="#e86a8a" />
            <circle cx={x} cy={y} r="1.1" fill={GOLD} />
          </g>
        ))}
      </g>
      <path d="M17 41 l2 -2 M47 41 l-2 -2" stroke="#6fa35a" strokeWidth="2" strokeLinecap="round" />
    </g>
  )
}

export function Kuckucksuhr() {
  return (
    <g>
      {/* chains and pine-cone weights */}
      <path d="M26 46 V56 M38 46 V52" stroke="#8a8f94" strokeWidth=".9" strokeDasharray="1 1" />
      <ellipse cx="26" cy="58.5" rx="2" ry="3.5" fill={BROWN_DARK} />
      <ellipse cx="38" cy="54.5" rx="2" ry="3.5" fill={BROWN_DARK} />
      <path d="M32 46 V54" stroke={GOLD_DARK} strokeWidth="1" /><circle cx="32" cy="56" r="2.6" fill={GOLD} />
      {/* house */}
      <rect x="15" y="22" width="34" height="25" rx="1.5" fill={BROWN} stroke={BROWN_DARK} strokeWidth="1" />
      {/* roof with carved leaves and the bird on top */}
      <path d="M9 25 L32 8 L55 25 L51 26 L32 12.5 L13 26 Z" fill={BROWN_DARK} />
      <path d="M17 22 L32 11.5 L47 22 Z" fill="#a46d38" />
      <g fill="#4f7a39">
        <ellipse cx="25" cy="18" rx="3" ry="1.4" transform="rotate(-35 25 18)" />
        <ellipse cx="39" cy="18" rx="3" ry="1.4" transform="rotate(35 39 18)" />
      </g>
      <path d="M30 6 C30 3 34 3 34 5.5 L36.5 5 L34.5 7 C34 8.5 30.5 8.5 30 6 Z" fill={BROWN_DARK} />
      {/* the little door, open, with the cuckoo */}
      <rect x="28.5" y="14.5" width="7" height="6" rx="3" fill="#2a1a0c" />
      <path d="M30 19 C30 16 33 15.5 34 17 L37 17.6 L34 18.6 C33.5 20 30.5 20.5 30 19 Z" fill={GOLD} />
      {/* dial */}
      <circle cx="32" cy="34" r="8.5" fill={CREAM} stroke={GOLD_DARK} strokeWidth="1" />
      <g stroke={BROWN_DARK} strokeWidth=".9">
        <path d="M32 26.8 V28.4 M32 39.6 V41.2 M24.8 34 H26.4 M37.6 34 H39.2" />
      </g>
      <path d="M32 34 L32 29 M32 34 L35.5 35.5" stroke="#2a1a0c" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="32" cy="34" r=".9" fill="#2a1a0c" />
    </g>
  )
}

export function Gartenzwerg() {
  return (
    <g>
      {/* hat */}
      <path d="M20 26 C22 16 30 6 40 4 C36 10 40 18 44 26 Z" fill={RED} />
      <path d="M38 6 C35 12 38 19 42 25 L44 26 C40 18 36 10 40 4 Z" fill="#8e1a25" opacity=".6" />
      {/* face */}
      <ellipse cx="32" cy="29" rx="9" ry="6" fill="#f1c4a6" />
      <circle cx="32" cy="31" r="2.2" fill="#e49b86" />
      <circle cx="28.5" cy="28" r=".9" fill="#2a1a0c" /><circle cx="35.5" cy="28" r=".9" fill="#2a1a0c" />
      {/* beard */}
      <path d="M22 30 C22 44 28 48 32 48 C36 48 42 44 42 30 C38 35 26 35 22 30 Z" fill={CREAM} stroke="#ddd6c6" strokeWidth=".8" />
      {/* coat, belt and boots */}
      <path d="M21 36 C17 42 17 52 19 56 L45 56 C47 52 47 42 43 36 C41 46 23 46 21 36 Z" fill={BLUE} />
      <rect x="18.5" y="50" width="27" height="3" fill={BROWN_DARK} />
      <rect x="30" y="49.6" width="4" height="3.8" fill="none" stroke={GOLD} strokeWidth="1" />
      <ellipse cx="25" cy="58" rx="5.5" ry="2.6" fill={BROWN_DARK} />
      <ellipse cx="39" cy="58" rx="5.5" ry="2.6" fill={BROWN_DARK} />
      {/* a little spade */}
      <path d="M49 30 V52" stroke={BROWN} strokeWidth="1.6" />
      <path d="M46 50 L52 50 L51 57 L47 57 Z" fill="#9aa9b5" />
    </g>
  )
}

export function Kirschtorte() {
  return (
    <g>
      {/* plate */}
      <ellipse cx="32" cy="55" rx="27" ry="5" fill="#e4ebf0" stroke="#b9c6d0" strokeWidth=".8" />
      {/* layers: chocolate sponge, cream, sponge, cream, sponge */}
      <path d="M8 30 V50 C8 54 56 54 56 50 V30 Z" fill="#4a2a17" />
      <path d="M8 36.5 C8 40 56 40 56 36.5 V40 C56 43.5 8 43.5 8 40 Z" fill={CREAM} />
      <path d="M8 44.5 C8 48 56 48 56 44.5 V47 C56 50.5 8 50.5 8 47 Z" fill={CREAM} />
      <g fill="#8e1a25"><circle cx="18" cy="41.5" r="1.4" /><circle cx="34" cy="42.4" r="1.4" /><circle cx="47" cy="41.6" r="1.4" /></g>
      {/* cream top with chocolate shavings */}
      <ellipse cx="32" cy="30" rx="24" ry="6.5" fill={CREAM} stroke="#e2dccd" strokeWidth=".8" />
      <g fill="#4a2a17">
        <rect x="19" y="29" width="3" height="1" rx=".5" transform="rotate(20 20 29)" />
        <rect x="28" y="33" width="3" height="1" rx=".5" transform="rotate(-30 29 33)" />
        <rect x="40" y="31" width="3" height="1" rx=".5" transform="rotate(40 41 31)" />
        <rect x="33" y="27" width="2.5" height="1" rx=".5" />
        <rect x="45" y="28" width="2.5" height="1" rx=".5" transform="rotate(-20 46 28)" />
      </g>
      {/* rosettes of cream, each with a cherry */}
      {[[17, 27], [32, 25], [47, 27], [24, 32], [40, 32]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r="3" fill={CREAM} stroke="#e2dccd" strokeWidth=".7" />
          <circle cx={x} cy={y - 2.4} r="2.2" fill={RED} />
          <circle cx={x - .7} cy={y - 3.1} r=".6" fill="#f08a92" />
          <path d={`M${x} ${y - 4.4} C${x + 1} ${y - 7} ${x + 3} ${y - 8} ${x + 4} ${y - 8}`} fill="none" stroke="#4f7a39" strokeWidth=".8" />
        </g>
      ))}
    </g>
  )
}

export function Gluehwein() {
  return (
    <g>
      {/* steam */}
      <g stroke="#9aa9b5" strokeWidth="1.2" fill="none" strokeLinecap="round" opacity=".7">
        <path d="M24 13 c-2 -3 2 -5 0 -8" /><path d="M32 12 c-2 -3 2 -5 0 -8" />
      </g>
      {/* handle */}
      <path d="M45 26 C56 26 56 46 45 46" fill="none" stroke={RED} strokeWidth="5" strokeLinecap="round" />
      {/* mug */}
      <path d="M13 18 H47 V52 C47 56 44 58 40 58 H20 C16 58 13 56 13 52 Z" fill={RED} />
      <path d="M13 18 H47 V22 H13 Z" fill="#8e1a25" />
      <ellipse cx="30" cy="18" rx="17" ry="2.6" fill="#5c1020" />
      <ellipse cx="30" cy="18.4" rx="15" ry="1.8" fill="#7a1a2e" />
      {/* decoration: a star and dots in cream and gold */}
      <path d="M30 30 L32.2 35 L37.5 35.4 L33.4 38.8 L34.8 44 L30 41 L25.2 44 L26.6 38.8 L22.5 35.4 L27.8 35 Z" fill={GOLD} />
      <g fill={CREAM}>
        <circle cx="19" cy="28" r="1" /><circle cx="41" cy="28" r="1" /><circle cx="19" cy="48" r="1" /><circle cx="41" cy="48" r="1" />
        <circle cx="30" cy="51" r="1" />
      </g>
      <path d="M13 26 H47" stroke={CREAM} strokeWidth=".8" strokeDasharray="1.2 2" />
      {/* orange slice and cinnamon stick */}
      <path d="M38 6 L34 19" stroke="#7a4a22" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M38.6 6.3 L34.6 19.3" stroke="#a56a35" strokeWidth=".8" />
      <circle cx="21" cy="16" r="5" fill="#f08a24" />
      <circle cx="21" cy="16" r="3.8" fill="#fbbf5a" />
      <path d="M21 12.2 V19.8 M17.2 16 H24.8 M18.3 13.3 L23.7 18.7 M23.7 13.3 L18.3 18.7" stroke="#f08a24" strokeWidth=".5" />
    </g>
  )
}
