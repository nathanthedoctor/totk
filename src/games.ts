import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, type Deck } from './db'

export type Player = { id: string; username: string }
export type Mode = 'line' | 'three_lines' | 'full' | 'most'
export type GameDeck = Deck | 'mixed'
export type Status = 'waiting' | 'playing' | 'paused' | 'finished'

export type Game = {
  id: string
  code: string
  host_id: string
  deck: GameDeck
  mode: Mode
  /** Only true for some early games. New games have no free square. */
  free_centre: boolean
  /** Once someone does a challenge, nobody else can. */
  lockout: boolean
  /** Everyone has the same board. */
  mirror: boolean
  /** One extra challenge gives an opponent a real-world penalty. */
  penalties: boolean
  status: Status
  created_at: string
  game_players: { player_id: string; mark: number; joined_at: string; players: { username: string } }[]
}

export type Tile = { board: number; position: number; text: string | null }

export type GameDetail = Omit<Game, 'game_players'> & {
  elapsed_ms: number
  running_since: string | null
  winner_id: string | null
  finished_at: string | null
  penalty_challenge: string | null
  /** Null until someone does the penalty challenge. */
  penalty: string | null
  penalty_by: string | null
  penalty_to: string | null
  penalty_at_ms: number | null
  /** How the punished player got out of it, if they did. */
  penalty_out: 'paid' | 'forfeit' | null
  game_players: (Game['game_players'][number] & { marks: { position: number; created_at: string }[] })[]
  game_tiles: Tile[]
}

export const DECKS: Record<GameDeck, { name: string; about: string }> = {
  standard: { name: 'Standard', about: 'Exploring, cooking, shrines and a bit of fighting.' },
  combat: { name: 'Combat', about: 'Nearly all fighting. Harder.' },
  mixed: { name: 'Mixed', about: 'Half Standard, half Combat, with no repeats.' },
}

export const MODES: Record<Mode, { name: string; goal: string }> = {
  line: { name: 'One line', goal: 'Complete 5 in a row: across, down or diagonal.' },
  three_lines: { name: 'Three lines', goal: 'Complete 3 different lines. Lines can share squares.' },
  full: { name: 'Full board', goal: 'Complete every square on the board.' },
  // Always with lockout: otherwise everyone could catch up, which makes it a full board.
  most: { name: 'Most squares', goal: 'Get the most squares. You win once nobody can catch up.' },
}

export const EXTRA_MODES = {
  lockout: {
    name: 'Lockout',
    about: 'Once someone does a challenge, it is blocked for everyone else. If nobody can complete bingo rows to win, most squares wins.',
  },
  mirror: { name: 'Mirror', about: 'Everyone gets the same board. Otherwise each player gets a different one.' },
  penalties: {
    name: 'Penalties',
    about: 'One extra challenge fills no square, but the first to do it gives an opponent a random real-world penalty. Needs 2 or more players.',
  },
}
export type ExtraMode = keyof typeof EXTRA_MODES

/** The game's settings in one line, such as "Mixed, one line, lockout". */
export const describeGame = (g: Game) =>
  [DECKS[g.deck].name, MODES[g.mode].name.toLowerCase(), g.lockout && 'lockout', g.mirror && 'mirror', g.penalties && 'penalties'].filter(Boolean).join(', ')

export const MAX_PLAYERS = 6

const GAME_FIELDS = `id, code, host_id, deck, mode, free_centre, lockout, mirror, penalties, status, created_at,
  game_players (player_id, mark, joined_at, players (username))`

const byJoinTime = <T extends Game>(g: T): T => ({
  ...g,
  game_players: [...g.game_players].sort((a, b) => a.joined_at.localeCompare(b.joined_at)),
})

export async function fetchGames(): Promise<Game[]> {
  const { data, error } = await supabase
    .from('games')
    .select(GAME_FIELDS)
    .neq('status', 'finished')
    .order('created_at', { ascending: false })
    .limit(200)
    .returns<Game[]>()
  if (error) throw new Error(error.message)
  return data.map(byJoinTime)
}

export type FinishedGame = Game & { elapsed_ms: number; winner_id: string; finished_at: string }

export async function fetchHistory(playerId: string): Promise<FinishedGame[]> {
  const { data, error } = await supabase
    .from('games')
    .select(`${GAME_FIELDS}, elapsed_ms, winner_id, finished_at, mine:game_players!inner (player_id)`)
    .eq('status', 'finished')
    .eq('mine.player_id', playerId)
    .order('finished_at', { ascending: false })
    .limit(200)
    .returns<FinishedGame[]>()
  if (error) throw new Error(error.message)
  return data.map(byJoinTime)
}

export async function fetchGame(code: string): Promise<GameDetail | null> {
  const { data, error } = await supabase
    .from('games')
    .select(
      `id, code, host_id, deck, mode, free_centre, lockout, mirror, penalties, status, created_at,
      elapsed_ms, running_since, winner_id, finished_at,
      penalty_challenge, penalty, penalty_by, penalty_to, penalty_at_ms, penalty_out, game_tiles (board, position, text),
      game_players (player_id, mark, joined_at, players (username), marks (position, created_at))`,
    )
    .eq('code', code)
    .returns<GameDetail[]>()
  if (error) throw new Error(error.message)
  return data[0] ? byJoinTime(data[0]) : null
}

export async function fetchPenalties(): Promise<string[]> {
  const { data, error } = await supabase.from('penalties').select('text').eq('active', true).order('id')
  if (error) throw new Error(error.message)
  return data.map((p) => p.text as string)
}

/** Calls a game function. Throws an Error whose message is fit to show the player. */
export async function call<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) {
    throw new Error(error.code === 'P0001' ? error.message : 'Something went wrong. Try again.')
  }
  return data as T
}

/** For functions that return their error message instead of raising it. */
export async function play(fn: string, args: Record<string, unknown>) {
  const problem = await call<string | null>(fn, args)
  if (problem) throw new Error(problem)
}

let channelCount = 0

/** Loads data and reloads it whenever any game or its players change. */
export function useLive<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const newest = useRef<Promise<void>>(Promise.resolve())

  // Resolves once the newest data is in, even if a later reload overtakes this one.
  const reload = useCallback((): Promise<void> => {
    const mine = ++latest.current
    const run = async () => {
      try {
        const next = await load()
        if (mine !== latest.current) return newest.current
        setData(next)
        setFailed(false)
      } catch {
        if (mine === latest.current) setFailed(true)
        else return newest.current
      }
    }
    return (newest.current = run())
  }, [load])

  useEffect(() => {
    void reload()
    let timer: ReturnType<typeof setTimeout> | undefined
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void reload(), 80)
    }
    const channel = supabase
      .channel(`live-${++channelCount}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_players' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'marks' }, soon)
      // Also catches up on anything missed before connecting or while disconnected.
      // Changes only start flowing at this message, which can come well after SUBSCRIBED.
      .on('system', {}, soon)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') soon()
      })
    const onVisible = () => {
      if (document.visibilityState === 'visible') soon()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      latest.current++
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [reload])

  return { data, failed, reload }
}

/** Runs one action at a time and keeps its error message. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}
