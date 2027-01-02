import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Mark, MARKS } from './art'
import { matchStory } from './celebrate'
import { call, MODES, play, useAction, type GameDetail, type Player } from './games'
import { News } from './News'
import { openPenalties, Penalties } from './Penalty'
import { PenaltyShows } from './PenaltyShow'
import { boardOf, formatTime, sameAs, standings } from './progress'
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
  return { showing, close }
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
  const [givingUp, setGivingUp] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const show = useWinShow(game)
  // Whose board is on screen, if not your own.
  const [viewing, setViewing] = useState<string>()
  useEffect(() => setViewing(undefined), [game.winner_id])

  const ids = { p_game: game.id }
  const me = game.game_players.find((p) => p.player_id === player.id)!
  const others = game.game_players.filter((p) => p !== me)
  const winner = game.game_players.find((p) => p.player_id === game.winner_id)
  const over = game.status === 'finished'
  const mine = new Set(me.marks.map((m) => m.position))
  for (const [position, done] of Object.entries(pending)) {
    if (done) mine.add(+position)
    else mine.delete(+position)
  }
  const { byPlayer, mostWins } = standings(game, { id: me.player_id, done: mine })
  const standing = (p: GameDetail['game_players'][number]) => byPlayer.get(p.player_id)!
  const my = standing(me)
  const playing = game.status === 'playing'
  const canMark = playing && !me.gave_up
  // With different boards, a finished game shows the winner's first.
  const shown = game.game_players.find((p) => p.player_id === viewing) ?? (game.mirror ? me : winner ?? me)
  const own = shown === me
  const racing = others.filter((p) => !p.gave_up)
  const winning = new Set(winner && (game.mirror || shown === winner) ? matchStory(game).squares : [])

  async function toggle(position: number) {
    if (!canMark || !own) return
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

  const cancel = () =>
    run(async () => {
      await play('cancel_game', ids)
      location.hash = '#/'
    })

  return (
    <main className="play">
      {show.showing && winner && <WinShow game={game} player={player} onClose={show.close} />}
      <News game={game} player={player} />
      <PenaltyShows game={game} player={player} />
      <div className="top">
        <Clock game={game} offset={offset} />
        {over ? (
          <h1 role="status">{!winner ? 'You gave up' : winner === me ? 'You win!' : `${winner.players.username} wins!`}</h1>
        ) : (
          <button className={playing ? '' : 'primary'} disabled={busy} onClick={() => void act('set_paused', { p_paused: playing })}>
            {playing ? 'Pause' : 'Resume'}
          </button>
        )}
        <p className="muted small goal">
          {game.status === 'paused'
            ? 'Paused for everyone. Resume to mark squares.'
            : mostWins && game.mode !== 'most' ? 'Nobody can complete bingo rows to win, so most squares wins.' : MODES[game.mode].goal}
        </p>
        {over && game.note && <p className="small goal">Note: {game.note}</p>}
        {!own && (
          <div className="viewing">
            <span className="person"><Mark mark={shown.mark} size={18} /> <span>{shown.players.username}'s board</span></span>
            <button onClick={() => setViewing(me.player_id)}>Back to yours</button>
          </div>
        )}
      </div>

      <ol
        aria-label={own ? 'Your board' : `${shown.players.username}'s board`}
        className={`board ${canMark && own ? '' : `locked ${game.status}`}`}
        style={{
          '--mine': MARKS[shown.mark].colour,
          '--winner': winner && MARKS[winner.mark].colour,
        } as CSSProperties}
      >
        {boardOf(game, shown).map((t) => {
          const { text } = t
          if (text === null) {
            return (
              <li key={t.position} className={winning.has(t.position) ? 'winning' : ''}>
                <div className="tile free">Free</div>
              </li>
            )
          }
          const done = standing(shown).done.has(t.position)
          const doneBy = game.game_players.filter((p) => p !== shown && standing(p).texts.has(sameAs(text)))
          const blocked = game.lockout && !done && doneBy.length > 0
          return (
            <li key={t.position} className={winning.has(t.position) ? 'winning' : ''}>
              <button
                className={`tile ${done ? 'done' : ''} ${blocked ? 'blocked' : ''}`}
                aria-pressed={done}
                aria-disabled={!canMark || !own || blocked}
                aria-label={
                  text + (blocked ? '. Blocked' : '') + (winning.has(t.position) ? '. Winning square' : '') + (doneBy.length ? `. Done by ${doneBy.map((p) => p.players.username).join(', ')}` : '')
                }
                onClick={() => {
                  if (!blocked) void toggle(t.position)
                }}
              >
                {done && (
                  <span className="stamp">
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={MARKS[shown.mark].path} /></svg>
                  </span>
                )}
                <span className="label">{text}</span>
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
        {!over && !me.gave_up && (
          <button className={my.met ? 'primary ready' : ''} disabled={!my.met || busy} onClick={() => void act('confirm_win')}>
            Confirm win
          </button>
        )}
        {over && (
          <div className="row">
            <a className="button" href="#/">Lobby</a>
            <a className="button" href="#/history">History</a>
          </div>
        )}
        {(markError || error) && <p className="error" role="alert">{markError || error}</p>}

        {others.length > 0 && !game.mirror && !over && (
          <p className="muted small hint">
            Small marks on your squares are challenges you share.
          </p>
        )}
        {others.length > 0 && (
          <div className="minis">
            {others.map((p) => {
              const { done, text: status } = standing(p)
              const penalties = openPenalties(game, p.player_id)
              const content = (
                <>
                  <div className="person">
                    <Mark mark={p.mark} size={18} /> <span>{p.players.username}</span>
                    <svg className="expand" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                      <path d="M8.5 1H13v4.5M13 1 8 6M5.5 13H1V8.5M1 13l5-5" />
                    </svg>
                  </div>
                  <div className="cells" role="img" aria-label={`${p.players.username}'s board: ${status}`}>
                    {boardOf(game, p).map((t) => (
                      <i key={t.position} style={done.has(t.position) ? { background: MARKS[p.mark].colour } : undefined} />
                    ))}
                  </div>
                  {penalties.length > 0 && <p className="penalized small">Doing a penalty</p>}
                  {penalties.map((c) => <p key={c.player_id} className="small">{c.penalty}</p>)}
                  {p.gave_up && <p className="muted small">Gave up</p>}
                  <span className="open small">{shown === p ? 'Back to yours' : 'View board'}</span>
                </>
              )
              return (
                <button
                  key={p.player_id}
                  className={`mini ${penalties.length ? 'is-penalized' : ''}`}
                  aria-pressed={shown === p}
                  aria-label={`See ${p.players.username}'s board. ${penalties.map((c) => `Doing a penalty: ${c.penalty} `).join('')}${status}`}
                  onClick={() => {
                    setViewing(shown === p ? me.player_id : p.player_id)
                    scrollTo({ top: 0 }) // On phones the board is above these.
                  }}
                >
                  {content}
                </button>
              )
            })}
          </div>
        )}

        <Penalties
          game={game}
          player={player}
          busy={busy}
          onGive={(to) => void act('give_penalty', { p_to: to })}
          onDone={(from) => void act('finish_penalty', { p_from: from })}
        />

        <div className="manage">
          {!over && !me.gave_up && !givingUp && !cancelling && (
            <button className="link" onClick={() => setGivingUp(true)}>Give up</button>
          )}
          {givingUp && !me.gave_up && !over && (
            <>
              <p className="small">
                {others.length === 0
                  ? "Are you sure? The game ends and moves to your history. This can't be undone."
                  : racing.length === 1
                  ? `${racing[0].players.username} wins the game. This can't be undone.`
                  : "You're out, and the others play on. This can't be undone."}
              </p>
              <div className="row">
                <button className="danger" disabled={busy} onClick={() => void act('give_up')}>Yes, give up</button>
                <button onClick={() => setGivingUp(false)}>Keep playing</button>
              </div>
            </>
          )}
          {!over && game.host_id === player.id && !givingUp && !cancelling && (
            <button className="link" onClick={() => setCancelling(true)}>Cancel game</button>
          )}
          {cancelling && !over && (
            <>
              <p className="small">
                The game ends{others.length > 0 && ' for everyone'} and is deleted. Nobody wins, and it won't be in
                {others.length > 0 ? " anyone's" : ' your'} history. This can't be undone.
              </p>
              <div className="row">
                <button className="danger" disabled={busy} onClick={() => void cancel()}>Yes, cancel game</button>
                <button onClick={() => setCancelling(false)}>Keep playing</button>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  )
}
