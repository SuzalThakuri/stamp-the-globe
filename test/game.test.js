import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { makeMatcher, norm } from '../src/match.js'
import { buildLand, contains } from '../src/land.js'
const countries = JSON.parse(fs.readFileSync(new URL('../src/data/countries.json', import.meta.url)))
const m = makeMatcher(countries), all = new Set(countries.map(c => c.id))
const id = s => m.submit(s)?.id

test('every country is accepted by its own name', () => { for (const c of countries) assert.equal(id(c.name), c.id, c.name) })
test('no alias points at two countries', () => {
  const seen = new Map()
  for (const c of countries) for (const a of [c.name, ...c.aliases]) { const k = norm(a); assert.ok(!seen.has(k) || seen.get(k) === c.id, `${a}: ${seen.get(k)} / ${c.id}`); seen.set(k, c.id) }
})
test('names are accepted as you type, and never leave letters behind', () => {
  const live = (t, open = all) => { const r = m.live(t, open); return r && !r.wait ? r.hit.id : null }
  assert.equal(live('niger'), null); assert.equal(m.submit('niger').id, 'NE'); assert.equal(live('Peru'), 'PE'); assert.equal(live('peru', new Set()), null)
  assert.equal(live('niger', new Set(['NE'])), null) // Nigeria already named: retyping it must not score Niger
  for (const c of countries) for (const full of [c.name, ...c.aliases]) {
    let box = '', got = null, before = ''
    for (const ch of full) {
      box += ch
      if (got) { const t = m.tail(before, box); if (t === 'done') box = ''; if (t) continue }
      else if (live(box)) { got = live(box); before = box; box = '' }
    }
    if (!got) { got = m.submit(box)?.id; box = '' }
    assert.equal(got, c.id, full)
    if (!norm(full).startsWith(norm(c.name)) || norm(full).startsWith(norm(c.name) + ' ')) assert.equal(box.trim(), '', `${full} left "${box}"`)
  }
})
test('names people really type', () => {
  const want = { usa: 'US', america: 'US', uk: 'GB', 'great britain': 'GB', uae: 'AE', drc: 'CD', 'democratic republic of the congo': 'CD', 'congo drc': 'CD', burma: 'MM', holland: 'NL', 'czech republic': 'CZ', czechia: 'CZ', swaziland: 'SZ', 'ivory coast': 'CI', 'cape verde': 'CV', 'cabo verde': 'CV', 'east timor': 'TL', macedonia: 'MK', vatican: 'VA', turkey: 'TR', turkiye: 'TR', 'saint vincent and grenadines': 'VC', 'st kitts and nevis': 'KN', 'sao tome': 'ST', bosnia: 'BA', trinidad: 'TT', png: 'PG', morroco: 'MA', phillipines: 'PH' }
  for (const [t, i] of Object.entries(want)) assert.equal(id(t), i, t)
  for (const t of ['england', 'scotland', 'wales', 'greenland', 'puerto rico', 'hong kong', 'antarctica', 'africa', 'europe', 'asia', 'congo', 'korea', 'tibet', 'bermuda', 'aruba']) assert.equal(id(t), undefined, t)
})
test('typos, accents and lookalikes', () => {
  assert.equal(id('Kyrgystan'), 'KG'); assert.equal(id('cote divoire'), 'CI'); assert.equal(id('St. Lucia'), 'LC')
  assert.equal(id('Austria'), 'AT'); assert.equal(id('Australia'), 'AU'); assert.equal(id('iram'), undefined); assert.equal(id('narnia'), undefined)
})
test('every card is complete', () => {
  assert.equal(countries.length, 197)
  for (const c of countries) {
    assert.equal(c.famous.length, 4, c.name)
    for (const k of ['animal', 'landmark', 'dish']) assert.ok(c[k]?.name && c[k].img, `${c.name} ${k}`)
    assert.ok(c.fact && c.hint, c.name)
    for (const a of [c.name, ...c.aliases]) assert.ok(!` ${norm(c.hint)} `.includes(` ${norm(a)} `), `hint gives away ${c.name}`)
    assert.ok(['official', 'traditional', 'associated'].includes(c.animal.status), c.name)
  }
})
test('country tops cover their whole outline, with no holes', () => {
  const shapes = JSON.parse(fs.readFileSync(new URL('../public/shapes.json', import.meta.url)))
  const area = r => r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y }, 0) / 2
  for (const [id, g] of Object.entries(shapes)) {
    const want = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).reduce((s, p) => s + p.reduce((t, r, i) => t + (i ? -1 : 1) * Math.abs(area(r)), 0), 0)
    const { uv, side, index } = buildLand(g); let got = 0
    for (let i = 0; i < index.length; i += 3) { const t = index.slice(i, i + 3); if (!side[t[0]]) got += Math.abs(area(t.map(k => [uv[k * 2] * 360 - 180, uv[k * 2 + 1] * 180 - 90]))) }
    assert.ok(Math.abs(got - want) < want * 0.002 + 0.001, `${id}: ${got} of ${want}`)
  }
  assert.ok(contains(shapes.FR, 2.3, 48.8)); assert.ok(!contains(shapes.ZA, 28.3, -29.5)); assert.ok(contains(shapes.LS, 28.3, -29.5)); assert.ok(contains(shapes.RU, -175, 66.5))
})
