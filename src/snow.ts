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
const MELT = 0.007 // share of a drift's depth that melts every 1/3 s
const REST = 1.8 // seconds a landed flake stays visible on top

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
  const resting: { el: Element; x: number; flake: Flake; born: number }[] = []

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
    // each flake leaves its own small, visible bump where it lands
    const spread = [0.12, 0.24, 0.28, 0.24, 0.12]
    for (let o = -2; o <= 2; o++) {
      const j = i + o
      if (j < 0 || j >= n) continue
      pile.h[j] = Math.min(capAt(pile, j, maxDrift()), pile.h[j] + amount * spread[o + 2])
    }
    // powder slumps only where it gets steep (~25°), so fresh bumps stay
    // visible but the drift never turns spiky
    for (let pass = 0; pass < 2; pass++) {
      for (let j = Math.max(1, i - 6); j < Math.min(n - 1, i + 7); j++) {
        for (const k of [j - 1, j + 1]) {
          const diff = pile.h[j] - pile.h[k]
          if (diff > 1.4) {
            const move = (diff - 1.4) / 2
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
      for (let o = -1; o <= 1; o++) {
        const v = hs[i + o]
        if (v === undefined) continue
        const wt = 2 - Math.abs(o)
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

    // always melting a little: deeper snow melts faster, so the drift
    // settles where melting balances the snowfall instead of growing
    // forever; fresh bumps also slowly sag into the drift around them
    if (frame % 20 === 0) {
      for (const tg of targets) {
        const hs = tg.pile.h
        const prev = Float32Array.from(hs)
        for (let i = 0; i < hs.length; i++) {
          const l = prev[i - 1] ?? prev[i]
          const r = prev[i + 1] ?? prev[i]
          const sag = 0.06 * (l + r - 2 * prev[i])
          hs[i] = Math.max(0, prev[i] + sag - prev[i] * MELT - 0.0015)
        }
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
            land(tg.pile, f.x - rect.left, 4.4 + f.r * 1.6)
            // the flake rests on top for a moment before it blends in
            if (resting.length < 90) resting.push({ el: tg.el, x: f.x - rect.left, flake: f, born: t })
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

    // flakes that just landed: sit on the drift, then melt into it
    for (let i = resting.length - 1; i >= 0; i--) {
      const rs = resting[i]
      const age = t - rs.born
      const tg = targets.find((x) => x.el === rs.el)
      if (!tg || age > REST) { resting.splice(i, 1); continue }
      const y = surfaceAt(tg, tg.rect.left + rs.x)
      const f = rs.flake
      const size = Math.max(1.6, f.r * 0.9)
      ctx.globalAlpha = Math.min(1, f.alpha + 0.25) * (1 - age / REST)
      ctx.drawImage(f.sprite, tg.rect.left + rs.x - size, y - size * 0.8, size * 2, size * 2)
    }
    ctx.globalAlpha = 1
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
 * Frosted window: soft frost fog on the glass at the screen's rim — thickest
 * in the corners and along the bottom (where frost gathers on a pane), fine
 * crystalline grain fading towards the clear middle. Drawn once per size.
 */
export function startFrost(canvas: HTMLCanvasElement, animate: boolean): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  let timer = 0

  const draw = () => {
    const w = window.innerWidth
    const h = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    const v = Math.min(w, h)
    const side = v * 0.06 // fog depth along the sides and top
    const bottom = v * 0.1 // frost gathers deeper at the bottom
    const cornerR = v * 0.26

    // deterministic per size, so a resize redraws the same frost
    let seed = Math.round(w * 7 + h * 13) || 1
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

    /** 0…1: how frosted the glass is at (x, y). */
    const frostAt = (x: number, y: number) => {
      const l = Math.max(0, 1 - x / side)
      const r = Math.max(0, 1 - (w - x) / side)
      const t = Math.max(0, 1 - y / side)
      const b = Math.max(0, 1 - (h - y) / bottom)
      let c = 0
      for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
        const d = Math.hypot(x - cx, y - cy) / cornerR
        c = Math.max(c, 1 - d)
      }
      return Math.min(1, Math.max(l, r, t, b * 1.1, c * 1.15))
    }

    // 1. the fog itself: smooth white mist hugging the frame
    const fog = (x0: number, y0: number, x1: number, y1: number, a: number) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1)
      g.addColorStop(0, `rgba(238,245,255,${a})`)
      g.addColorStop(0.45, `rgba(238,245,255,${a * 0.35})`)
      g.addColorStop(1, 'rgba(238,245,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }
    fog(0, 0, side * 1.6, 0, 0.3)
    fog(w, 0, w - side * 1.6, 0, 0.3)
    fog(0, 0, 0, side * 1.6, 0.26)
    fog(0, h, 0, h - bottom * 1.6, 0.42)
    for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cornerR)
      g.addColorStop(0, 'rgba(240,246,255,0.42)')
      g.addColorStop(0.5, 'rgba(240,246,255,0.12)')
      g.addColorStop(1, 'rgba(240,246,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }

    // 2. cloudy patches, so the mist isn't a perfectly even band
    const blob = (x: number, y: number, r: number, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(245,249,255,${a})`)
      g.addColorStop(1, 'rgba(245,249,255,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    const perimeter = 2 * (w + h)
    for (let i = 0; i < perimeter / 9; i++) {
      const x = rnd() * w
      const y = rnd() * h
      const f = frostAt(x, y)
      if (f < 0.2 || rnd() > f) continue
      blob(x, y, 8 + rnd() * 26 * f, 0.05 + 0.1 * f)
    }

    // 3. a fluffy frost line along the bottom of the pane
    for (let x = -10; x < w + 10; x += 5 + rnd() * 6) {
      const lift = bottom * (0.15 + 0.35 * rnd()) * (0.6 + 0.4 * Math.sin(x / 47) ** 2)
      blob(x, h + 2, lift + 6, 0.32 + rnd() * 0.2)
    }

    // 4. crystalline grain: fine sparkles of frost, dense at the rim
    const grains = Math.round(perimeter * 1.8)
    for (let i = 0; i < grains; i++) {
      const x = rnd() * w
      const y = rnd() * h
      const f = frostAt(x, y)
      if (f <= 0 || rnd() > f * f) continue
      const r = 0.4 + rnd() * (0.6 + 1.4 * f)
      ctx.fillStyle = `rgba(250,252,255,${0.08 + 0.42 * f * rnd()})`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  draw()
  if (animate) {
    // the glass fogs up gradually
    canvas.style.opacity = '0'
    requestAnimationFrame(() => {
      canvas.style.transition = 'opacity 4s ease'
      canvas.style.opacity = ''
    })
  }
  const onResize = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(draw, 200)
  }
  window.addEventListener('resize', onResize)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('resize', onResize)
  }
}
