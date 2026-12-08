// Vyshivka (вышивка, cross-stitch) border for the Russian course: red and black stitches on linen, the
// colours of folk embroidery on towels and shirt collars. Original pattern on the same 48 × 72 tile as the
// Persian carpet: a stepped diamond with a smaller black diamond and a red heart inside, and a black pair of
// stitches at each seam. Each cell of the 12 × 18 grid is one 4 px cross. Colours are the --vy-* tokens.

const PATTERN = [
  '............',
  '.....kk.....',
  '............',
  '.....rr.....',
  '....r..r....',
  '...r.kk.r...',
  '..r.k..k.r..',
  '.r.k.rr.k.r.',
  'r.k.r..r.k.r',
  'r.k.r..r.k.r',
  '.r.k.rr.k.r.',
  '..r.k..k.r..',
  '...r.kk.r...',
  '....r..r....',
  '.....rr.....',
  '............',
  '.....kk.....',
  '............',
]

export function VyshivkaTile() {
  const stitches: { x: number; y: number; cls: string }[] = []
  PATTERN.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== '.') stitches.push({ x: x * 4, y: y * 4, cls: c === 'r' ? 'vy-rd' : 'vy-bk' })
  }))
  return (
    <g>
      <rect className="vy-ln" width="48" height="72" />
      {stitches.map(({ x, y, cls }) => (
        <path key={`${x}-${y}`} className={cls} d={`M${x + 0.7} ${y + 0.7} l2.6 2.6 M${x + 3.3} ${y + 0.7} l-2.6 2.6`} />
      ))}
    </g>
  )
}
