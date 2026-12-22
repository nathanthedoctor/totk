import { useCallback, useEffect, useState } from 'react'
import { Loading, Mark, MARKS, Ring } from './art'
import {
  call, DECK_NAMES, fetchGame, fetchTiles, MAX_PLAYERS, MODES, useAction, useLive,
  type Game, type Player, type Tile,
} from './games'

export function GamePage({ code, player }: { code: string; player: Player }) {
  const load = useCallback(() => fetchGame(code), [code])
  const { data: game, failed, reload } = useLive(load)

  if (game === undefined) {
    return (
      <main>
        {failed ? (
          <p className="error" role="alert">
            Could not load this game. <button className="link" onClick={() => void reload()}>Try again</button>
          </p>
        ) : (
          <Loading />
        )}
      </main>
    )
  }
  if (game === null) {
    return <Notice title="This game is gone" text="The host cancelled it, or the link is wrong." />
  }
  if (game.status === 'waiting') return <WaitingRoom game={game} player={player} reload={reload} />
  if (!game.game_players.some((p) => p.player_id === player.id)) {
    return <Notice title="Already started" text="New players can't join once a game is under way." />
  }
  return <Board game={game} />
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <main>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <p><a className="button" href="#/">Back to the lobby</a></p>
    </main>
  )
}

function WaitingRoom({ game, player, reload }: { game: Game; player: Player; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction()
  const [copied, setCopied] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const me = game.game_players.find((p) => p.player_id === player.id)
  const isHost = game.host_id === player.id
  const host = game.game_players.find((p) => p.player_id === game.host_id)?.players.username
  const full = game.game_players.length >= MAX_PLAYERS
  const act = (fn: string, extra = {}) =>
    run(async () => {
      await call(fn, { p_player: player.id, p_game: game.id, ...extra })
      await reload()
    })
  const leave = () =>
    run(async () => {
      await call('leave_game', { p_player: player.id, p_game: game.id })
      location.hash = '#/'
    })

  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // The link stays visible to copy by hand.
    }
  }

  return (
    <main>
      <div className="hero">
        <div>
          <h1>{isHost ? 'Your game' : `${host}'s game`}</h1>
          <p className="muted">
            {isHost
              ? 'Start when everyone is here.'
              : me
                ? `You're in. Waiting for ${host} to start.`
                : 'Check the rules, then join.'}
          </p>
        </div>
        <Ring size={130} />
      </div>

      <div className="columns">
        <section>
          <h2>Players <small className="muted">{game.game_players.length} of {MAX_PLAYERS}</small></h2>
          <ul className="list">
            {game.game_players.map((p) => (
              <li key={p.player_id}>
                <span className="person"><Mark mark={p.mark} /> {p.players.username}</span>
                <span className="muted small">
                  {[p.player_id === game.host_id && 'Host', p.player_id === player.id && 'You'].filter(Boolean).join(', ')}
                </span>
              </li>
            ))}
          </ul>
          {me && (
            <>
              <h3 className="pick-title">Pick your mark</h3>
              <div className="pick" role="group" aria-label="Pick your mark">
                {MARKS.map((m, i) => {
                  const owner = game.game_players.find((p) => p.mark === i)
                  const mine = me.mark === i
                  return (
                    <button
                      key={m.name}
                      aria-pressed={mine}
                      aria-label={owner && !mine ? `${m.name}, taken by ${owner.players.username}` : m.name}
                      title={m.name}
                      disabled={busy || (!!owner && !mine)}
                      onClick={() => !mine && void act('choose_mark', { p_mark: i })}
                    >
                      <Mark mark={i} size={28} />
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </section>

        <section>
          <h2>Rules for this game</h2>
          <dl>
            <dt>Challenges</dt><dd>{DECK_NAMES[game.deck]}</dd>
            <dt>To win</dt><dd>{MODES[game.mode].goal}</dd>
            <dt>Centre square</dt><dd>{game.free_centre ? 'Free for everyone' : 'A normal challenge'}</dd>
          </dl>
          <h3>Invite link</h3>
          <div className="row">
            <input readOnly aria-label="Invite link" value={location.href} onFocus={(e) => e.target.select()} />
            <button onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </section>
      </div>

      <div className="row bottom">
        {!me && (
          <button className="primary" disabled={busy || full} onClick={() => void act('join_game')}>
            {full ? 'Game is full' : 'Join game'}
          </button>
        )}
        {isHost && (
          <button className="primary" disabled={busy} onClick={() => void act('start_game')}>
            {game.game_players.length === 1 ? 'Start solo' : 'Start game'}
          </button>
        )}
        {me && !isHost && <button disabled={busy} onClick={() => void leave()}>Leave</button>}
        {isHost && !confirming && <button onClick={() => setConfirming(true)}>Cancel game</button>}
        {isHost && confirming && (
          <>
            <button className="danger" disabled={busy} onClick={() => void leave()}>Yes, cancel for everyone</button>
            <button onClick={() => setConfirming(false)}>Keep it</button>
          </>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  )
}

/** Read-only for now: marking, the clock and winning come in the next build step. */
function Board({ game }: { game: Game }) {
  const [tiles, setTiles] = useState<Tile[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    fetchTiles(game.id).then(setTiles, () => setFailed(true))
  }, [game.id])

  if (failed) return <main><p className="error" role="alert">Could not load the board. Refresh to try again.</p></main>
  if (!tiles) return <main><Loading /></main>
  return (
    <main className="play">
      <p className="muted">{MODES[game.mode].goal}</p>
      <ol className="board">
        {tiles.map((t) => <li key={t.position}>{t.text ?? 'Free'}</li>)}
      </ol>
      <p className="muted small">Marking squares is coming next. This board is saved.</p>
    </main>
  )
}
