// Merges researched cards + base country data into src/data/. Run: npm run data
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { merge } from 'topojson-client'
import { presimplify, simplify } from 'topojson-simplify'
import { geoArea, geoCircle } from 'd3-geo'
const require = createRequire(import.meta.url)
const read = f => JSON.parse(fs.readFileSync(f))

const base = require('world-countries')
const all = base.filter(c => c.unMember || ['VA', 'PS', 'XK', 'TW'].includes(c.cca2))
const byA3 = Object.fromEntries(all.map(c => [c.cca3, c.cca2]))
const cards = Object.assign({}, ...fs.readdirSync('data/parts').filter(f => f.endsWith('.json')).map(f => read(`data/parts/${f}`)))
const SECTION = c => c.region === 'Americas' ? (c.subregion === 'South America' ? 'south-america' : 'north-america') : c.region.toLowerCase()

// Lead photos, resolved once here and cached in data/photos.json, so the game makes no API calls.
const img = fs.existsSync('data/photos.json') ? read('data/photos.json') : {}
const titles = [...new Set(Object.values(cards).flatMap(c => [c.animal.wiki, c.landmark.wiki, c.dish.wiki]))].filter(t => !img[t])
const batches = []
for (let i = 0; i < titles.length; i += 50) batches.push(titles.slice(i, i + 50))
for (const b of batches) {
  const u = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', redirects: 1, prop: 'pageimages', piprop: 'thumbnail', pithumbsize: 500, pilimit: 50, format: 'json', formatversion: 2, titles: b.join('|') })
  let r
  for (let i = 0; i < 5; i++) {
    r = await fetch(u, { headers: { 'User-Agent': 'GlobeGameBuilder/1.0' } })
    if (r.status !== 429) break
    await new Promise(ok => setTimeout(ok, 1000 * Math.min(+r.headers.get('retry-after') || 5, 60)))
  }
  if (!r.ok) throw new Error(`Wikipedia ${r.status}`)
  const { query: q } = await r.json()
  const hop = Object.fromEntries([...(q.normalized ?? []), ...(q.redirects ?? [])].map(x => [x.from, x.to]))
  const src = Object.fromEntries(q.pages.map(p => [p.title, p.thumbnail?.source]))
  for (const t of b) { let x = t; while (hop[x] && hop[x] !== x) x = hop[x]; img[t] = src[x] }
  fs.writeFileSync('data/photos.json', JSON.stringify(img, null, 1))
}

// Shared borders are thinned together, so neighbours still meet. 0.001 sq degrees is about the detail the 8K imagery can show.
const topo = simplify(presimplify(require('world-atlas/countries-10m.json')), 0.001)
const geoms = topo.objects.countries.geometries
const extra = { SO: ['Somaliland'], CY: ['N. Cyprus', 'Cyprus U.N. Buffer Zone'], XK: ['Kosovo'], KZ: ['Baikonur'], CU: ['USNB Guantanamo Bay'] }
const WIDE = new Set(['KI', 'TO', 'FM', 'PW', 'SC', 'MV', 'MH', 'TV', 'NR'])
const shapes = {}, out = []
for (const c of all) {
  const id = c.cca2, card = cards[id]
  let [lat, lng] = c.latlng, geometry
  const token = c.area < 1200 // too small to see or click: shown as a round flag token
  if (token) geometry = geoCircle().center([lng, lat]).radius(WIDE.has(id) ? 1.1 : id === 'VA' || id === 'SM' || id === 'MC' ? 0.28 : 0.38).precision(6)()
  else {
    const g = merge(topo, geoms.filter(g => (c.ccn3 && g.id === c.ccn3) || extra[id]?.includes(g.properties.name)))
    if (!g.coordinates.length) throw new Error('no shape ' + id)
    const parts = g.coordinates.map(p => [geoArea({ type: 'Polygon', coordinates: p }), p]).sort((a, b) => b[0] - a[0])
    geometry = { type: 'MultiPolygon', coordinates: parts.filter(([a], i) => !i || a > 2e-6).map(p => p[1]) }
    geometry.coordinates = geometry.coordinates.map(p => {
      // An outline that jumps across the date line continues past 180 instead.
      const wraps = p[0].some((q, i) => i && Math.abs(q[0] - p[0][i - 1][0]) > 180)
      return p.map(r => r.map(([x, y]) => [+(wraps && x < 0 ? x + 360 : x).toFixed(3), +y.toFixed(3)]))
    })
  }
  shapes[id] = geometry
  if (!card) { console.warn('no card yet:', id); }
  const pic = o => o && { ...o, img: img[o.wiki] }
  out.push({
    id, name: { CD: 'DR Congo', CG: 'Republic of the Congo' }[id] ?? c.name.common, section: SECTION(c), token, lat, lng, area: c.area,
    capital: c.capital.join(', ') || 'No official capital', languages: Object.values(c.languages), currency: Object.values(c.currencies)[0]?.name ?? '',
    neighbours: c.borders.map(b => byA3[b]).filter(Boolean),
    aliases: card?.aliases ?? [], animal: pic(card?.animal), landmark: pic(card?.landmark), dish: pic(card?.dish),
    famous: card?.famous ?? [], fact: card?.fact ?? '', hint: card?.hint ?? '',
  })
  fs.copyFileSync(require.resolve(`flag-icons/flags/4x3/${id.toLowerCase()}.svg`), `public/flags/${id}.svg`)
}
out.sort((a, b) => a.name.localeCompare(b.name))
fs.mkdirSync('src/data', { recursive: true })
fs.writeFileSync('src/data/countries.json', JSON.stringify(out))
fs.writeFileSync('public/shapes.json', JSON.stringify(shapes))
console.log(out.length, 'countries;', Object.values(shapes).reduce((n, g) => n + (g.type === 'Polygon' ? 1 : g.coordinates.length), 0), 'polygons;',
  'photos missing:', out.flatMap(c => ['animal', 'landmark', 'dish'].filter(k => !c[k]?.img).map(k => `${c.id}.${k}`)).join(' ') || 'none')
