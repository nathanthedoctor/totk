import { useCallback, useState } from 'react'
import { Loading, Mark, MARKS, Ring } from './art'
import { Board } from './Board'
import { Chat } from './Chat'
import {
  call, DECKS, EXTRA_MODES, fetchGame, MAX_PLAYERS, MODES, ONE_GAME, useAction, useLive, type Game, type GameDetail, type Player,
} from './games'

const gameId = (g: GameDetail | null) => g?.id
const CHAT_AFTER_MS = 60 * 60 * 1000
const canShare = typeof navigator !== 'undefined' && 'share' in navigator

export function GamePage({ code, player }: { code: string; player: Player }) {
  const load = useCallback(() => fetchGame(code), [code])
  const { data: game, failed, reload } = useLive(load, ONE_GAME, gameId)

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
    return <Notice title="This game is gone" text="It was cancelled, or the link is wrong." />
  }
  const joined = game.game_players.some((p) => p.player_id === player.id)
  if (game.status !== 'waiting' && !joined) {
    return <Notice title="Already started" text="New players can't join once a game is under way." />
  }
  // Re-checked at least once a minute, when the game reloads.
  const chatOpen = !game.finished_at || Date.now() - Date.parse(game.finished_at) < CHAT_AFTER_MS
  return (
    <>
      {game.status === 'waiting'
        ? <WaitingRoom game={game} player={player} reload={reload} />
        : <Board game={game} player={player} reload={reload} />}
      {joined && game.game_players.length > 1 && chatOpen && <Chat game={game} player={player} />}
    </>
  )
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
      await call(fn, { p_game: game.id, ...extra })
      await reload()
    })
  const leave = () =>
    run(async () => {
      await call('leave_game', { p_game: game.id })
      location.hash = '#/'
    })

  async function share() {
    try {
      await navigator.share({ title: 'TotK Bingo', text: 'Join my bingo game', url: location.href })
    } catch {
      // They closed the share sheet.
    }
  }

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
                  {[p.player_id === game.host_id && 'Host', p.player_id === player.id && 'You'].filter(Boolean).join(', ').replace(', You', ', you')}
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
            <dt>Challenges</dt><dd>{DECKS[game.deck].name}</dd>
            <dt>To win</dt><dd>{MODES[game.mode].goal}</dd>
            <dt>Boards</dt><dd>{game.mirror ? 'Everyone has the same board' : 'Everyone gets a different board'}</dd>
            {game.lockout && <><dt>Lockout</dt><dd>{EXTRA_MODES.lockout.about}</dd></>}
            {game.penalties && (
              <><dt>Penalties</dt><dd>{EXTRA_MODES.penalties.about} <a href="#/challenges/penalties">See them all</a></dd></>
            )}
          </dl>
          <h3>Invite link</h3>
          <div className="row">
            <input readOnly aria-label="Invite link" value={location.href.replace(/^https?:\/\//, '')} onFocus={(e) => e.target.select()} />
            {canShare && <button className="share" onClick={() => void share()}>Share</button>}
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
