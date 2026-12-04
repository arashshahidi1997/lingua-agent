// Blaudruck (blue-print) border for the German course: the resist-printed indigo linen of German folk
// textiles, cream pattern on a blue ground. Original pattern on the same 48 × 72 tile as the Persian carpet:
// a four-petal flower and a turned flower down the middle, rows of dots at the edges, small dot triads at
// the seams, and a thin beer-gold line inside each edge. Colours are the --bd-* tokens in index.css.

export function BlaudruckTile() {
  const flower = (y: number, turned: boolean) => (
    <g key={`f${y}`} transform={turned ? `rotate(45 24 ${y})` : undefined}>
      {[0, 90, 180, 270].map((a) => (
        <ellipse key={a} className="bd-pr" cx="24" cy={y - 6} rx="3.1" ry="5.4" transform={`rotate(${a} 24 ${y})`} />
      ))}
      {[0, 90, 180, 270].map((a) => (
        <ellipse key={`i${a}`} className="bd-gr" cx="24" cy={y - 6.4} rx="1.1" ry="2.8" transform={`rotate(${a} 24 ${y})`} />
      ))}
      <circle className="bd-gr" cx="24" cy={y} r="2.6" />
      <circle className="bd-au" cx="24" cy={y} r="1.6" />
      {[45, 135, 225, 315].map((a) => (
        <circle key={`d${a}`} className="bd-pr" cx="24" cy={y - 8.5} r="0.9" transform={`rotate(${a} 24 ${y})`} />
      ))}
    </g>
  )
  const seam = (y: number) => (
    <g key={`s${y}`}>
      <circle className="bd-pr" cx="20" cy={y} r="1" />
      <circle className="bd-pr" cx="24" cy={y} r="1.3" />
      <circle className="bd-pr" cx="28" cy={y} r="1" />
    </g>
  )
  const dots = (x: number) =>
    [3, 9, 15, 21, 27, 33, 39, 45, 51, 57, 63, 69].map((y) => <circle key={`e${x}-${y}`} className="bd-pr" cx={x} cy={y} r="1.2" />)
  return (
    <>
      <rect className="bd-gr" width="48" height="72" />
      {dots(4.5)}
      {dots(43.5)}
      <rect className="bd-pr" x="8" width="0.8" height="72" />
      <rect className="bd-pr" x="39.2" width="0.8" height="72" />
      <rect className="bd-au" x="10" width="0.5" height="72" />
      <rect className="bd-au" x="37.5" width="0.5" height="72" />
      {flower(18, false)}
      {flower(54, true)}
      {[0, 36, 72].map(seam)}
    </>
  )
}
