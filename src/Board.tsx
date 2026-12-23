import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Mark, MARKS } from './art'
import { matchStory } from './celebrate'
import { call, MODES, play, useAction, type GameDetail, type Player } from './games'
import { formatTime, progress } from './progress'
import { WinShow } from './WinShow'

const HEARTBEAT_MS = 60_000

/** Tells the server the board is open, and learns how far off this device's clock is. */
function useServerOffset(gameId: string) {
  const [offset, setOffset] = useState(0)
  useEffect(() => {
    let live = true
    const beat = async () => {
      const sent = Date.now()
      try {
        const server = await call<number>('heartbeat', { p_game: gameId })
        if (live) setOffset(server - (sent + Date.now()) / 2)
      } catch {
        // The next beat will do.
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void beat()
    }
    void beat()
    const timer = setInterval(() => void beat(), HEARTBEAT_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [gameId])
  return offset
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Plays the win once per device, including for someone who was away when it happened. */
function useWinShow(game: GameDetail) {
  const [showing, setShowing] = useState(false)
  const { id, finished_at } = game
  useEffect(() => {
    if (!finished_at || Date.now() - Date.parse(finished_at) > DAY_MS) return
    const key = `totk-bingo-seen-${id}`
    if (localStorage.getItem(key)) return
    localStorage.setItem(key, '1')
    setShowing(true)
  }, [id, finished_at])
  const close = useCallback(() => setShowing(false), [])
  return { showing, close, watch: () => setShowing(true) }
}

function Clock({ game, offset }: { game: GameDetail; offset: number }) {
  const [, tick] = useState(0)
  const running = game.running_since !== null
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(timer)
  }, [running])
  const extra = game.running_since ? Date.now() + offset - Date.parse(game.running_since) : 0
  return <div className="clock" role="timer">{formatTime(game.elapsed_ms + Math.max(0, extra))}</div>
}

export function Board(props: { game: GameDetail; player: Player; reload: () => Promise<void> }) {
  const { game, player, reload } = props
  const offset = useServerOffset(game.id)
  const { busy, error, run } = useAction()
  const [markError, setMarkError] = useState('')
  // Squares shown as changed before the server has answered.
  const [pending, setPending] = useState<Record<number, boolean>>({})
  const wanted = useRef(new Map<number, boolean>())
  const [deleting, setDeleting] = useState(false)
  const show = useWinShow(game)

  const ids = { p_game: game.id }
  const free = game.free_centre ? [12] : []
  const marksOf = (p: GameDetail['game_players'][number]) =>
    new Set([...p.marks.map((m) => m.position), ...free])

  const me = game.game_players.find((p) => p.player_id === player.id)!
  const others = game.game_players.filter((p) => p !== me)
  const winner = game.game_players.find((p) => p.player_id === game.winner_id)
  const mine = marksOf(me)
  for (const [position, done] of Object.entries(pending)) {
    if (done) mine.add(+position)
    else mine.delete(+position)
  }
  const my = progress(game.mode, mine)
  const playing = game.status === 'playing'
  const winning = new Set(winner ? matchStory(game).lines.flat() : [])
  const tiles = [...game.game_tiles].sort((a, b) => a.position - b.position)

  async function toggle(position: number) {
    if (!playing) return
    const done = !(wanted.current.get(position) ?? mine.has(position))
    const saving = wanted.current.has(position)
    wanted.current.set(position, done)
    setPending((p) => ({ ...p, [position]: done }))
    setMarkError('')
    // A tap during a save is picked up by the loop already running for that square.
    if (saving) return
    try {
      let saved: boolean
      do {
        saved = wanted.current.get(position)!
        await play('set_square', { ...ids, p_position: position, p_done: saved })
        await reload()
      } while (saved !== wanted.current.get(position))
    } catch (e) {
      setMarkError((e as Error).message)
      await reload()
    }
    wanted.current.delete(position)
    setPending(({ [position]: _, ...rest }) => rest)
  }

  const act = (fn: string, extra = {}) =>
    run(async () => {
      try {
        await play(fn, { ...ids, ...extra })
      } finally {
        await reload()
      }
    })

  return (
    <main className="play">
      {show.showing && winner && <WinShow game={game} player={player} onClose={show.close} />}
      <div className="top">
        <Clock game={game} offset={offset} />
        {winner ? (
          <h1 role="status">{winner === me ? 'You win!' : `${winner.players.username} wins!`}</h1>
        ) : (
          <button className={playing ? '' : 'primary'} disabled={busy} onClick={() => void act('set_paused', { p_paused: playing })}>
            {playing ? 'Pause' : 'Resume'}
          </button>
        )}
        <p className="muted small goal">
          {game.status === 'paused' ? 'Paused for everyone. Resume to mark squares.' : MODES[game.mode].goal}
        </p>
      </div>

      <ol
        className={`board ${playing ? '' : `locked ${game.status}`}`}
        style={{
          '--mine': MARKS[me.mark].colour,
          '--winner': winner && MARKS[winner.mark].colour,
        } as CSSProperties}
      >
        {tiles.map((t) => {
          if (t.text === null) {
            return (
              <li key={t.position} className={winning.has(t.position) ? 'winning' : ''}>
                <div className="tile free">Free</div>
              </li>
            )
          }
          const done = mine.has(t.position)
          const doneBy = others.filter((p) => marksOf(p).has(t.position))
          return (
            <li key={t.position} className={winning.has(t.position) ? 'winning' : ''}>
              <button
                className={`tile ${done ? 'done' : ''}`}
                aria-pressed={done}
                aria-disabled={!playing}
                aria-label={
                  t.text + (winning.has(t.position) ? '. Winning square' : '') + (doneBy.length ? `. Done by ${doneBy.map((p) => p.players.username).join(', ')}` : '')
                }
                onClick={() => void toggle(t.position)}
              >
                {done && (
                  <span className="stamp">
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={MARKS[me.mark].path} /></svg>
                  </span>
                )}
                <span className="label">{t.text}</span>
                {doneBy.length > 0 && (
                  <span className="badges">
                    {doneBy.map((p) => <span key={p.player_id}><Mark mark={p.mark} size={16} /></span>)}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ol>

      <div className="side">
        <div className="person"><Mark mark={me.mark} /> <strong>You</strong></div>
        <p className="progress">{my.text}</p>
        {!winner && (
          <button className={my.met && playing ? 'primary ready' : ''} disabled={!my.met || !playing || busy} onClick={() => void act('confirm_win')}>
            Confirm win
          </button>
        )}
        {winner && (
          <div className="row">
            <button onClick={show.watch}>Watch the win</button>
            <a className="button" href="#/">Lobby</a>
            <a className="button" href="#/history">History</a>
          </div>
        )}
        {(markError || error) && <p className="error" role="alert">{markError || error}</p>}

        {others.length > 0 && (
          <div className="minis">
            {others.map((p) => {
              const done = marksOf(p)
              const status = progress(game.mode, done).text
              return (
                <div key={p.player_id} className="mini">
                  <div className="person"><Mark mark={p.mark} size={18} /> <span>{p.players.username}</span></div>
                  <div className="cells" role="img" aria-label={`${p.players.username}'s board: ${status}`}>
                    {tiles.map((t) => (
                      <i key={t.position} style={done.has(t.position) ? { background: MARKS[p.mark].colour } : undefined} />
                    ))}
                  </div>
                  <p className="muted small">{status}</p>
                </div>
              )
            })}
          </div>
        )}

        {game.host_id === player.id && !winner && (
          <div className="manage">
            {deleting ? (
              <>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => void run(async () => {
                    await call('delete_game', ids)
                    location.hash = '#/'
                  })}
                >
                  Delete for everyone
                </button>{' '}
                <button onClick={() => setDeleting(false)}>Keep it</button>
              </>
            ) : (
              <button className="link" onClick={() => setDeleting(true)}>Delete game</button>
            )}
          </div>
        )}
      </div>
    </main>
  )
}
