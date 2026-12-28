// Turns a country's lng/lat outline into one watertight mesh: a curved top, side walls, and border segments.
import earcut from 'earcut'

const D = Math.PI / 180
export const unit = (lng, lat) => [Math.cos(lat * D) * Math.sin(lng * D), Math.sin(lat * D), Math.cos(lat * D) * Math.cos(lng * D)]
const span = (a, b) => Math.max(Math.abs(a[0] - b[0]) * Math.cos((a[1] + b[1]) / 2 * D), Math.abs(a[1] - b[1]))
const EDGE = 1.5, INNER = 3 // degrees; border edges stay whole when the inside is split, so no cracks open
const seam = (a, b) => Math.abs(a[0]) > 179.98 && Math.abs(b[0]) > 179.98 // map cut along the date line, not a border

export function buildLand(geometry) {
  const pos = [], uv = [], top = [], side = [], index = [], lines = []
  const add = (p, t, s = 0) => { pos.push(...unit(p[0], p[1])); uv.push(p[0] / 360 + 0.5, p[1] / 180 + 0.5); top.push(t); side.push(s); return top.length - 1 }
  for (const poly of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) {
    const rings = poly.map(ring => ring.slice(0, -1).flatMap((a, i) => {
      const b = ring[i + 1], n = Math.max(1, Math.ceil(span(a, b) / EDGE))
      return Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
    }))
    const pts = rings.flat(), holes = []
    rings.reduce((n, r, i) => { if (i) holes.push(n); return n + r.length }, 0)
    const id = pts.map(p => add(p, 1)), mids = new Map()
    const mid = (a, b) => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`
      if (!mids.has(k)) { pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2]); id.push(add(pts.at(-1), 1)); mids.set(k, pts.length - 1) }
      return mids.get(k)
    }
    const flat = earcut(pts.flat(), holes), stack = []
    for (let i = 0; i < flat.length; i += 3) stack.push([flat[i], flat[i + 1], flat[i + 2]])
    while (stack.length) {
      const t = stack.pop(), long = [0, 1, 2].map(i => span(pts[t[i]], pts[t[(i + 1) % 3]])), m = long.indexOf(Math.max(...long))
      if (long[m] <= INNER) { index.push(id[t[0]], id[t[1]], id[t[2]]); continue }
      const [a, b, c] = [t[m], t[(m + 1) % 3], t[(m + 2) % 3]], x = mid(a, b)
      stack.push([a, x, c], [x, b, c])
    }
    for (const r of rings) r.forEach((a, i) => {
      const b = r[(i + 1) % r.length]
      if (seam(a, b)) return
      const [a1, b1, a0, b0] = [add(a, 1, 1), add(b, 1, 1), add(a, 0, 1), add(b, 0, 1)]
      index.push(a1, a0, b1, b1, a0, b0); lines.push(...unit(...a), ...unit(...b))
    })
  }
  return { pos, uv, top, side, index, lines }
}

// Even-odd test over all rings, so lakes and enclaves count as outside.
export const contains = (geometry, lng, lat) => hit(geometry, lng, lat) || hit(geometry, lng + 360, lat)
function hit(geometry, lng, lat) {
  let inside = false
  for (const poly of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) for (const r of poly)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > lat) !== (r[j][1] > lat) && lng < (r[j][0] - r[i][0]) * (lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside
  return inside
}
