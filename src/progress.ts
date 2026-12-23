import type { GameDetail, Mode, Tile } from './games'

const FIVE = [0, 1, 2, 3, 4]

/** The 12 lines of a 5x5 board. private.reaches_goal in the database must agree with this. */
export const LINES: number[][] = [
  ...FIVE.map((r) => FIVE.map((c) => r * 5 + c)),
  ...FIVE.map((c) => FIVE.map((r) => r * 5 + c)),
  FIVE.map((i) => i * 6),
  FIVE.map((i) => 4 + i * 4),
]

type GamePlayer = GameDetail['game_players'][number]

/** A player's own board, or everyone's in a mirror game. */
export function boardOf(game: GameDetail, p: GamePlayer): Tile[] {
  return game.game_tiles
    .filter((t) => t.board === (game.mirror ? 0 : p.mark))
    .sort((a, b) => a.position - b.position)
}

/** How a challenge is recognised on another player's board. */
export const sameAs = (text: string) => text.toLowerCase()

const squares = (n: number) => `${n} square${n === 1 ? '' : 's'}`
const completeLines = (done: Set<number>) => LINES.filter((line) => line.every((p) => done.has(p))).length

export const reachesGoal = (mode: Mode, done: Set<number>) =>
  mode === 'full' || mode === 'most' ? done.size === 25 : completeLines(done) >= (mode === 'line' ? 1 : 3)

/** Whoever got out of a penalty by forfeiting. */
export const forfeiter = (game: GameDetail) => (game.penalty_out === 'forfeit' ? game.penalty_to : null)

export type Standing = {
  done: Set<number>
  /** Challenges done, as sameAs gives them. */
  texts: Set<string>
  met: boolean
  text: string
}

/**
 * Where every player stands. `mine` replaces one player's saved squares with what their
 * screen shows. private.goal_met in the database must agree with this.
 */
export function standings(game: GameDetail, mine?: { id: string; done: Set<number> }) {
  const rows = game.game_players.map((p) => {
    const tiles = boardOf(game, p)
    const done = new Set(mine?.id === p.player_id ? mine.done : p.marks.map((m) => m.position))
    if (game.free_centre) done.add(12)
    const texts = new Set(tiles.flatMap((t) => (t.text !== null && done.has(t.position) ? [sameAs(t.text)] : [])))
    const last = p.marks.reduce((a, m) => (m.created_at > a ? m.created_at : a), '')
    return { id: p.player_id, tiles, done, texts, last }
  })
  const all = rows.map((row) => {
    const taken = new Set(game.lockout ? rows.flatMap((o) => (o === row ? [] : [...o.texts])) : [])
    const possible = new Set(
      row.tiles.filter((t) => row.done.has(t.position) || t.text === null || !taken.has(sameAs(t.text))).map((t) => t.position),
    )
    return { ...row, possible }
  })
  const out = forfeiter(game)
  const racing = all.filter((r) => r.id !== out)
  // Lockout can put the goal out of everyone's reach. Then the most squares wins.
  const mostWins = game.mode === 'most'
    ? racing.length > 1
    : game.lockout && racing.length > 0 && !racing.some((r) => reachesGoal(game.mode, r.possible))

  const byPlayer = new Map<string, Standing>()
  for (const r of all) {
    if (r.id === out) {
      byPlayer.set(r.id, { done: r.done, texts: r.texts, met: false, text: 'Forfeited' })
      continue
    }
    const leads = mostWins && racing.every((o) =>
      o === r || (o.possible.size <= r.done.size &&
        (o.done.size < r.done.size || o.last > r.last || (o.last === r.last && o.id > r.id))))
    const met = reachesGoal(game.mode, r.done) || leads
    byPlayer.set(r.id, { done: r.done, texts: r.texts, met, text: describe(game.mode, r, mostWins, leads) })
  }
  return { byPlayer, mostWins }
}

function describe(mode: Mode, r: { done: Set<number>; possible: Set<number> }, mostWins: boolean, leads: boolean) {
  if (mostWins) return leads ? `${squares(r.done.size)}, can't be caught` : squares(r.done.size)
  if (!reachesGoal(mode, r.possible)) return `${squares(r.done.size)}, goal blocked`
  if (mode === 'full' || mode === 'most') return `${r.done.size} of 25 squares`
  if (mode === 'three_lines') return `${Math.min(completeLines(r.done), 3)} of 3 lines`
  if (completeLines(r.done)) return 'Line complete'
  const open = LINES.filter((line) => line.every((p) => r.possible.has(p)))
  return `${squares(Math.min(...open.map((line) => line.filter((p) => !r.done.has(p)).length)))} from a line`
}

export function formatTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}
