export const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/['’‘`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  .replace(/^the /, '').replace(/^st /, 'saint ')

// Edit distance; adjacent swaps count as one slip.
export function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}

export function makeMatcher(countries) {
  const names = new Map()
  // Real names win over anyone else's alias.
  for (const c of countries) for (const a of c.aliases) names.set(norm(a), c)
  for (const c of countries) names.set(norm(c.name), c)
  const keys = [...names.keys()]
  return {
    names,
    // Exact hit while typing. Waits for Enter if the text could still grow into another country (Niger, Nigeria)
    // or is only a short form of this one (us, usa). A full proper name never waits for its own longer form.
    live(text, open) {
      const t = norm(text), hit = names.get(t)
      if (!hit || !open.has(hit.id)) return null
      const proper = t === norm(hit.name)
      return { hit, wait: keys.some(k => k !== t && k.startsWith(t) && (names.get(k) !== hit || !proper)) }
    },
    // After "united states" is accepted, " of america" is the end of that answer, not the start of the next.
    tail(before, text) {
      if (!/^\s/.test(text)) return null
      const t = norm(before + text)
      return names.has(t) && t !== norm(before) ? 'done' : keys.some(k => k.startsWith(t)) ? 'more' : null
    },
    // On Enter: exact, else one unambiguous near miss.
    submit(text) {
      const t = norm(text)
      if (names.has(t)) return names.get(t)
      const max = t.length >= 8 ? 2 : t.length >= 5 ? 1 : 0
      if (!max) return null
      let best = max + 1, hits = new Set()
      for (const k of keys) {
        if (Math.abs(k.length - t.length) > max || k.length < 5) continue
        const n = distance(t, k)
        if (n < best) { best = n; hits = new Set() }
        if (n === best && n <= max) hits.add(names.get(k))
      }
      return hits.size === 1 ? [...hits][0] : null
    },
  }
}
