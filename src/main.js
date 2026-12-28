import '@fontsource-variable/sofia-sans'
import '@fontsource-variable/sofia-sans-extra-condensed'
import { geoPath, geoAzimuthalEqualArea } from 'd3-geo'
import countries from './data/countries.json'
import { createGlobe, calm } from './globe.js'
import { makeMatcher, norm } from './match.js'
import { sfx, toggleMute, isMuted } from './sound.js'

const $ = id => document.getElementById(id)
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const SECTIONS = {
  africa: { name: 'Africa', color: '#f2a51e', ink: '#1a1405', view: { lat: 3, lng: 18, altitude: 1.75 } },
  asia: { name: 'Asia', color: '#d22f4b', ink: '#fff', view: { lat: 32, lng: 86, altitude: 1.75 } },
  europe: { name: 'Europe', color: '#2f55d4', ink: '#fff', view: { lat: 53, lng: 16, altitude: 0.95 } },
  'north-america': { name: 'North America', color: '#147a60', ink: '#fff', view: { lat: 32, lng: -92, altitude: 1.6 } },
  'south-america': { name: 'South America', color: '#7a3fb0', ink: '#fff', view: { lat: -20, lng: -60, altitude: 1.5 } },
  oceania: { name: 'Oceania', color: '#0d7694', ink: '#fff', view: { lat: -14, lng: 160, altitude: 1.7 } },
  world: { name: 'Whole world', color: '#f4f7fb', ink: '#0d1c45', view: { lat: 18, lng: 15, altitude: 2.3 } },
}
const byId = new Map(countries.map(c => [c.id, c]))
const inSection = s => countries.filter(c => s === 'world' || c.section === s)
const matcher = makeMatcher(countries)
const best = (() => { try { const b = JSON.parse(localStorage.getItem('stg-best')); return b && typeof b === 'object' && !Array.isArray(b) ? b : {} } catch { return {} } })()
const bestKey = (section, timed) => timed ? section : `${section}-relaxed` // games without a clock keep their own record

const S = { mode: 'loading', section: null, pool: [], open: new Set(), found: new Set(), left: 0, timed: true, score: 0, streak: 0, lastHit: 0, hover: null, card: null }
let globe

// ---------- globe styling ----------
function style(c) {
  const sec = SECTIONS[c.section], mine = S.section === 'world' || c.section === S.section
  const lifted = { color: sec.color, flag: true, alpha: 1, up: S.card === c.id ? 0.05 : 0.02, line: 0.4 }
  if (S.mode === 'home') return { color: sec.color, alpha: 0.2, line: 0.2 }
  if (S.mode === 'explore') return S.card === c.id || S.seen?.has(c.id) ? lifted : { color: sec.color, alpha: 0.05, line: 0.38 }
  if (!mine) return { alpha: 0, line: 0.06 }
  if (S.found.has(c.id)) return lifted
  if (S.mode === 'done') return { ...lifted, color: '#5b5870', miss: true, up: S.card === c.id ? 0.045 : 0.006 }
  return { color: sec.color, alpha: 0.34, line: 0.5 }
}
const repaint = () => globe.paint(style)

// ---------- modes ----------
function setMode(m) {
  clearTimeout(S.end); S.tail = null
  S.mode = m; document.body.dataset.mode = m
  $('home').hidden = m !== 'home'; $('play').hidden = !['play', 'explore', 'done'].includes(m)
  $('result').hidden = $('back').hidden = $('drop').hidden = $('tip').hidden = true
  const play = m === 'play', ex = m === 'explore'
  for (const id of ['hud-count', 'album']) $(id).hidden = ex
  for (const id of ['hint', 'finish']) $(id).hidden = !play
  $('hud-score').hidden = ex; $('hud-time').hidden = ex || !S.timed
  $('answer').hidden = m === 'done'
  $('guess-label').textContent = ex ? 'Fly to a country' : 'Name a country'
  $('guess').value = ''; say('')
  globe.mode(m); closeCard(); repaint()
}
function goHome() { const from = S.section; S.section = null; setMode('home'); drawSections(); homeView(); $('sections').querySelector(`[data-s="${from}"]`)?.focus({ preventScroll: true }) }
function start(section) {
  const pool = inSection(section)
  Object.assign(S, { section, pool, open: new Set(pool.map(c => c.id)), found: new Set(), score: 0, streak: 0, lastHit: 0, timed: !$('relaxed').checked, left: Math.min(pool.length * 10 + 20, 1200) })
  $('hud-title').textContent = SECTIONS[section].name
  document.body.style.setProperty('--ink', SECTIONS[section].color)
  drawAlbum(); setMode('play'); hud(); place()
  globe.fly(phone(SECTIONS[section].view), 1800)
  $('guess').focus({ preventScroll: true })
}
const wide = () => innerWidth > 760 && innerWidth > innerHeight
function homeView(ms = 1600) { place(); globe.fly({ lat: 18, lng: 20, altitude: wide() ? 2.1 : Math.min(4.2, Math.max(2.1, 2.7 / (innerWidth / innerHeight) - 1)) }, ms) }
const phone = v => ({ ...v, altitude: v.altitude * Math.min(1.75, Math.max(1, 0.8 / (innerWidth / innerHeight))) })
// Keeps the globe centred in whatever space the panels leave free.
function place() {
  const w = innerWidth, h = innerHeight
  if (S.mode === 'home') globe.offset(wide() ? w * 0.13 : 0, h * (wide() ? -0.08 : 0.04))
  else if (S.card) w > 760 ? globe.offset(-Math.max(380, Math.min(460, w * 0.36)) / 2, 0) : globe.offset(0, -h * 0.27)
  else if (!$('result').hidden) wide() ? globe.offset(-w * 0.16, 0) : globe.offset(0, -h * 0.16)
  else globe.offset(0, 0)
}
function explore() {
  Object.assign(S, { section: 'world', seen: new Set() })
  $('hud-title').textContent = 'Explore'
  document.body.style.setProperty('--ink', '#f4f7fb')
  setMode('explore'); place(); globe.fly(phone(SECTIONS.world.view)); $('guess').focus({ preventScroll: true })
}
function showResult() { closeCard(); $('back').hidden = true; $('result').hidden = false; place(); $('result-title').focus({ preventScroll: true }) }
function hideResult() { $('result').hidden = true; $('back').hidden = false; place() }
function finish() {
  if (S.mode !== 'play') return
  const n = S.found.size, total = S.pool.length, key = bestKey(S.section, S.timed), old = best[key], all = n === total
  const record = n > 0 && (!old || n > old.n || (n === old.n && S.score > old.score))
  if (record) { best[key] = { n, score: S.score }; try { localStorage.setItem('stg-best', JSON.stringify(best)) } catch { /* private window: the best score just is not kept */ } }
  setMode('done'); hud(); drawAlbum()
  $('result').hidden = false
  $('result-title').textContent = all ? `You named all ${total}` : `You named ${n} of ${total}`
  $('result-text').textContent = `${S.score.toLocaleString('en')} points.${record && old ? ' That beats your best.' : ''} ${all ? `${SECTIONS[S.section].name} is complete.` : `The ${total - n} you missed ${total - n === 1 ? 'is' : 'are'} faded on the globe. Select any country to open its stamp.`}`
  $('look').hidden = all; $('again').className = all ? 'plain' : 'solid'; $('other').className = all ? 'solid' : 'plain'
  $('prize').innerHTML = all ? sectionStamp(S.section) + mark('prize', `Complete, ${new Date().toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}`, total) : ''
  place()
  $('result-title').focus({ preventScroll: true })
  globe.fly(phone(SECTIONS[S.section].view), 1500)
  if (all) { sfx.win(); const pool = S.pool; pool.slice(0, 40).forEach((c, i) => setTimeout(() => { if (S.pool === pool && S.mode === 'done') globe.burst(c.id, 70) }, i * 90)) }
}

// ---------- answering ----------
let sayT
function say(t, bad, quiet) { $('say').textContent = t; $('say').classList.toggle('sr', !!quiet); clearTimeout(sayT); if (t) sayT = setTimeout(() => { $('say').textContent = '' }, 7000); if (bad) { sfx.no(); if (!calm) $('answer').animate([{ transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'none' }], 220) } }
function hit(c) {
  const now = performance.now()
  S.streak = now - S.lastHit < 6000 ? S.streak + 1 : 1; S.lastHit = now
  S.score += 100 * Math.min(S.streak, 5)
  S.found.add(c.id); S.open.delete(c.id)
  $('guess').value = ''; say(`${c.name}. ${S.found.size} of ${S.pool.length}.`, false, true); $('tip').hidden = true
  sfx.hit(S.streak - 1); repaint(); globe.nudge(c.id); globe.ring(c.id); globe.burst(c.id); slot(c); hud(); drop(c)
  if (!S.open.size) S.end = setTimeout(finish, 900)
}
let dropT
function drop(c) {
  const d = $('drop')
  d.style.setProperty('--ink', SECTIONS[c.section].color)
  d.innerHTML = `<span class="stamp"><img src="./flags/${c.id}.svg" alt=""></span><span><b>${esc(c.name)}</b>${S.streak > 1 ? `<i>${Math.min(S.streak, 5)}x points</i>` : ''}<small>${esc(c.fact)}</small></span>`
  d.setAttribute('aria-label', `Open the ${c.name} stamp`)
  d.onclick = () => openCard(c.id); d.hidden = false
  if (!calm) d.animate([{ transform: 'translateY(-40px) rotate(-9deg) scale(1.5)', opacity: 0 }, { transform: 'rotate(1deg) scale(.97)', opacity: 1, offset: 0.7 }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' })
  clearTimeout(dropT); dropT = setTimeout(() => { d.hidden = true }, 6000)
}
let waitT
$('guess').addEventListener('input', e => {
  clearTimeout(waitT); if (S.mode !== 'play') return
  const text = e.target.value, tail = S.tail && matcher.tail(S.tail, text)
  if (tail === 'done') e.target.value = ''
  if (tail) return
  S.tail = null
  const m = matcher.live(text, S.open); if (!m) return
  if (m.wait) waitT = setTimeout(() => say(`Press Enter for ${m.hit.name}.`), 600)
  else { hit(m.hit); S.tail = text }
})
const WHICH = { congo: 'Which Congo? Type DR Congo or Republic of the Congo.', korea: 'Which Korea? Type North Korea or South Korea.' }
$('answer').addEventListener('submit', e => {
  e.preventDefault()
  clearTimeout(waitT)
  const text = $('guess').value; if (!text.trim()) return
  if (S.tail && matcher.tail(S.tail, text)) { $('guess').value = ''; S.tail = null; return }
  if (WHICH[norm(text)]) return say(WHICH[norm(text)])
  const c = matcher.submit(text)
  if (S.mode === 'explore') { if (c) { $('guess').value = ''; openCard(c.id) } else say(`No country found for “${text}”. Check the spelling.`, true); return }
  if (!c) return say(`“${text}” is not a country on this map. Check the spelling.`, true)
  if (S.open.has(c.id)) return hit(c)
  $('guess').select()
  say(S.found.has(c.id) ? `You already have ${c.name}.` : `${c.name} is in ${SECTIONS[c.section].name}, not here.`, true)
})
function hint(c) {
  c ??= [...S.open].map(id => byId.get(id))[Math.random() * S.open.size | 0]; if (!c) return
  closeCard(); $('drop').hidden = true
  const cost = S.timed ? 10 : 0; S.left = Math.max(Math.min(1, S.left), S.left - cost); S.streak = 0; sfx.hint(); hud()
  globe.nudge(c.id); globe.ring(c.id, true)
  say(`Starts with ${c.name[0]}, ${c.name.replace(/[^\p{L}]/gu, '').length} letters. ${c.hint}${/[.!?]$/.test(c.hint) ? '' : '.'}${cost ? ' Cost: 10 seconds.' : ''}`); clearTimeout(sayT)
  $('guess').focus({ preventScroll: true })
}

// ---------- HUD and album ----------
function hud() {
  $('hud-count').textContent = `${S.found.size} of ${S.pool.length}`
  $('hud-score').textContent = `${S.score.toLocaleString('en')} points`
  const t = Math.max(0, Math.ceil(S.left)); $('hud-time').textContent = `${t / 60 | 0}:${String(t % 60).padStart(2, '0')}`
  $('hud-time').classList.toggle('low', t <= 20 && S.mode === 'play')
}
const slotInner = c => {
  const known = S.found.has(c.id) || S.mode === 'done'
  return { html: known ? `<img src="./flags/${c.id}.svg" alt="">` : '', label: known ? c.name : `Space ${S.pool.indexOf(c) + 1}, empty. Get a hint`, cls: S.found.has(c.id) ? 'got' : known ? 'missed' : '' }
}
function drawAlbum() { $('album').innerHTML = S.pool.map(c => { const s = slotInner(c); return `<button data-id="${c.id}" class="${s.cls}" title="${esc(s.label)}" aria-label="${esc(s.label)}">${s.html}</button>` }).join(''); $('album').classList.toggle('many', S.pool.length > 60) }
function slot(c) { const b = $('album').querySelector(`[data-id="${c.id}"]`), s = slotInner(c); b.innerHTML = s.html; b.className = s.cls; b.title = s.label; b.setAttribute('aria-label', s.label); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
$('album').addEventListener('click', e => { const b = e.target.closest('button'); if (b) pick(byId.get(b.dataset.id)) })

function pick(c) {
  if (S.mode === 'home') return start(c.section)
  if (S.mode === 'explore' || S.mode === 'done' || S.found.has(c.id)) return (S.mode !== 'done' || S.pool.includes(c)) && openCard(c.id)
  if (S.mode === 'play' && S.open.has(c.id)) hint(c)
}

// ---------- country card ----------
const STATUS = { official: 'National animal', traditional: 'Traditional national animal', associated: 'Local icon, not a national animal' }
const wiki = t => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replaceAll(' ', '_'))}`
const photo = (o, cap) => `<figure><a class="stamp" href="${wiki(o.wiki)}" target="_blank" rel="noopener" aria-label="${esc(o.name)} on Wikipedia"><img src="${esc(o.img)}" alt="${esc(o.name)}" loading="lazy"></a><figcaption><b>${esc(o.name)}</b>${cap}</figcaption></figure>`
// A round postmark, with lettering that runs around the ring.
const mark = (key, ring, mid) => `<svg class="mark" viewBox="0 0 120 120" aria-hidden="true"><defs><path id="arc-${key}" d="M60 60m-41 0a41 41 0 1 1 82 0a41 41 0 1 1-82 0"/></defs><circle cx="60" cy="60" r="55"/><circle cx="60" cy="60" r="33"/><text><textPath href="#arc-${key}" textLength="245">${esc(ring)}</textPath></text><text x="60" y="68" class="iso">${mid}</text></svg>`
function openCard(id) {
  const c = byId.get(id), sec = SECTIONS[c.section]
  S.card = id; if (S.mode === 'explore') S.seen.add(id)
  const near = c.neighbours.filter(n => S.mode !== 'play' || S.found.has(n))
  const el = $('card'); el.style.setProperty('--ink', sec.color); el.style.setProperty('--on', sec.ink)
  el.innerHTML = `
    <button class="close" aria-label="Close">Close</button>
    <header>
      <span class="stamp flag"><img src="./flags/${id}.svg" alt="Flag of ${esc(c.name)}"></span>
      ${mark('card', `${c.capital.split(',')[0]}, ${sec.name}`, id)}
      <h2 id="card-name" tabindex="-1">${esc(c.name)}</h2>
    </header>
    ${c.animal ? photo(c.animal, `<span class="status">${STATUS[c.animal.status]}</span><span>${esc(c.animal.note)}</span>`) : ''}
    <h3>Famous for</h3><ul class="famous">${c.famous.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
    <div class="pair">${c.landmark ? photo(c.landmark, '<span>Place to see</span>') : ''}${c.dish ? photo(c.dish, '<span>Thing to taste</span>') : ''}</div>
    <h3>Did you know?</h3><p>${esc(c.fact)}</p>
    <dl><dt>Capital</dt><dd>${esc(c.capital)}</dd><dt>Languages</dt><dd>${esc(c.languages.slice(0, 5).join(', '))}${c.languages.length > 5 ? ` and ${c.languages.length - 5} more` : ''}</dd><dt>Currency</dt><dd>${esc(c.currency)}</dd><dt>Area</dt><dd>${c.area.toLocaleString('en')} km²</dd></dl>
    ${near.length ? `<h3>Hop next door</h3><div class="near">${near.map(n => `<button data-go="${n}"><img src="./flags/${n}.svg" alt="">${esc(byId.get(n).name)}</button>`).join('')}</div>` : ''}
    <small>Photos from Wikipedia. Select one for its article and credits.</small>`
  el.hidden = false; el.scrollTop = 0; $('drop').hidden = $('result').hidden = $('back').hidden = $('tip').hidden = true; clearTimeout(S.end)
  document.body.classList.add('carded')
  el.querySelectorAll('img').forEach(i => i.addEventListener('error', () => i.closest('.stamp')?.classList.add('gone')))
  place()
  repaint(); globe.flyTo(id); globe.burst(id, 90)
  $('card-name').focus({ preventScroll: true })
}
function closeCard() {
  if (!S.card) return
  const was = S.card
  S.card = null; $('card').hidden = true; document.body.classList.remove('carded')
  place(); repaint()
  if (S.mode === 'done') { $('back').hidden = false; $('album').querySelector(`[data-id="${was}"]`)?.focus({ preventScroll: true }) }
  if (S.mode === 'play' && !S.open.size) return finish()
  if (S.mode === 'play') globe.fly(phone(SECTIONS[S.section].view), 900)
  if (S.mode === 'play' || S.mode === 'explore') $('guess').focus({ preventScroll: true })
}
$('card').addEventListener('click', e => {
  const go = e.target.closest('[data-go]')
  if (go) return openCard(go.dataset.go)
  if (e.target.closest('.close')) closeCard()
})

// ---------- home stamps ----------
const face = k => `<span class="face"><svg viewBox="0 0 120 120" aria-hidden="true">${sil(k)}</svg><span class="worth">${inSection(k).length}</span><span class="name">${SECTIONS[k].name}</span></span>`
const inkOf = k => `--ink:${SECTIONS[k].color};--on:${SECTIONS[k].ink}`
const sectionStamp = k => `<span class="stamp section" style="${inkOf(k)}" aria-hidden="true">${face(k)}</span>`
function drawSections() {
  $('sections').innerHTML = Object.entries(SECTIONS).map(([k, s]) => {
    const total = inSection(k).length, b = best[bestKey(k, !$('relaxed').checked)], full = b?.n === total
    return `<button data-s="${k}" style="${inkOf(k)}" class="stamp section" aria-label="${s.name}, ${total} countries${b ? full ? ', complete' : `, best ${b.n}` : ''}">${face(k)}${b ? `<span class="best${full ? ' full' : ''}">${full ? 'Complete' : `Best ${b.n}`}</span>` : ''}</button>`
  }).join('')
}
$('relaxed').addEventListener('change', drawSections)
const silCache = {}
function sil(k) {
  if (k === 'world') return '<g fill="none" stroke="currentColor" stroke-width="4"><circle cx="60" cy="56" r="38"/><ellipse cx="60" cy="56" rx="17" ry="38"/><path d="M22 56h76M28 37h64M28 75h64"/></g>'
  const v = SECTIONS[k].view, fc = { type: 'FeatureCollection', features: inSection(k).filter(c => !(k === 'europe' && c.id === 'RU')).map(c => { const g = globe.byId.get(c.id).geometry; return { type: 'Feature', geometry: k === 'europe' && g.type === 'MultiPolygon' ? { type: 'Polygon', coordinates: g.coordinates[0] } : g } }) }
  return silCache[k] ??= `<path fill="currentColor" d="${geoPath(geoAzimuthalEqualArea().rotate([-v.lng, -v.lat]).fitExtent([[8, 8], [112, 104]], fc)).digits(1)(fc)}"/>`
}
const lightUp = s => globe?.hover(c => !!s && (s === 'world' || c.section === s))
$('sections').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) start(b.dataset.s) })
for (const [ev, on] of [['pointerover', 1], ['focusin', 1], ['pointerleave', 0], ['focusout', 0]]) $('sections').addEventListener(ev, e => {
  const s = on ? e.target.closest('[data-s]')?.dataset.s : null; lightUp(s); if (s && s !== 'world' && S.mode === 'home' && ev === 'pointerover' && s !== S.peek) globe.fly({ lat: SECTIONS[s].view.lat, lng: SECTIONS[s].view.lng }, 900); S.peek = s
})

// ---------- controls ----------
$('explore').onclick = explore; $('leave').onclick = goHome; $('other').onclick = goHome; $('again').onclick = () => start(S.section)
$('zoom-in').onclick = () => globe.zoom(0.7); $('zoom-out').onclick = () => globe.zoom(1.4)
$('recentre').onclick = () => S.card ? globe.flyTo(S.card) : globe.fly(phone(SECTIONS[S.section].view))
$('look').onclick = () => { hideResult(); $('album').querySelector('.missed')?.focus({ preventScroll: true }) }; $('back').onclick = showResult; $('finish').onclick = finish; $('hint').onclick = () => hint()
const muteText = () => { $('mute').textContent = isMuted() ? 'Sound off' : 'Sound on' }
$('mute').onclick = () => { toggleMute(); muteText() }; muteText()
addEventListener('keydown', e => { if (e.key === 'Escape') { if (S.card) closeCard(); else if (!$('result').hidden) { hideResult(); $('back').focus() } return }
  // Typing always reaches the answer box, even after dragging the globe.
  if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey && !S.card && (S.mode === 'play' || S.mode === 'explore') && document.activeElement !== $('guess')) $('guess').focus({ preventScroll: true })
})
addEventListener('resize', () => { if (globe) S.mode === 'home' ? homeView(0) : place() })
addEventListener('pointermove', e => { $('tip').style.translate = `${e.clientX + 14}px ${e.clientY + 14}px` })

let last = performance.now()
setInterval(() => {
  const now = performance.now(), dt = (now - last) / 1000; last = now
  if (S.card) S.lastHit += dt * 1000
  if (S.mode !== 'play' || !S.timed || S.card || !S.open.size) return // the streak and the clock both wait while you read a stamp
  const before = Math.ceil(S.left); S.left -= dt
  if (Math.ceil(S.left) !== before) { hud(); if (S.left <= 10 && S.left > 0) sfx.tick(); if (Math.ceil(S.left) === 20) say('20 seconds left.', false, !!$('say').textContent) }
  if (S.left <= 0) finish()
}, 200)

createGlobe($('globe'), countries, {
  onProgress: v => { $('load').value = v },
  onClick: c => pick(c),
  onHover: c => {
    if (S.mode === 'home') { lightUp(c?.section); $('tip').hidden = !c; if (c) $('tip').textContent = `Play ${SECTIONS[c.section].name}`; return }
    const mine = c && (S.section === 'world' || c.section === S.section)
    globe.hover(x => mine && x === c)
    const known = c && (S.mode !== 'play' || S.found.has(c.id))
    $('tip').hidden = !mine; if (mine) $('tip').textContent = known ? c.name : 'Get a hint'
  },
}).then(g => {
  globe = g; if (import.meta.env.DEV) window.__game = { S, globe, start, openCard, finish }
  $('loading').remove(); goHome()
}).catch(e => { console.error(e); $('loading').innerHTML = '<p>The globe could not start. It needs WebGL 2 and its map files. Update your browser or turn on hardware acceleration, then reload.</p>' })
