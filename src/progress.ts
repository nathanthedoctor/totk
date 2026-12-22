import type { Mode } from './games'

const FIVE = [0, 1, 2, 3, 4]

/** The 12 lines of a 5x5 board. private.goal_met in the database must agree with this. */
export const LINES: number[][] = [
  ...FIVE.map((r) => FIVE.map((c) => r * 5 + c)),
  ...FIVE.map((c) => FIVE.map((r) => r * 5 + c)),
  FIVE.map((i) => i * 6),
  FIVE.map((i) => 4 + i * 4),
]

const squares = (n: number) => `${n} square${n === 1 ? '' : 's'}`

export function progress(mode: Mode, done: Set<number>): { met: boolean; text: string } {
  if (mode === 'full') return { met: done.size === 25, text: `${done.size} of 25 squares` }
  const missing = LINES.map((line) => line.filter((p) => !done.has(p)).length)
  const complete = missing.filter((m) => m === 0).length
  if (mode === 'three_lines') return { met: complete >= 3, text: `${Math.min(complete, 3)} of 3 lines` }
  return {
    met: complete >= 1,
    text: complete ? 'Line complete' : `${squares(Math.min(...missing))} from a line`,
  }
}

export function formatTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}
