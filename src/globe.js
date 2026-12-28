import Globe from 'globe.gl'
import * as THREE from 'three'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

import { buildLand, contains } from './land.js'

const R = 100
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const small = matchMedia('(max-width: 760px), (pointer: coarse)').matches

const uSun = { value: new THREE.Vector3(1, 0, 0) }
const uTime = { value: 0 }
const uClouds = { value: 1 }
const uDrift = { value: 0 }

export const toVec = (lat, lng, r = 1) => {
  const p = (90 - lat) * Math.PI / 180, t = (90 - lng) * Math.PI / 180
  return new THREE.Vector3(r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t))
}

const worldVert = `
varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.); vP = w.xyz; vN = normalize(w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w; }`

// Shared by the ground and the flags, so mountains show through both.
const reliefGlsl = `
vec3 relief(sampler2D map, vec2 uv, vec3 up, float amount){
  vec3 E = normalize(cross(vec3(0.,1.,0.), up)), N = cross(up, E); vec2 s = texture2D(map, uv).rg - .5;
  return normalize(up + (E * s.x + N * s.y) * amount);
}`

const earthFrag = `
uniform sampler2D day, night, reliefMap, clouds; uniform vec3 uSun; uniform float uClouds, uDrift;
varying vec2 vUv; varying vec3 vN; varying vec3 vP;
${reliefGlsl}
void main(){
  vec3 V = normalize(cameraPosition - vP), n = relief(reliefMap, vUv, vN, 5.);
  float raw = dot(vN, uSun), lit = smoothstep(-.1, .28, raw), sea = texture2D(reliefMap, vUv).b;
  float slope = dot(n, uSun) - raw;
  vec3 d = texture2D(day, vUv).rgb;
  // Clouds throw their shadow away from the sun.
  vec3 E = normalize(cross(vec3(0.,1.,0.), vN));
  vec2 to = vec2(dot(uSun, E) / max(.2, sqrt(1. - vN.y*vN.y)) * .5, dot(uSun, cross(vN, E))) * .0032;
  float shade = 1. - .5 * uClouds * smoothstep(.12, .85, texture2D(clouds, vUv + to + vec2(uDrift, 0.)).r);
  vec3 sun = mix(vec3(1.25,.72,.42), vec3(1.12,1.08,1.02), smoothstep(.0, .38, raw));
  vec3 col = d * sun * (.30 + .95 * max(raw, 0.) + 1.5 * slope * (1. - sea)) * lit * shade;
  vec3 H = normalize(V + uSun); float nh = max(dot(vN, H), 0.);
  col += sun * sea * lit * shade * (pow(nh, 260.) * .16 + pow(nh, 40.) * .03) * vec3(.62,.82,1.) * smoothstep(130., 260., length(cameraPosition));
  // Night: lamps, faint moonlight.
  col += (pow(texture2D(night, vUv).rgb, vec3(1.35)) * vec3(2.3,1.6,.85) + d * vec3(.035,.06,.13)) * (1. - lit);
  // Air thickens toward the edge of the disc.
  float rim = pow(1. - max(dot(V, vN), 0.), 3.4);
  col = mix(col, vec3(.30,.56,.95) * lit, rim * .72 * lit) + vec3(.02,.05,.13) * rim;
  gl_FragColor = vec4(min(col, vec3(.97)), 1.);
  #include <colorspace_fragment>
}`

const landVert = `
attribute float top, side; uniform float uAlt;
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying float vSide, vTop;
void main(){ vUv = uv; vN = position; vSide = side; vTop = top; vP = position * ${R.toFixed(1)} * (1. + top * uAlt);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`

const landFrag = `
uniform sampler2D uFlag, reliefMap; uniform vec3 uColor, uSun, uE, uNo; uniform vec4 uBox;
uniform float uAlpha, uReveal, uTime, uHover, uMiss, uAlt;
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying float vSide, vTop;
${reliefGlsl}
void main(){
  vec3 up = normalize(vN), V = normalize(cameraPosition - vP);
  float raw = dot(up, uSun), light = .42 + .62 * smoothstep(-.3, .6, raw);
  float rim = pow(1. - max(dot(V, up), 0.), 3.) * .4;
  float face = smoothstep(.1, .26, dot(V, up)); if (face < .01) discard; // nothing peeks over the horizon
  if (vSide > .5) {
    float show = smoothstep(.004, .009, uAlt); if (show < .02) discard;
    gl_FragColor = vec4(mix(uColor * .32, uColor * .85, vTop) * light, show * face);
  } else {
    float slope = dot(relief(reliefMap, vUv, up, 5.), uSun) - raw;
    vec2 q = (vec2(dot(up, uE), dot(up, uNo)) - uBox.xy) / uBox.zw;
    float wave = sin(q.x * 7. + q.y * 2.5 - uTime * 2.) * .45;
    vec3 flag = texture2D(uFlag, clamp(q + .5 + vec2(0., wave * .010), .004, .996)).rgb;
    float r = length(q) * 1.1, on = max(step(r, uReveal) * step(.001, uReveal), step(1.55, uReveal));
    float edge = smoothstep(.12, 0., abs(r - uReveal)) * step(uReveal, 1.4) * step(.001, uReveal);
    flag = mix(flag, vec3(dot(flag, vec3(.3,.6,.1))) * vec3(.62,.6,.7), uMiss * .75);
    float cloth = light * (1. + wave * .09) + slope * .85;
    vec3 fc = mix(flag * cloth * .95 + uHover * .05, vec3(.45,.65,.95) * light, rim);
    vec3 col = mix(uColor * (light + slope * .8) + uHover * .12, min(fc, .96), on) + vec3(1.,.8,.45) * edge * 2.2;
    gl_FragColor = vec4(col, max(mix(min(uAlpha + uHover * .28, 1.) * mix(.25, 1., smoothstep(-.15, .35, raw)), 1., on), edge) * face);
  }
  #include <colorspace_fragment>
}`

// A raised country's shadow: its own top, dropped to the ground and slid away from the sun.
const shadowVert = `
attribute float side; uniform float uAlt; uniform vec3 uSun; varying float vA;
void main(){ vec3 along = uSun - position * dot(uSun, position); float h = max(dot(uSun, position), .35);
  vA = side > .5 ? 0. : smoothstep(.004, .02, uAlt) * smoothstep(-.05, .3, dot(uSun, position));
  vec3 p = normalize(position - along * uAlt * .75 / h) * ${(R * 1.0012).toFixed(3)};
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`

const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true

// Fits the flag to the biggest landmass, measured flat from its centre (safe across the date line).
const SPREAD = { ID: 5, PH: 2, MY: 2, JP: 3 } // how many of the largest islands the flag should cover
function frame(geometry, id) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const ring = polys.slice(0, SPREAD[id] ?? 1).flatMap(p => p[0]).map(([lng, lat]) => toVec(lat, lng))
  const c = ring.reduce((a, b) => a.add(b), new THREE.Vector3()).normalize()
  const e = new THREE.Vector3(0, 1, 0).cross(c).normalize(), n = c.clone().cross(e) // east, north
  const xs = ring.map(v => v.dot(e)), ys = ring.map(v => v.dot(n))
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  let w = x1 - x0, h = y1 - y0
  // Stretch a flag up to 1.8x to suit the land; crop beyond that.
  w = Math.max(w, h * (4 / 3) / 1.8); h = Math.max(h, w / (4 / 3) / 1.8)
  const shift = id === 'CL' ? 0.33 * w : 0 // so narrow that only a strip fits: show the side with the star
  return { c, e, n, box: new THREE.Vector4((x0 + x1) / 2 + shift, (y0 + y1) / 2, w, h) }
}

// Borders fade out as the ground turns edge-on, where they would otherwise bunch into a hard white rim.
function borderMaterial() {
  const m = new LineMaterial({ linewidth: 1, transparent: true, opacity: 0.3, depthWrite: false })
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('void main() {', `varying float vFace;\nvoid main() { vec3 up = normalize(instanceStart); vFace = smoothstep(.04, .34, dot(up, normalize(cameraPosition - up * ${R.toFixed(1)})));`)
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vFace;\nvoid main() {').replace('gl_FragColor = vec4( diffuseColor.rgb, alpha );', 'gl_FragColor = vec4( diffuseColor.rgb, alpha * vFace );')
  }
  return m
}

export async function createGlobe(el, countries, { onClick, onHover, onProgress }) {
  if (!document.createElement('canvas').getContext('webgl2')) throw new Error('WebGL 2 is not available') // before downloading anything
  const shapes = await fetch('./shapes.json').then(r => { if (!r.ok) throw new Error('Map data did not load'); return r.json() })
  onProgress?.(0.2)
  const maxA = 8
  let got = 0
  const tex = async (f, srgb) => {
    // Decoded off the main thread, so the loading screen never freezes.
    const r = await fetch(`./tex/${f}`); if (!r.ok) throw new Error(`${f} did not load`)
    const t = new THREE.Texture(await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    t.flipY = false; t.needsUpdate = true
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = maxA; t.wrapS = THREE.RepeatWrapping
    onProgress?.(0.2 + 0.7 * ++got / 4)
    return t
  }
  const [day, night, reliefMap, clouds] = await Promise.all([tex(small ? 'day-4k.webp' : 'day.webp', 1), tex('night.jpg', 1), tex('relief.jpg'), tex('clouds.webp')])

  const items = countries.map(c => {
    const g = shapes[c.id], f = frame(g, c.id)
    const land = buildLand(g), uAlt = { value: 0.003 }
    const geo = new THREE.BufferGeometry().setIndex(land.index)
    for (const [k, v, n] of [['position', land.pos, 3], ['uv', land.uv, 2], ['top', land.top, 1], ['side', land.side, 1]]) geo.setAttribute(k, new THREE.Float32BufferAttribute(v, n))
    const mat = new THREE.ShaderMaterial({
      vertexShader: landVert, fragmentShader: landFrag, transparent: true, side: THREE.DoubleSide,
      uniforms: {
        uFlag: { value: blank }, reliefMap: { value: reliefMap }, uColor: { value: new THREE.Color('#fff') }, uSun, uTime, uAlt, uE: { value: f.e }, uNo: { value: f.n },
        uBox: { value: f.box }, uAlpha: { value: 0 }, uReveal: { value: 0 }, uHover: { value: 0 }, uMiss: { value: 0 },
      },
    })
    const shadow = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: shadowVert, fragmentShader: 'varying float vA; void main(){ if (vA < .01) discard; gl_FragColor = vec4(0.,.01,.05, vA * .5); }', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uAlt, uSun } }))
    const line = new LineSegments2(new LineSegmentsGeometry().setPositions(land.lines), borderMaterial())
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = shadow.frustumCulled = line.frustumCulled = false // sizes change in the shader
    shadow.renderOrder = 1; mesh.renderOrder = c.token ? 3 : 2; line.renderOrder = 4; shadow.visible = false
    const span = Math.max(f.box.z, f.box.w)
    return { country: c, geometry: g, mat, mesh, shadow, line, uAlt, speed: 0, centre: f.c, span, look: { alpha: 0, flag: false, miss: false, alt: 0.003, line: 0.3 }, hover: false }
  })
  const byId = new Map(items.map(i => [i.country.id, i]))

  const globeMat = new THREE.ShaderMaterial({ vertexShader: worldVert, fragmentShader: earthFrag, uniforms: { day: { value: day }, night: { value: night }, reliefMap: { value: reliefMap }, clouds: { value: clouds }, uSun, uClouds, uDrift } })

  const g = new Globe(el, { animateIn: false, waitForGlobeReady: true, rendererConfig: { antialias: false, powerPreference: 'high-performance' } })
    .backgroundColor('#050b1e').backgroundImageUrl('./tex/stars.jpg').globeCurvatureResolution(2)
    .showAtmosphere(false).showGraticules(false).globeMaterial(globeMat).enablePointerInteraction(false)
    .ringColor(() => t => `rgba(255,210,120,${1 - t})`).ringMaxRadius('max').ringPropagationSpeed('speed').ringRepeatPeriod('period').ringAltitude(0.03)

  const scene = g.scene(), camera = g.camera(), ctl = g.controls()
  Object.assign(ctl, { enableDamping: true, dampingFactor: 0.08, minDistance: 122, maxDistance: 520, enablePan: false })

  for (const i of items) scene.add(i.shadow, i.mesh, i.line)

  const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(R * 1.009, 160, 96), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, vertexShader: worldVert,
    fragmentShader: `uniform sampler2D clouds; uniform vec3 uSun; uniform float uClouds, uDrift; varying vec2 vUv; varying vec3 vN; varying vec3 vP;
      void main(){ vec2 u = vUv + vec2(uDrift, 0.); float c = smoothstep(mix(.62, .2, uClouds), mix(1.05, .9, uClouds), texture2D(clouds, u).r); float raw = dot(vN,uSun), l = smoothstep(-.12,.35,raw);
      float puff = texture2D(clouds, u).r - texture2D(clouds, u + vec2(.0011,-.0011)).r; // lit from the upper left, like the land
      vec3 white = mix(vec3(1.,.62,.42), vec3(.97,.98,1.), smoothstep(.02,.36,raw)) * (1.04 + puff * .8);
      float face = smoothstep(.0, .35, dot(normalize(cameraPosition - vP), vN));
      gl_FragColor = vec4(mix(vec3(.05,.07,.14), white, l), c * min(1., uClouds * 2.4) * (.2 + .75*l) * mix(.5, 1., face));
      #include <colorspace_fragment>
      }`,
    uniforms: { clouds: { value: clouds }, uSun, uClouds, uDrift },
  }))
  cloudMesh.rotation.y = -Math.PI / 2; cloudMesh.renderOrder = 6
  const air = new THREE.Mesh(new THREE.SphereGeometry(R * 1.16, 128, 96), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, vertexShader: worldVert,
    fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vP; varying vec2 vUv;
      void main(){ vec3 D = normalize(vP - cameraPosition); float b = length(cross(cameraPosition, D)) / ${R.toFixed(1)};
      float h = clamp((1.16 - b) / .16, 0., 1.); vec3 near = normalize(cameraPosition - D * dot(cameraPosition, D));
      float l = smoothstep(-.45, .55, dot(near, uSun)); float a = pow(h, 3.4) * (.06 + .95 * l);
      gl_FragColor = vec4(mix(vec3(.95,.45,.2), vec3(.22,.52,1.), smoothstep(.0,.5,l)) * a, a);
      #include <colorspace_fragment>
      }`,
    uniforms: { uSun },
  }))
  scene.add(cloudMesh, air)

  const comp = g.postProcessingComposer()
  comp.renderTarget1.samples = comp.renderTarget2.samples = 2
  const bloom = small ? null : new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.4, 0.5, 1)
  if (bloom) comp.addPass(bloom)
  comp.addPass(new OutputPass())

  let dpr = 0
  const fit = () => {
    dpr = devicePixelRatio; const r = Math.min(dpr, small ? 1.5 : 2)
    g.renderer().setPixelRatio(r); comp.setPixelRatio(r); g.width(innerWidth).height(innerHeight)
  }
  addEventListener('resize', fit); fit()

  // Picking: where the ray meets the globe, then which outline holds that point. Tokens win over the land under them.
  const ray = new THREE.Raycaster(), ball = new THREE.Sphere(new THREE.Vector3(), R), order = [...items].sort((a, b) => b.country.token - a.country.token), at = new THREE.Vector3()
  const pickAt = e => {
    const box = el.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2((e.clientX - box.left) / box.width * 2 - 1, 1 - (e.clientY - box.top) / box.height * 2), camera)
    const under = (i, height) => {
      ball.radius = R * (1 + height)
      return !!ray.ray.intersectSphere(ball, at) && contains(i.geometry, Math.atan2(at.x, at.z) * 180 / Math.PI, Math.asin(at.y / ball.radius) * 180 / Math.PI)
    }
    // Raised countries first, each at its own height, since they stand in front of the ground.
    return (order.find(i => i.uAlt.value > 0.012 && under(i, i.uAlt.value)) ?? order.find(i => i.uAlt.value <= 0.012 && under(i, 0.003)))?.country ?? null
  }
  let down = null, over = null
  const setOver = c => { if (c !== over) { over = c; el.style.cursor = c ? 'pointer' : 'grab'; onHover(c) } }
  el.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; el.style.cursor = 'grabbing' }, true)
  el.addEventListener('pointermove', e => { if (!e.buttons && e.pointerType !== 'touch') setOver(pickAt(e)) })
  el.addEventListener('pointerleave', () => setOver(null))
  el.addEventListener('pointerup', e => { el.style.cursor = ''; if (down && e.button === 0 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) { const c = pickAt(e); if (c) onClick(c) } down = null }, true)

  // Flags are drawn to textures only when first needed.
  const flags = new Map()
  const flag = id => {
    if (!flags.has(id)) flags.set(id, (async () => {
      const im = new Image(); im.src = `./flags/${id}.svg`; await im.decode()
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 480 }), x = c.getContext('2d', { willReadFrequently: true })
      if (small || byId.get(id).span < 0.07) { c.width = 320; c.height = 240; x.scale(0.5, 0.5) }
      x.fillStyle = '#fff'; x.fillRect(0, 0, 640, 480); x.drawImage(im, 0, 0, id === 'NP' ? 1000 : 640, 480) // Nepal's pennant fills only the left of its box
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxA
      const px = Array.from({ length: 24 }, (_, i) => { const d = x.getImageData((0.06 + (i % 6) * 0.17) * c.width, (0.1 + (i / 6 | 0) * 0.26) * c.height, 1, 1).data; return new THREE.Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, THREE.SRGBColorSpace) })
      return { t, px }
    })().catch(() => ({ t: blank, px: [new THREE.Color('#ffd27a')] })))
    return flags.get(id)
  }

  const bursts = []
  async function burst(id, n = 170) {
    if (calm) return
    const it = byId.get(id), { px } = await flag(id), pos = new Float32Array(n * 3), vel = [], col = new Float32Array(n * 3)
    const s = 2.5 + Math.min(it.span, 0.5) * 14
    for (let i = 0; i < n; i++) {
      it.centre.clone().multiplyScalar(R * 1.05).toArray(pos, i * 3)
      vel.push(it.centre.clone().multiplyScalar(0.9 + Math.random()).add(new THREE.Vector3().randomDirection().multiplyScalar(0.9)).multiplyScalar(s * (0.6 + Math.random())))
      px[i % px.length].toArray(col, i * 3)
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('color', new THREE.BufferAttribute(col, 3))
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.1, vertexColors: true, transparent: true, depthWrite: false }))
    pts.frustumCulled = false; pts.renderOrder = 8; scene.add(pts); bursts.push({ pts, vel, c: it.centre, t: 0 })
  }

  let last = performance.now(), live = null, slant = 0.72
  const tick = now => {
    requestAnimationFrame(tick)
    const dt = Math.min((now - last) / 1000, 0.05); last = now; uTime.value += dt
    // The sun keeps to the viewer's left: dusk and city lights show on the title screen, play stays bright.
    slant += ((live === 'home' ? 1.02 : 0.62) - slant) * 0.03
    const v = camera.position.clone().normalize(), right = new THREE.Vector3(0, 1, 0).cross(v).normalize()
    uSun.value.lerp(v.multiplyScalar(0.72).addScaledVector(right, -slant).add(new THREE.Vector3(0, 0.28, 0)).normalize(), 0.06).normalize()
    if (!calm) uDrift.value -= dt * 0.0004
    const near = THREE.MathUtils.smoothstep(camera.position.length(), 150, 300)
    uClouds.value += ((live === 'home' ? 0.92 : near * 0.34) - uClouds.value) * 0.04
    const k = 1 - Math.exp(-dt * 7)
    for (const i of items) {
      const u = i.mat.uniforms, l = i.look
      u.uAlpha.value += (l.alpha - u.uAlpha.value) * k
      u.uHover.value += ((i.hover ? 1 : 0) - u.uHover.value) * k
      u.uMiss.value += ((l.miss ? 1 : 0) - u.uMiss.value) * k
      // Rising is a spring with a little bounce.
      if (calm) i.uAlt.value = l.alt
      else { i.speed += ((l.alt - i.uAlt.value) * 95 - i.speed * 11) * dt; i.uAlt.value = Math.max(0.002, i.uAlt.value + i.speed * dt) }
      i.shadow.visible = i.uAlt.value > 0.006
      i.line.scale.setScalar(R * (1 + i.uAlt.value + 0.0007))
      const m = i.line.material, h = u.uHover.value; m.opacity += (Math.max(l.line, h * 0.95) - m.opacity) * k; m.linewidth = 1 + h * 1.4
      m.color.setRGB(1, 1 - 0.22 * h, 1 - 0.62 * h)
      i.mesh.visible = u.uAlpha.value > 0.004 || u.uHover.value > 0.01 || l.flag || u.uReveal.value > 0
      const want = l.flag && u.uFlag.value !== blank ? 1.6 : 0
      u.uReveal.value = calm ? want : want > u.uReveal.value ? Math.min(want, u.uReveal.value + dt * 1.5) : Math.max(want, u.uReveal.value - dt * 4)
    }
    if (bloom) bloom.enabled = items.some(i => { const r = i.mat.uniforms.uReveal.value; return r > 0 && r < 1.55 }) // costly, and only the unfurling edge glows
    if (dpr !== devicePixelRatio) fit() // moved to a sharper or softer screen
    for (let b = bursts.length; b--;) {
      const B = bursts[b], p = B.pts.geometry.attributes.position; B.t += dt
      B.vel.forEach((s, i) => { s.addScaledVector(B.c, -dt * 16).multiplyScalar(1 - dt * 0.9); p.setXYZ(i, p.getX(i) + s.x * dt, p.getY(i) + s.y * dt, p.getZ(i) + s.z * dt) })
      p.needsUpdate = true; B.pts.material.opacity = Math.max(0, 1 - B.t / 1.7)
      if (B.t > 1.7) { scene.remove(B.pts); B.pts.geometry.dispose(); B.pts.material.dispose(); bursts.splice(b, 1) }
    }
  }
  requestAnimationFrame(tick)

  let rings = [], aim = 0, aimed = 0
  const api = {
    raw: g, byId, burst,
    // style(country) returns { color, alpha, flag, miss, up, line }
    paint(style) {
      for (const i of items) {
        const s = style(i.country)
        i.mat.uniforms.uColor.value.set(s.color ?? '#ffffff')
        i.look = { alpha: s.alpha ?? 0, flag: !!s.flag, miss: !!s.miss, line: s.line ?? 0.2, alt: Math.min(s.up ?? 0, 0.012 + i.span * 0.12) + (i.country.token ? 0.0038 : 0.003) }
        if (s.flag && i.mat.uniforms.uFlag.value === blank) flag(i.country.id).then(f => { i.mat.uniforms.uFlag.value = f.t })
      }
    },
    hover(pred) { for (const i of items) i.hover = pred(i.country) },
    mode(m) { live = m; ctl.autoRotate = m === 'home' && !calm; ctl.autoRotateSpeed = 0.45 },
    fly(view, ms = 1200) { g.pointOfView(view, calm ? 0 : ms) },
    flyTo(id, ms = 1300) { const i = byId.get(id); api.fly({ lat: 90 - Math.acos(i.centre.y) * 180 / Math.PI, lng: Math.atan2(i.centre.x, i.centre.z) * 180 / Math.PI, altitude: Math.min(2, Math.max(0.42, i.span * 2.1)) }, ms) },
    // Turn only when the country is out of comfortable view, so fast typing does not whip the camera around.
    nudge(id) { const i = byId.get(id), v = camera.position.clone().normalize(); if (v.angleTo(i.centre) > 0.62) { const p = g.pointOfView(); api.fly({ lat: i.country.lat, lng: i.country.lng, altitude: p.altitude }, 900) } },
    ring(id, long) { const i = byId.get(id), r = { lat: i.country.lat, lng: i.country.lng, max: 5 + i.span * 14, speed: long ? 6 : 14, period: long ? 700 : 5000 }; rings = [...rings, r]; g.ringsData(rings); setTimeout(() => { rings = rings.filter(x => x !== r); g.ringsData(rings) }, long ? 5000 : 1200) },
    offset(x, y) { g.globeOffset([x, y]) },
    // Quick repeated clicks add up instead of restarting from mid-flight.
    zoom(by) { const p = g.pointOfView(), now = performance.now(); aim = Math.min(4, Math.max(0.23, (now - aimed < 450 ? aim : p.altitude) * by)); aimed = now; api.fly({ ...p, altitude: aim }, 350) },
  }
  onProgress?.(1)
  return api
}
