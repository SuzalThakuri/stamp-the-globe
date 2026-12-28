let ctx, muted = false
try { muted = localStorage.getItem('stg-muted') === '1' } catch { /* storage blocked: start with sound on */ }
const ac = () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); return ctx }
const note = (f, at, len, type = 'triangle', vol = 0.12) => {
  if (muted) return
  const c = ac(), t = c.currentTime + at, o = c.createOscillator(), g = c.createGain()
  o.type = type; o.frequency.setValueAtTime(f, t)
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + len)
}
const scale = [523, 587, 659, 784, 880, 1047, 1175, 1319]
export const sfx = {
  // Pitch climbs with the streak; the low thump is the stamp landing.
  hit: n => { note(90, 0, 0.16, 'sine', 0.35); const i = Math.min(n, 5); note(scale[i], 0.03, 0.35); note(scale[i + 2], 0.1, 0.5) },
  no: () => note(150, 0, 0.18, 'square', 0.04),
  hint: () => { note(660, 0, 0.2, 'sine'); note(495, 0.1, 0.3, 'sine') },
  tick: () => note(1200, 0, 0.04, 'square', 0.03),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => note(f, i * 0.11, 0.7)),
}
export const isMuted = () => muted

export function toggleMute() { muted = !muted; try { localStorage.setItem('stg-muted', muted ? '1' : '0') } catch { /* not remembered */ } return muted }
