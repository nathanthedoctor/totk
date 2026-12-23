import type { GameDetail } from './games'
import { boardOf, formatTime, LINES, sameAs } from './progress'

export type Show = 'recall' | 'ascend' | 'fuse'

/** One line gets Recall, bigger wins get Ascend, and about 1 game in 4 gets Fuse instead. */
export function chooseShow(game: { id: string; mode: string }): Show {
  // From the id, so that every player in a game sees the same one.
  if (parseInt(game.id.slice(0, 8), 16) % 4 === 0) return 'fuse'
  return game.mode === 'line' ? 'recall' : 'ascend'
}

export type Move = { mark: number; position: number }

/** The match in the order it was played, on the winner's board, and the squares that won it. */
export function matchStory(game: GameDetail) {
  const winner = game.game_players.find((p) => p.player_id === game.winner_id)!
  const place = new Map(boardOf(game, winner).map((t) => [t.text === null ? null : sameAs(t.text), t.position]))
  const moves: Move[] = game.game_players
    .flatMap((p) => {
      const theirs = boardOf(game, p)
      return p.marks.flatMap((m) => {
        // On another board the same challenge can be elsewhere, or missing.
        const position = place.get(sameAs(theirs[m.position].text!))
        return position === undefined ? [] : [{ mark: p.mark, position, at: m.created_at }]
      })
    })
    .sort((a, b) => a.at.localeCompare(b.at))
  const done = new Set(winner.marks.map((m) => m.position))
  if (game.free_centre) done.add(12)
  const last = [...moves].reverse().find((m) => m.mark === winner.mark)?.position ?? -1
  const complete = LINES.filter((line) => line.every((p) => done.has(p)))
    // The line finished by the winning move comes first.
    .sort((a, b) => Number(b.includes(last)) - Number(a.includes(last)))
  const need = game.mode === 'line' ? 1 : 3
  // Winning with the most squares has no lines, so all of them count.
  const lines =
    game.mode === 'most' ? []
      : game.mode === 'full' ? (done.size === 25 ? LINES.slice(0, 5) : [])
      : complete.length >= need ? complete.slice(0, need) : []
  return { moves, lines, squares: lines.length ? [...new Set(lines.flat())] : [...done] }
}

type Stage = {
  stage: HTMLElement
  board: HTMLElement
  banner: HTMLElement
  ring: SVGElement
  clock: HTMLElement
  canvas: HTMLCanvasElement
}
type Story = ReturnType<typeof matchStory> & { winner: number; colours: string[]; elapsed: number }
type Point = { x: number; y: number }
type Particle = Point & {
  vx: number; vy: number; g: number; r: number; colour: string; life: number; max: number
}
type Drawing = (now: number, width: number, height: number) => boolean | void

const GLOW = '#8fe3b5'
/** How far the canvas reaches past the stage on every side. Matches .fx in styles.css. */
const PAD = 60

/** Plays a show and returns a function that stops it. onEnd runs once the winner is revealed. */
export function celebrate(els: Stage, story: Story, show: Show, onEnd: () => void): () => void {
  const { stage, board, banner, ring, clock, canvas } = els
  const { moves, lines, squares: winning, elapsed } = story
  const colour = story.colours[story.winner]
  const tiles = [...board.children] as HTMLElement[]
  const ctx = canvas.getContext('2d')!

  let stopped = false
  let frame = 0
  let last = 0
  let particles: Particle[] = []
  let drawings: Drawing[] = []
  const animations: Animation[] = []
  const timers: { id: number; cancel: () => void }[] = []

  const STOP = new Error('stopped')
  const wait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      timers.push({ id: window.setTimeout(resolve, ms), cancel: () => reject(STOP) })
    })
  const animate = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => {
    const a = el.animate(frames, { fill: 'both', easing: 'ease-out', ...options })
    animations.push(a)
    return a
  }
  const then = (a: Animation, next: () => void) =>
    a.finished.then(() => { if (!stopped) next() }, () => {})

  const size = () => tiles[0].offsetWidth
  /** Centre of a tile on the canvas, ignoring any transform on it. */
  const at = (i: number): Point => ({
    x: board.offsetLeft + tiles[i].offsetLeft + tiles[i].offsetWidth / 2 + PAD,
    y: board.offsetTop + tiles[i].offsetTop + tiles[i].offsetHeight / 2 + PAD,
  })

  function showTile(i: number, seen: Move[]) {
    const here = seen.filter((m) => m.position === i).map((m) => m.mark)
    tiles[i].classList.toggle('won', here.includes(story.winner))
    tiles[i].querySelectorAll<HTMLElement>('[data-mark]').forEach((b) => {
      b.hidden = !here.includes(Number(b.dataset.mark))
    })
  }
  function showMoves(count: number) {
    const seen = moves.slice(0, count)
    tiles.forEach((_, i) => showTile(i, seen))
    clock.textContent = formatTime(moves.length ? (elapsed * count) / moves.length : elapsed)
  }

  function paint(now: number) {
    const dt = Math.min(0.04, (now - last) / 1000)
    last = now
    const ratio = devicePixelRatio || 1
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    drawings = drawings.filter((d) => d(now, w, h) !== false)
    particles = particles.filter((p) => (p.life -= dt) > 0)
    for (const p of particles) {
      p.vy += p.g * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.6)
      ctx.fillStyle = p.colour
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    frame = particles.length || drawings.length ? requestAnimationFrame(paint) : 0
  }
  function wake() {
    if (frame || stopped) return
    last = performance.now()
    frame = requestAnimationFrame(paint)
  }
  function draw(d: Drawing) {
    drawings.push(d)
    wake()
  }
  function burst(p: Point, count: number, o: { v?: number; life?: number; g?: number; r?: number; colour?: string } = {}) {
    for (let k = 0; k < count; k++) {
      const angle = Math.random() * Math.PI * 2
      const v = (o.v ?? 160) * (0.3 + Math.random())
      const life = (o.life ?? 0.9) * (0.5 + Math.random() * 0.8)
      particles.push({
        x: p.x, y: p.y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, g: o.g ?? 120,
        r: 1 + Math.random() * (o.r ?? 2.4), colour: Math.random() < 0.35 ? '#fff' : (o.colour ?? colour), life, max: life,
      })
    }
    wake()
  }
  function shockwave(p: Point) {
    const start = performance.now()
    const reach = size() * 5
    draw((now) => {
      // A frame's timestamp can be slightly earlier than the moment this was queued.
      const k = Math.max(0, now - start) / 900
      if (k >= 1) return false
      ctx.globalAlpha = 1 - k
      ctx.beginPath()
      ctx.arc(p.x, p.y, (1 - (1 - k) ** 3) * reach, 0, 7)
      ctx.strokeStyle = colour
      ctx.lineWidth = 26 * (1 - k) + 1
      ctx.stroke()
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 3 * (1 - k)
      ctx.stroke()
    })
  }
  function beam(from: Point, to: Point, ms: number) {
    const start = performance.now()
    draw((now) => {
      const k = Math.min(1, Math.max(0, now - start) / ms)
      const tip = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }
      const pulse = 1 + 0.15 * Math.sin(now / 120)
      ctx.lineCap = 'round'
      for (const [width, stroke, alpha] of [[26, colour, 0.22], [10, colour, 0.6], [3.5, '#fff', 1]] as const) {
        ctx.globalAlpha = alpha
        ctx.strokeStyle = stroke
        ctx.lineWidth = width * pulse
        ctx.beginPath()
        ctx.moveTo(from.x, from.y)
        ctx.lineTo(tip.x, tip.y)
        ctx.stroke()
      }
      if (k < 1) burst(tip, 2, { v: 90, life: 0.5 })
    })
  }
  const glow = (i: number) =>
    animate(tiles[i], [{ boxShadow: `0 0 0 0 ${colour}00` }, { boxShadow: `0 0 28px 6px ${colour}cc` }], { duration: 350 })

  function announce() {
    animate(clock, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 })
    animate(banner, [{ opacity: 0, transform: 'scale(1.5)' }, { opacity: 1, transform: 'scale(1)' }], {
      duration: 480, easing: 'cubic-bezier(.2,1.3,.4,1)',
    })
    burst(at(12), 90, { v: 380, life: 1.4, g: 260, r: 3 })
  }
  /** Moves the winner's name above the board, so that nothing covers the winning squares. */
  function clearBoard(duration: number) {
    const parts = [...banner.children]
    const height = parts[parts.length - 1].getBoundingClientRect().bottom - parts[0].getBoundingClientRect().top
    const room = board.offsetTop - 12
    animate(banner, [
      { opacity: 1, transform: 'none' },
      { opacity: 1, transform: `translateY(${room / 2 - board.offsetTop - board.offsetHeight / 2}px) scale(${Math.min(0.75, room / height)})` },
    ], { duration, easing: 'cubic-bezier(.5,0,.2,1)' })
  }
  /** Leaves the winning squares lit and everything else faded but readable. */
  function spotlight(duration: number) {
    tiles.forEach((t, i) => {
      if (winning.includes(i)) glow(i)
      else animate(t, [{ opacity: 0.4 }], { duration })
    })
  }
  async function reveal() {
    animate(board, [{ filter: 'brightness(1)' }, { filter: 'brightness(0.5)' }], { duration: 400 })
    announce()
    await wait(1500)
    animate(board, [{ filter: 'brightness(0.5)' }, { filter: 'brightness(1)' }], { duration: 600 })
    clearBoard(700)
    await wait(700)
    onEnd()
  }

  async function fuse() {
    await wait(500)
    tiles.forEach((t, i) => {
      if (!winning.includes(i)) animate(t, [{}, { opacity: 0.3, transform: 'scale(.93)' }], { duration: 450 })
    })
    const middle = at(12)
    const lifted = new Set<number>()
    let pull = 0
    let slammed = false
    const pulled = (i: number): Point => {
      const p = at(i)
      return { x: p.x + (middle.x - p.x) * 0.45 * pull, y: p.y - 14 + (middle.y - p.y) * 0.45 * pull }
    }
    const pairs = lines.flatMap((line) => line.slice(1).map((p, k) => [line[k], p] as const))
    draw((now) => {
      if (slammed) return false
      pairs.forEach(([from, to], k) => {
        if (!lifted.has(from) || !lifted.has(to)) return
        const a = pulled(from)
        const b = pulled(to)
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1
        for (let j = -1; j <= 1; j++) {
          const sway = (Math.sin(now / 140 + k * 2 + j * 2) * 12 * (1 - pull) + j * 7) * 2
          ctx.globalAlpha = 0.75
          ctx.strokeStyle = j ? GLOW : '#eafff3'
          ctx.lineWidth = j ? 6 : 3
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.quadraticCurveTo(
            (a.x + b.x) / 2 - ((b.y - a.y) / length) * sway,
            (a.y + b.y) / 2 + ((b.x - a.x) / length) * sway, b.x, b.y)
          ctx.stroke()
        }
      })
    })
    for (const i of winning) {
      tiles[i].style.zIndex = '5'
      animate(tiles[i], [{}, { transform: 'translateY(-14px) scale(1.1)', boxShadow: `0 18px 30px #000a, 0 0 24px 4px ${GLOW}aa` }], {
        duration: 260, easing: 'cubic-bezier(.2,1.6,.4,1)',
      })
      burst(at(i), 10, { colour: GLOW, v: 110 })
      lifted.add(i)
      await wait(Math.min(170, 1100 / winning.length))
    }
    await wait(420)
    const together = (i: number) => {
      const p = at(i)
      return `translate(${(middle.x - p.x) * 0.45}px, ${(middle.y - p.y) * 0.45 - 14}px) scale(1.16)`
    }
    winning.forEach((i) =>
      animate(tiles[i], [{ transform: 'translateY(-14px) scale(1.1)' }, { transform: together(i) }], {
        duration: 420, easing: 'cubic-bezier(.6,0,.9,.4)',
      }))
    const start = performance.now()
    draw((now) => {
      pull = Math.min(1, (Math.max(0, now - start) / 420) ** 2)
      return !slammed
    })
    await wait(430)
    winning.forEach((i) =>
      animate(tiles[i], [{ transform: together(i) }, { transform: 'none', boxShadow: '0 0 0 0 #0000' }], { duration: 150, easing: 'ease-in' }))
    await wait(140)
    slammed = true
    shockwave(middle)
    winning.forEach((i) => burst(at(i), Math.ceil(110 / winning.length), { v: 300 }))
    animate(board, ['none', 'translate(-9px,6px)', 'translate(8px,-5px)', 'translate(-5px,3px)', 'none'].map((transform) => ({ transform })), { duration: 380 })
    tiles.forEach((t, i) => {
      const distance = Math.hypot((i % 5) - 2, Math.floor(i / 5) - 2)
      then(animate(t, [{ opacity: 1, transform: 'rotateY(0)' }, { opacity: 1, transform: 'rotateY(90deg)' }], { duration: 170, delay: distance * 110 }), () => {
        t.classList.add('won')
        t.querySelectorAll<HTMLElement>('[data-mark]').forEach((b) => { b.hidden = true })
        animate(t, [{ opacity: 1, transform: 'rotateY(-90deg)' }, { opacity: 1, transform: 'none' }], { duration: 220 })
      })
    })
    await wait(1150)
    // The colour has swept the board; now give every other square its real state back.
    tiles.forEach((t, i) => {
      if (winning.includes(i)) return
      const distance = Math.hypot((i % 5) - 2, Math.floor(i / 5) - 2)
      then(animate(t, [{ transform: 'rotateY(0)' }, { transform: 'rotateY(90deg)' }], { duration: 150, delay: distance * 60 }), () => {
        showTile(i, moves)
        animate(t, [{ transform: 'rotateY(-90deg)' }, { transform: 'none' }], { duration: 200 })
      })
    })
    await wait(550)
    spotlight(400)
    await reveal()
  }

  async function recall() {
    const n = moves.length // 0 when an opponent forfeits early
    const back = Math.min(62, 1000 / Math.max(1, n))
    const forward = Math.min(140, 2800 / Math.max(1, n))
    await wait(450)
    animate(ring, [
      { opacity: 0, transform: 'rotate(0) scale(.9)' },
      { opacity: 0.9, transform: 'rotate(-200deg) scale(1)', offset: 0.75 },
      { opacity: 0.9, transform: 'rotate(-240deg) scale(1)' },
    ], { duration: back * n + 700, easing: 'ease-in-out' })
    animate(board, [{ filter: 'none' }, { filter: 'saturate(.25) sepia(.5) brightness(1.1)' }], { duration: 350 })
    await wait(300)
    for (let k = n - 1; k >= 0; k--) {
      showMoves(k)
      burst(at(moves[k].position), 5, { colour: '#f7cc4d', v: 80, life: 0.5, g: -60 })
      await wait(back)
    }
    animate(board, [{ filter: 'saturate(.25) sepia(.5) brightness(1.1)' }, { filter: 'none' }], { duration: 300 })
    await wait(420)
    animate(ring, [{ opacity: 0.9, transform: 'rotate(-240deg)' }, { opacity: 0.5, transform: 'rotate(120deg)' }], {
      duration: forward * n + 500, easing: 'ease-in',
    })
    for (let k = 0; k < n; k++) {
      const { mark, position } = moves[k]
      const final = k === n - 1
      showMoves(k + 1)
      animate(tiles[position], [{ transform: `scale(${final ? 1.5 : 1.22})` }, { transform: 'none' }], { duration: final ? 380 : 240 })
      burst(at(position), final ? 60 : 8, { colour: story.colours[mark], v: final ? 320 : 120 })
      // Speeds up towards the end, then holds on the winning move.
      await wait(final ? 380 : forward * (1.35 - (0.7 * k) / n))
    }
    winning.forEach(glow)
    tiles.forEach((t, i) => {
      if (!winning.includes(i)) animate(t, [{}, { opacity: 0.35 }], { duration: 400 })
    })
    lines.forEach((line) => beam(at(line[0]), at(line[4]), 480))
    await wait(520)
    lines.forEach((line) => shockwave(at(line[4])))
    await wait(500)
    animate(ring, [{ opacity: 0.5 }, { opacity: 0 }], { duration: 500 })
    drawings = []
    spotlight(400)
    await reveal()
  }

  async function ascend() {
    // Everything the winner completed rises, not only the winning lines, which go first and glow.
    const raised = [...winning]
    tiles.forEach((t, i) => {
      if (!winning.includes(i) && (t.classList.contains('won') || t.classList.contains('free'))) raised.push(i)
    })
    await wait(450)
    for (const i of raised) {
      tiles[i].style.zIndex = '5'
      if (winning.includes(i)) glow(i)
      burst(at(i), 12)
      await wait(Math.min(120, 900 / raised.length))
    }
    animate(board, Array.from({ length: 12 }, (_, k) => ({
      transform: k === 11 ? 'none' : `translate(${(k % 2 ? 1 : -1) * (1 + k * 0.45)}px, ${((k % 3) - 1) * k * 0.4}px)`,
    })), { duration: 700, easing: 'linear' })
    await wait(680)

    tiles.forEach((t, i) => {
      if (raised.includes(i)) return
      const turn = (Math.random() - 0.5) * 160
      const x = ((i % 5) - 2) * 36 + (Math.random() - 0.5) * 40
      animate(t, [
        {},
        { transform: `translate(${x * 0.25}px, -22px) rotate(${turn * 0.08}deg)`, opacity: 1, offset: 0.18, easing: 'cubic-bezier(.5,0,1,.6)' },
        { transform: `translate(${x}px, ${stage.clientHeight}px) rotate(${turn}deg)`, opacity: 0 },
      ], { duration: 1150, delay: (4 - Math.floor(i / 5)) * 70 + Math.random() * 160 })
    })
    await wait(430)

    const middle = at(12)
    const s = size()
    const start = performance.now()
    draw((now, _w, h) => {
      const half = s * 2.7 * Math.min(1, Math.max(0, now - start) / 700)
      const light = ctx.createLinearGradient(middle.x - half, 0, middle.x + half, 0)
      light.addColorStop(0, `${GLOW}00`)
      light.addColorStop(0.5, '#c8ffe1')
      light.addColorStop(1, `${GLOW}00`)
      ctx.globalAlpha = 0.26 + 0.05 * Math.sin(now / 300)
      ctx.fillStyle = light
      ctx.fillRect(middle.x - half, 0, half * 2, h)
      if (Math.random() < 0.6) {
        particles.push({
          x: middle.x + (Math.random() - 0.5) * s * 4.4, y: h, vx: 0, vy: -120 - Math.random() * 200, g: -40,
          r: 1 + Math.random() * 2, colour: Math.random() < 0.5 ? '#fff' : GLOW, life: 2, max: 2,
        })
      }
    })
    animate(ring, [{ opacity: 0, transform: 'rotate(0) scale(.6)' }, { opacity: 0.4, transform: 'rotate(90deg) scale(.92)' }], { duration: 1600 })

    // Keep long names inside the circle.
    const title = banner.querySelector('p')!
    title.style.maxWidth = `${s * 3.3}px`
    title.style.fontSize = `${s * 0.44}px`
    // The completed squares form a slowly turning circle around the winner's symbol.
    const radius = s * 2.3
    // Small enough that neighbours only touch at the corners, even where the circle runs diagonally.
    const scale = Math.min(0.72, 4.6 * Math.sin(Math.PI / raised.length) * Math.SQRT1_2 + 0.05)
    raised.forEach((i, k) => {
      const p = at(i)
      const angle = (k / raised.length) * 360
      const place = (a: number, r: number, z: number, there: number) =>
        `translate(${(middle.x - p.x) * there}px, ${(middle.y - p.y) * there}px) rotate(${a}deg) translateY(${-r}px) rotate(${-a}deg) scale(${z})`
      then(animate(tiles[i], [{ transform: place(angle, 0, 1, 0) }, { transform: place(angle, radius, scale, 1) }], {
        duration: 1100, delay: k * 25, easing: 'cubic-bezier(.3,0,.2,1)',
      }), () => {
        animate(tiles[i], [{ transform: place(angle, radius, scale, 1) }, { transform: place(angle + 360, radius, scale, 1) }], {
          duration: 48000, iterations: Infinity, easing: 'linear',
        })
      })
    })
    await wait(1350)
    announce()
    onEnd()
  }

  tiles.forEach((t) => { t.style.zIndex = '' })
  showMoves(moves.length)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    animate(clock, [{ opacity: 0 }], { duration: 0 })
    spotlight(0)
    clearBoard(0)
    onEnd()
  } else {
    void { fuse, recall, ascend }[show]().catch((e) => { if (e !== STOP) throw e })
  }

  return () => {
    stopped = true
    cancelAnimationFrame(frame)
    timers.forEach((t) => { clearTimeout(t.id); t.cancel() })
    animations.forEach((a) => a.cancel())
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }
}
