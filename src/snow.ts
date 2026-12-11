/**
 * Christmas-edition snow: a fixed canvas behind the page.
 *
 * - Flakes come in depth layers: far ones are small, soft, faint and slow;
 *   near ones are bigger, a little sharper, and some are real six-armed
 *   crystals that turn slowly as they fall. All are translucent.
 * - Near flakes that reach the top edge of a panel (the score sheet, the
 *   dice tray, the leaderboard…) settle there, and the snow piles up into a
 *   soft drift that slumps like real powder and slowly melts back.
 */

const PILE_TARGETS = [
  '.sheet-wrap', '.dice-area', '.leaderboard', '.menu', '.stats-panel', '.player-list',
  '.auth-panel', '.rules', '.opp-live', '.opponent-board', '.banner',
].join(',')

const BIN = 3 // px per height bin of a drift

interface Flake {
  x: number
  y: number
  z: number // depth 0 (far) … 1 (near)
  r: number
  vy: number
  phase: number
  flutter: number
  rot: number
  spin: number
  alpha: number
  sprite: HTMLCanvasElement
}

interface Pile {
  h: Float32Array
  width: number
}

/** Soft round flake: white core fading out, the way a defocused flake looks. */
function softSprite(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const r = size / 2
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.85)')
  grad.addColorStop(0.7, 'rgba(240,246,255,0.3)')
  grad.addColorStop(1, 'rgba(240,246,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return c
}

/** Six-armed crystal with side branches, slightly glowing. */
function crystalSprite(size: number, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  const r = size / 2
  g.translate(r, r)
  g.strokeStyle = 'rgba(255,255,255,0.95)'
  g.lineCap = 'round'
  g.shadowColor = 'rgba(220,235,255,0.9)'
  g.shadowBlur = size * 0.08
  const arm = r * 0.86
  const branchAt = [0.38 + (seed % 3) * 0.06, 0.66]
  for (let i = 0; i < 6; i++) {
    g.save()
    g.rotate((Math.PI / 3) * i)
    g.lineWidth = Math.max(1, size * 0.055)
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(0, -arm)
    g.stroke()
    g.lineWidth = Math.max(0.8, size * 0.04)
    for (const f of branchAt) {
      const len = arm * (f < 0.5 ? 0.32 : 0.22)
      g.beginPath()
      g.moveTo(0, -arm * f)
      g.lineTo(-len * 0.8, -arm * f - len * 0.6)
      g.moveTo(0, -arm * f)
      g.lineTo(len * 0.8, -arm * f - len * 0.6)
      g.stroke()
    }
    g.restore()
  }
  g.beginPath()
  g.fillStyle = 'rgba(255,255,255,0.9)'
  g.arc(0, 0, size * 0.07, 0, Math.PI * 2)
  g.fill()
  return c
}

export function startSnow(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}

  let w = 0
  let h = 0
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const resize = () => {
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  resize()

  const soft = [softSprite(16), softSprite(32)]
  const crystals = [0, 1, 2].map((s) => crystalSprite(48, s))

  const makeFlake = (anywhere: boolean): Flake => {
    const z = Math.pow(Math.random(), 1.6) // most flakes are far away
    const r = 1 + z * 4.5 + Math.random() * 0.8
    const crystal = z > 0.55 && Math.random() < 0.45
    return {
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : -10 - Math.random() * 40,
      z,
      r: crystal ? r * 1.7 : r,
      vy: 0.25 + z * 1.05 + Math.random() * 0.2,
      phase: Math.random() * Math.PI * 2,
      flutter: 0.4 + Math.random() * 0.9,
      rot: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.02,
      alpha: 0.22 + z * 0.45 + Math.random() * 0.08,
      sprite: crystal ? crystals[Math.floor(Math.random() * 3)] : soft[r > 3 ? 1 : 0],
    }
  }
  const count = Math.round(Math.min(150, Math.max(50, (w * h) / 9000)))
  const flakes = Array.from({ length: count }, () => makeFlake(true))

  // ---- drifts on panel tops ----
  const piles = new WeakMap<Element, Pile>()
  let targets: { el: Element; rect: DOMRect; pile: Pile }[] = []
  let frame = 0

  const pileFor = (el: Element, width: number): Pile => {
    const bins = Math.max(2, Math.ceil(width / BIN) + 1)
    let p = piles.get(el)
    if (!p) {
      p = { h: new Float32Array(bins), width }
      piles.set(el, p)
    } else if (p.h.length !== bins) {
      // panel resized: resample the drift to the new width
      const old = p.h
      const next = new Float32Array(bins)
      for (let i = 0; i < bins; i++) next[i] = old[Math.min(old.length - 1, Math.round((i / (bins - 1)) * (old.length - 1)))]
      p.h = next
      p.width = width
    }
    return p
  }

  const refreshTargets = () => {
    const els = Array.from(document.querySelectorAll(PILE_TARGETS))
      // a panel inside another panel can't be seen from above
      .filter((el) => !el.parentElement?.closest(PILE_TARGETS))
    targets = els.map((el) => {
      const rect = el.getBoundingClientRect()
      return { el, rect, pile: pileFor(el, rect.width) }
    })
  }

  const radius = () => Math.min(16, h * 0.02 + 8)
  /** How tall the drift may get at bin i: tapers off at the rounded corners. */
  const capAt = (pile: Pile, i: number, maxH: number) => {
    const fromEdge = Math.min(i, pile.h.length - 1 - i) * BIN
    const corner = radius()
    if (fromEdge < corner * 0.4) return 0
    return Math.min(maxH, (fromEdge - corner * 0.4) * 0.55)
  }

  const maxDrift = () => (w < 560 ? 9 : 13)

  const land = (pile: Pile, x: number, amount: number) => {
    const n = pile.h.length
    const i = Math.max(0, Math.min(n - 1, Math.round(x / BIN)))
    if (capAt(pile, i, maxDrift()) <= 0) return
    // a flake (and the powder it knocks loose) spreads over a few bins
    const spread = [0.03, 0.07, 0.12, 0.17, 0.22, 0.17, 0.12, 0.07, 0.03]
    for (let o = -4; o <= 4; o++) {
      const j = i + o
      if (j < 0 || j >= n) continue
      pile.h[j] = Math.min(capAt(pile, j, maxDrift()), pile.h[j] + amount * spread[o + 4])
    }
    // powder slumps: anything steeper than ~16° slides to the neighbours,
    // which keeps drifts soft and rounded instead of spiky
    for (let pass = 0; pass < 4; pass++) {
      for (let j = Math.max(1, i - 12); j < Math.min(n - 1, i + 13); j++) {
        for (const k of [j - 1, j + 1]) {
          const diff = pile.h[j] - pile.h[k]
          if (diff > 0.85) {
            const move = (diff - 0.85) / 2
            const room = capAt(pile, k, maxDrift()) - pile.h[k]
            const m = Math.max(0, Math.min(move, room))
            pile.h[j] -= m
            pile.h[k] += m
          }
        }
      }
    }
  }

  const surfaceAt = (t: { rect: DOMRect; pile: Pile }, x: number) => {
    const i = Math.round((x - t.rect.left) / BIN)
    return t.rect.top - (t.pile.h[i] ?? 0)
  }

  const drawPile = (t: { rect: DOMRect; pile: Pile }) => {
    const { rect, pile } = t
    if (rect.bottom < 0 || rect.top > h + 20) return
    const hs = pile.h
    let any = false
    for (let i = 0; i < hs.length; i++) if (hs[i] > 0.3) { any = true; break }
    if (!any) return
    // smooth once more for drawing, so the crest reads as soft powder
    const n = hs.length
    const sm = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      let acc = 0
      let wsum = 0
      for (let o = -3; o <= 3; o++) {
        const v = hs[i + o]
        if (v === undefined) continue
        const wt = 4 - Math.abs(o)
        acc += v * wt
        wsum += wt
      }
      sm[i] = acc / wsum
    }
    const top = rect.top + 1 // tuck the drift onto the panel's edge
    const crest = new Path2D()
    crest.moveTo(rect.left, top - sm[0])
    for (let i = 0; i < n - 1; i++) {
      const x = rect.left + i * BIN
      const nx = x + BIN
      crest.quadraticCurveTo(x, top - sm[i], (x + nx) / 2, top - (sm[i] + sm[i + 1]) / 2)
    }
    crest.lineTo(rect.left + (n - 1) * BIN, top - sm[n - 1])
    const body = new Path2D(crest)
    body.lineTo(rect.right, top + 2)
    body.lineTo(rect.left, top + 2)
    body.closePath()

    const grad = ctx.createLinearGradient(0, top - maxDrift(), 0, top)
    grad.addColorStop(0, 'rgba(255,255,255,0.96)')
    grad.addColorStop(0.6, 'rgba(246,250,255,0.94)')
    grad.addColorStop(1, 'rgba(208,224,242,0.9)')
    ctx.shadowColor = 'rgba(0,0,0,0.22)'
    ctx.shadowBlur = 5
    ctx.shadowOffsetY = 1
    ctx.fillStyle = grad
    ctx.fill(body)
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
    // a faint glint along the crest only
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'
    ctx.lineWidth = 0.8
    ctx.stroke(crest)
  }

  let raf = 0
  let t = 0
  const tick = () => {
    t += 1 / 60
    frame++
    if (frame % 30 === 1) refreshTargets()
    else for (const tg of targets) tg.rect = tg.el.getBoundingClientRect()

    ctx.clearRect(0, 0, w, h)

    // slow melt so drifts settle at a steady depth instead of growing forever
    if (frame % 20 === 0) {
      for (const tg of targets) {
        const hs = tg.pile.h
        for (let i = 0; i < hs.length; i++) if (hs[i] > 0) hs[i] = Math.max(0, hs[i] - 0.003)
      }
    }

    const wind = Math.sin(t * 0.13) * 0.35 + Math.sin(t * 0.37 + 1) * 0.15
    for (let n = 0; n < flakes.length; n++) {
      const f = flakes[n]
      const prevY = f.y
      f.y += f.vy
      f.x += (wind + Math.sin(t * f.flutter + f.phase) * 0.35) * (0.4 + f.z)
      f.rot += f.spin

      // near flakes can settle on a panel's top edge
      if (f.z > 0.25) {
        for (const tg of targets) {
          const { rect } = tg
          if (f.x < rect.left || f.x > rect.right) continue
          const surf = surfaceAt(tg, f.x)
          if (prevY < surf && f.y >= surf) {
            land(tg.pile, f.x - rect.left, 4.5 + f.r * 1.3)
            flakes[n] = makeFlake(false)
            break
          }
        }
        if (flakes[n] !== f) continue
      }

      if (f.y > h + 12) { flakes[n] = makeFlake(false); continue }
      if (f.x > w + 12) f.x = -12
      if (f.x < -12) f.x = w + 12

      const size = f.r * 2
      ctx.globalAlpha = f.alpha
      if (f.sprite.width === 48) {
        ctx.save()
        ctx.translate(f.x, f.y)
        ctx.rotate(f.rot)
        ctx.drawImage(f.sprite, -size, -size, size * 2, size * 2)
        ctx.restore()
      } else {
        ctx.drawImage(f.sprite, f.x - size, f.y - size, size * 2, size * 2)
      }
    }
    ctx.globalAlpha = 1

    for (const tg of targets) drawPile(tg)
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)

  const onVis = () => {
    cancelAnimationFrame(raf)
    if (!document.hidden) raf = requestAnimationFrame(tick)
  }
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', onVis)
  return () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', resize)
    document.removeEventListener('visibilitychange', onVis)
  }
}

/**
 * Frosted window: ice ferns creeping in from the edges and corners, drawn
 * once per size onto a fixed canvas above the page. The middle stays clear.
 */
export function startFrost(canvas: HTMLCanvasElement, animate: boolean): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  let raf = 0
  let timer = 0

  type Seg = { x1: number; y1: number; x2: number; y2: number; d: number; wdt: number; a: number }

  const build = (w: number, h: number): Seg[] => {
    const segs: Seg[] = []
    const reach = Math.min(w, h)
    // deterministic per size, so a resize redraws the same pattern
    let s = Math.round(w * 7 + h * 13)
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)

    // ice fern: a nearly straight stem with short fronds alternating along
    // it at ~55°, each frond feathered again — the way frost grows on glass
    const fern = (x: number, y: number, ang: number, len: number, depth: number, d0: number) => {
      let cx = x
      let cy = y
      let a = ang
      const step = depth === 0 ? 4 : 3
      const steps = Math.max(2, Math.round(len / step))
      for (let k = 0; k < steps; k++) {
        a += (rnd() - 0.5) * 0.12
        const nx = cx + Math.cos(a) * step
        const ny = cy + Math.sin(a) * step
        const d = d0 + k * step
        const fade = 1 - (k / steps) * 0.6
        segs.push({
          x1: cx, y1: cy, x2: nx, y2: ny, d,
          wdt: [1.1, 0.75, 0.5][depth] ?? 0.5,
          a: ([0.26, 0.2, 0.15][depth] ?? 0.12) * fade,
        })
        if (depth < 2 && k > 0 && k % (depth === 0 ? 1 : 2) === 0) {
          const side = k % (depth === 0 ? 2 : 4) < (depth === 0 ? 1 : 2) ? 1 : -1
          const rest = 1 - k / steps
          fern(nx, ny, a + side * (0.85 + rnd() * 0.25), len * (depth === 0 ? 0.3 : 0.45) * (0.35 + rest * 0.65), depth + 1, d)
        }
        cx = nx
        cy = ny
      }
    }

    const corner = reach * 0.17
    const edge = reach * 0.045
    // corners: a fan of big fronds
    const corners: [number, number, number][] = [
      [0, 0, Math.PI / 4], [w, 0, (3 * Math.PI) / 4], [0, h, -Math.PI / 4], [w, h, (-3 * Math.PI) / 4],
    ]
    // corners: fronds rooted along both edges near the corner, leaning
    // inward, so the frost thickens into the corner without a single hub
    for (const [x, y, base] of corners) {
      const sx = x === 0 ? 1 : -1
      const sy = y === 0 ? 1 : -1
      for (let i = 0; i < 12; i++) {
        const along = Math.pow(rnd(), 1.4) * corner * 0.9
        const onTop = i % 2 === 0
        const ox = onTop ? x + sx * along : x
        const oy = onTop ? y : y + sy * along
        const len = corner * (0.35 + rnd() * 0.5) * (1 - (along / corner) * 0.55)
        fern(ox, oy, base + (rnd() - 0.5) * 1.1, len, 0, along * 0.5)
      }
    }
    // edges: smaller fronds every so often
    const along = (len: number, fn: (p: number) => void) => {
      for (let p = 30 + rnd() * 40; p < len - 30; p += 38 + rnd() * 50) fn(p)
    }
    along(w, (p) => fern(p, 0, Math.PI / 2 + (rnd() - 0.5) * 1.1, edge * (0.5 + rnd()), 1, 0))
    along(w, (p) => fern(p, h, -Math.PI / 2 + (rnd() - 0.5) * 1.1, edge * (0.5 + rnd()), 1, 0))
    along(h, (p) => fern(0, p, (rnd() - 0.5) * 1.1, edge * (0.5 + rnd()), 1, 0))
    along(h, (p) => fern(w, p, Math.PI + (rnd() - 0.5) * 1.1, edge * (0.5 + rnd()), 1, 0))
    return segs
  }

  const draw = () => {
    cancelAnimationFrame(raf)
    const w = window.innerWidth
    const h = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const segs = build(w, h)
    const maxD = segs.reduce((m, sg) => Math.max(m, sg.d), 1)
    ctx.lineCap = 'round'
    ctx.shadowColor = 'rgba(225,238,255,0.8)'
    ctx.shadowBlur = 2

    const paint = (upTo: number, from: number) => {
      for (const sg of segs) {
        if (sg.d < from || sg.d >= upTo) continue
        ctx.strokeStyle = `rgba(240,247,255,${sg.a})`
        ctx.lineWidth = sg.wdt
        ctx.beginPath()
        ctx.moveTo(sg.x1, sg.y1)
        ctx.lineTo(sg.x2, sg.y2)
        ctx.stroke()
      }
    }

    if (!animate) { paint(Infinity, -1); return }
    // the frost creeps in from the frame over a few seconds
    const start = performance.now()
    let done = -1
    const grow = (now: number) => {
      const p = Math.min(1, (now - start) / 4500)
      const upTo = maxD * (1 - Math.pow(1 - p, 2)) + (p >= 1 ? 1 : 0)
      paint(upTo, done)
      done = upTo
      if (p < 1) raf = requestAnimationFrame(grow)
    }
    raf = requestAnimationFrame(grow)
  }

  draw()
  const onResize = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(draw, 200)
  }
  window.addEventListener('resize', onResize)
  return () => {
    cancelAnimationFrame(raf)
    window.clearTimeout(timer)
    window.removeEventListener('resize', onResize)
  }
}
