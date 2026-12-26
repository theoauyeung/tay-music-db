export interface Tile { x: number; y: number; w: number; h: number }

/** Rectangles in proportion to `values` (largest first), kept as square as possible, filling width × height. Squarified treemap, Bruls et al. 2000. */
export function squarify(values: number[], width: number, height: number): Tile[] {
  const total = values.reduce((s, v) => s + v, 0)
  if (!(total > 0)) return []
  const areas = values.map(v => v / total * width * height), out: Tile[] = []
  let x = 0, y = 0, w = width, h = height
  for (let i = 0; i < areas.length;) {
    const side = Math.min(w, h)
    const worst = (row: number[]) => { const s = row.reduce((a, b) => a + b, 0); return Math.max(side * side * row[0] / (s * s), s * s / (side * side * row[row.length - 1])) }
    let n = 1
    while (i + n < areas.length && worst(areas.slice(i, i + n + 1)) <= worst(areas.slice(i, i + n))) n++
    const row = areas.slice(i, i + n), depth = row.reduce((a, b) => a + b, 0) / side
    let along = 0
    for (const a of row) {
      const length = a / depth
      out.push(w >= h ? { x, y: y + along, w: depth, h: length } : { x: x + along, y, w: length, h: depth })
      along += length
    }
    if (w >= h) { x += depth; w -= depth } else { y += depth; h -= depth }
    i += n
  }
  return out
}
