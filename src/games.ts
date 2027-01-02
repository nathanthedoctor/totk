import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, type Deck } from './db'

export type Player = { id: string; username: string }
export type Mode = 'line' | 'three_lines' | 'full' | 'most'
/** Only some early games are mixed. New games are Standard or Combat. */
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
  /** Each player has an extra challenge that gives an opponent a real-world penalty. */
  penalties: boolean
  status: Status
  created_at: string
  game_players: {
    player_id: string
    mark: number
    joined_at: string
    gave_up: boolean
    players: { username: string }
  }[]
}

export type Tile = { board: number; position: number; text: string | null }

/** A challenge of one player's own, and the penalty they can give for doing it. */
export type PenaltyCard = {
  /** Who gives it. */
  player_id: string
  challenge: string
  penalty: string
  /** Null until they do the challenge. */
  given_to: string | null
  given_at_ms: number | null
  /** The punished player says they did it. */
  done: boolean
}

export type GameDetail = Omit<Game, 'game_players'> & {
  elapsed_ms: number
  running_since: string | null
  /** Null while unfinished, and when someone gave up a solo game. */
  winner_id: string | null
  finished_at: string | null
  /** About the result, such as why the winner was changed. */
  note: string | null
  /** Cards not given yet are secret, so only your own is ever among them. */
  penalty_cards: PenaltyCard[]
  game_players: (Game['game_players'][number] & { marks: { position: number; created_at: string }[] })[]
  game_tiles: Tile[]
}

export const DECKS: Record<GameDeck, { name: string; about: string }> = {
  standard: { name: 'Standard', about: 'Exploring, cooking, shrines and a bit of fighting.' },
  combat: { name: 'Combat', about: 'Nearly all fighting. Harder.' },
  mixed: { name: 'Mixed', about: 'Half Standard, half Combat.' },
}

export const MODES: Record<Mode, { name: string; goal: string }> = {
  line: { name: 'One line', goal: 'Complete 5 in a row: across, down or diagonal.' },
  three_lines: { name: 'Three lines', goal: 'Complete 3 different lines. Lines can share squares.' },
  full: { name: 'Full board', goal: 'Complete every square on the board.' },
  // Always with lockout: otherwise everyone could catch up, which makes it a full board.
  most: { name: 'Most squares', goal: 'Get the most squares.' },
}

export const EXTRA_MODES = {
  lockout: {
    name: 'Lockout',
    about: 'Once someone does a challenge, it is blocked for everyone else. If nobody can complete bingo rows to win, most squares wins.',
  },
  mirror: { name: 'Mirror', about: 'Everyone gets the same board. Otherwise each player gets a different one.' },
  penalties: {
    name: 'Penalties',
    about: 'Everyone gets a different extra challenge and a different real-world penalty, and only you can see yours. Do the challenge to give an opponent the penalty. Needs 2 or more players.',
  },
}
export type ExtraMode = keyof typeof EXTRA_MODES

/** Started or finished with nobody else in it. */
export const isSolo = (g: Game) => g.status !== 'waiting' && g.game_players.length === 1

/** The game's settings in one line, such as "Mixed, one line, lockout". */
export function describeGame(g: Game) {
  const modes = isSolo(g) ? [] : [g.lockout && 'lockout', g.mirror && 'mirror', g.penalties && 'penalties']
  return [DECKS[g.deck].name, MODES[g.mode].name.toLowerCase(), ...modes].filter(Boolean).join(', ')
}

export const MAX_PLAYERS = 6

const GAME_FIELDS = `id, code, host_id, deck, mode, free_centre, lockout, mirror, penalties, status, created_at,
  game_players (player_id, mark, joined_at, gave_up, players (username))`

const byJoinTime = <T extends Game>(g: T): T => ({
  ...g,
  game_players: [...g.game_players].sort((a, b) => a.joined_at.localeCompare(b.joined_at)),
})

const DAY_MS = 24 * 60 * 60 * 1000

/** A player's unfinished games, and the recent ones they could join. */
export async function fetchLobby(playerId: string): Promise<{ mine: Game[]; open: Game[] }> {
  // Asked for separately, so that a busy lobby can never push out your own games.
  const [mine, open] = await Promise.all([
    supabase
      .from('games')
      .select(`${GAME_FIELDS}, mine:game_players!inner (player_id)`)
      .neq('status', 'finished')
      .eq('mine.player_id', playerId)
      .order('created_at', { ascending: false })
      .returns<Game[]>(),
    supabase
      .from('games')
      .select(GAME_FIELDS)
      .eq('status', 'waiting')
      .gt('created_at', new Date(Date.now() - DAY_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(50)
      .returns<Game[]>(),
  ])
  const error = mine.error ?? open.error
  if (error) throw new Error(error.message)
  return {
    mine: mine.data!.map(byJoinTime),
    open: open.data!
      .filter((g) => g.game_players.length < MAX_PLAYERS && !g.game_players.some((p) => p.player_id === playerId))
      .map(byJoinTime),
  }
}

export type FinishedGame = Game & { elapsed_ms: number; winner_id: string | null; finished_at: string; note: string | null }

export async function fetchHistory(playerId: string): Promise<FinishedGame[]> {
  const { data, error } = await supabase
    .from('games')
    .select(`${GAME_FIELDS}, elapsed_ms, winner_id, finished_at, note, mine:game_players!inner (player_id)`)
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
      elapsed_ms, running_since, winner_id, finished_at, note,
      game_tiles (board, position, text),
      penalty_cards (player_id, challenge, penalty, given_to, given_at_ms, done),
      game_players (player_id, mark, joined_at, gave_up, players (username), marks (position, created_at))`,
    )
    .eq('code', code)
    .returns<GameDetail[]>()
  if (error) throw new Error(error.message)
  return data[0] ? byJoinTime(data[0]) : null
}

/** Calls a game function. Throws an Error whose message is fit to show the player. */
export type Message = { id: number; player_id: string; text: string; created_at: string }

/** The latest messages in a game, oldest first. Only its players get any. */
export async function fetchMessages(gameId: string): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, player_id, text, created_at')
    .eq('game_id', gameId)
    .order('id', { ascending: false })
    .limit(200)
    .returns<Message[]>()
  if (error) throw new Error(error.message)
  return data.reverse()
}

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
const RECHECK_MS = 60_000

/** Tables to watch. Pass one of these, not a new array on every render. */
export const GAME_LISTS = ['games', 'game_players']
export const ONE_GAME = ['games', 'game_players', 'marks', 'penalty_cards']

/**
 * Loads data and reloads it whenever one of the tables changes. With gameIdOf, changes to
 * other games are ignored.
 */
export function useLive<T>(load: () => Promise<T>, tables: string[], gameIdOf?: (data: T) => string | undefined) {
  const [data, setData] = useState<T>()
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const newest = useRef<Promise<void>>(Promise.resolve())
  const only = useRef<string>(undefined)
  only.current = data === undefined ? undefined : gameIdOf?.(data)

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
    const channel = supabase.channel(`live-${++channelCount}`)
    for (const table of tables) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, (change) => {
        // A deleted row comes with only its key, which includes the game except in messages.
        const row = (change.eventType === 'DELETE' ? change.old : change.new) as { id?: string; game_id?: string }
        const id = table === 'games' ? row.id : row.game_id
        if (!only.current || !id || id === only.current) soon()
      })
    }
    channel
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
    // In case live updates fail without saying so.
    const recheck = setInterval(onVisible, RECHECK_MS)
    return () => {
      latest.current++
      // A load still running must not end up waiting for itself.
      newest.current = Promise.resolve()
      clearInterval(recheck)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [reload, tables])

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
