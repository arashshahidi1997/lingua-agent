// Russian treats for the Path: a stack of blini with sour cream and jam, a samovar, a printed pryanik
// (gingerbread) and a matryoshka. Original drawings, flat colours, on the same 64 × 64 grid as the
// Persian treats in Treats.tsx.

const RED = '#b3242f'
const RED_DARK = '#7f1716'
const GOLD = '#d9a21b'
const GOLD_DARK = '#a8770f'
const CREAM = '#fbf3e4'
const BROWN = '#8b5a2b'
const BROWN_DARK = '#5e3a19'
const BLACK = '#2a1d1a'

export function Bliny() {
  return (
    <g>
      {/* plate */}
      <ellipse cx="32" cy="54" rx="26" ry="6" fill="#e9eef2" stroke="#9aa9b5" strokeWidth="1" />
      {/* the stack: five pancakes, golden with darker edges */}
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <ellipse cx="32" cy={50 - i * 4.2} rx="21" ry="5" fill={GOLD_DARK} />
          <ellipse cx="32" cy={49 - i * 4.2} rx="21" ry="4.6" fill="#e8b85a" />
        </g>
      ))}
      <g fill="#c98a2e" opacity=".6">
        <circle cx="22" cy="31" r="1" /><circle cx="40" cy="32" r="1.2" /><circle cx="31" cy="29" r=".8" /><circle cx="45" cy="30" r=".7" />
      </g>
      {/* sour cream and a spoon of red jam */}
      <path d="M22 30 C22 25 28 23 32 24 C37 23 42 26 41 30 C38 32 26 32 22 30 Z" fill={CREAM} stroke="#e4d8c3" strokeWidth=".8" />
      <circle cx="34" cy="26.5" r="3.4" fill={RED} />
      <circle cx="33" cy="25.6" r="1" fill="#e2626b" />
    </g>
  )
}

export function Samovar() {
  return (
    <g>
      {/* teapot on top */}
      <path d="M26 10 C26 6 38 6 38 10 L37 14 L27 14 Z" fill={RED} stroke={RED_DARK} strokeWidth=".8" />
      <circle cx="32" cy="6" r="1.6" fill={GOLD_DARK} />
      <path d="M38 11 C42 10 43 8 45 7" stroke={RED_DARK} strokeWidth="2" fill="none" strokeLinecap="round" />
      {/* crown and body */}
      <rect x="24" y="14" width="16" height="4" rx="1" fill={GOLD_DARK} />
      <path d="M18 20 C18 17 46 17 46 20 L48 40 C48 45 16 45 16 40 Z" fill={GOLD} stroke={GOLD_DARK} strokeWidth="1" />
      <path d="M21 22 C20 30 20 36 21 41" stroke="#f2cf6a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      {/* handles */}
      <path d="M18 22 C11 22 11 30 17 30" stroke={BLACK} strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M46 22 C53 22 53 30 47 30" stroke={BLACK} strokeWidth="2" fill="none" strokeLinecap="round" />
      {/* tap */}
      <path d="M32 36 L32 40 L38 41 L38 43" stroke={GOLD_DARK} strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="32" cy="35" r="1.8" fill={BLACK} />
      {/* neck and foot */}
      <path d="M24 44 L40 44 L37 50 L27 50 Z" fill={GOLD_DARK} />
      <path d="M20 50 L44 50 L46 56 L18 56 Z" fill={GOLD} stroke={GOLD_DARK} strokeWidth="1" />
      <rect x="16" y="56" width="32" height="3" rx="1" fill={GOLD_DARK} />
    </g>
  )
}

export function Pryanik() {
  return (
    <g>
      {/* a flat printed gingerbread with an icing glaze */}
      <rect x="10" y="14" width="44" height="38" rx="6" fill={BROWN_DARK} />
      <rect x="11" y="13" width="42" height="36" rx="6" fill={BROWN} />
      <rect x="11" y="13" width="42" height="36" rx="6" fill="#f6ead2" opacity=".18" />
      {/* the printed pattern: border, a stepped frame and a flower in the middle */}
      <rect x="15" y="17" width="34" height="28" rx="3" fill="none" stroke="#c48a4c" strokeWidth="1.4" />
      <g fill="none" stroke="#d9a76b" strokeWidth="1.2" strokeLinecap="round">
        <path d="M32 22 C35 26 35 28 32 31 C29 28 29 26 32 22 Z" />
        <path d="M32 40 C35 36 35 34 32 31 C29 34 29 36 32 40 Z" />
        <path d="M23 31 C27 28 29 28 32 31 C29 34 27 34 23 31 Z" />
        <path d="M41 31 C37 28 35 28 32 31 C35 34 37 34 41 31 Z" />
      </g>
      <circle cx="32" cy="31" r="1.8" fill="#d9a76b" />
      <g fill="#d9a76b">
        <circle cx="19" cy="21" r="1" /><circle cx="45" cy="21" r="1" /><circle cx="19" cy="41" r="1" /><circle cx="45" cy="41" r="1" />
      </g>
    </g>
  )
}

export function Matryoshka() {
  return (
    <g>
      {/* body and head as one rounded doll */}
      <path d="M32 6 C24 6 21 13 22 20 C15 26 13 38 15 50 C16 56 22 58 32 58 C42 58 48 56 49 50 C51 38 49 26 42 20 C43 13 40 6 32 6 Z"
        fill={RED} stroke={RED_DARK} strokeWidth="1" />
      {/* face */}
      <ellipse cx="32" cy="17" rx="7.5" ry="7" fill="#f8e2cf" />
      <path d="M24.6 14 C26 9 38 9 39.4 14 C36 12 28 12 24.6 14 Z" fill={BROWN_DARK} />
      <circle cx="29.3" cy="17" r=".9" fill={BLACK} /><circle cx="34.7" cy="17" r=".9" fill={BLACK} />
      <circle cx="27.8" cy="20" r="1.4" fill="#e58a86" /><circle cx="36.2" cy="20" r="1.4" fill="#e58a86" />
      <path d="M30.6 21.4 C31.4 22.2 32.6 22.2 33.4 21.4" stroke={RED_DARK} strokeWidth=".8" fill="none" strokeLinecap="round" />
      {/* apron with a flower */}
      <path d="M21 32 C24 29 40 29 43 32 C45 40 44 50 41 55 C36 57 28 57 23 55 C20 50 19 40 21 32 Z" fill={CREAM} />
      <g transform="translate(32 42)">
        {[0, 72, 144, 216, 288].map((a) => (
          <ellipse key={a} cx="0" cy="-4.2" rx="2.4" ry="3.6" fill={RED} transform={`rotate(${a})`} />
        ))}
        <circle r="2" fill={GOLD} />
      </g>
      <path d="M26 51 C28 49 30 49 32 51 M32 51 C34 49 36 49 38 51" stroke="#3f7a3a" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </g>
  )
}
