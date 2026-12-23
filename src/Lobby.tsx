import { useCallback } from 'react'
import { PasskeyNudge } from './Settings'
import { Loading, Mark, Ring } from './art'
import { describeGame, fetchLobby, GAME_LISTS, isSolo, useLive, type Game, type Player } from './games'

const STATUS = { waiting: 'Waiting to start', playing: 'In progress', paused: 'Paused', finished: 'Finished' }

export function Lobby({ player }: { player: Player }) {
  const load = useCallback(() => fetchLobby(player.id), [player.id])
  const { data: games, failed, reload } = useLive(load, GAME_LISTS)

  return (
    <main>
      <div className="hero">
        <div>
          <h1>Lobby</h1>
          <p className="muted">Start a game, or join one that's waiting for players.</p>
          <a className="button primary" href="#/new">New game</a>
        </div>
        <Ring size={170} />
      </div>

      <PasskeyNudge />

      {failed && (
        <p className="error" role="alert">
          Could not load the games. <button className="link" onClick={() => void reload()}>Try again</button>
        </p>
      )}
      {!games ? (
        !failed && <Loading />
      ) : (
        <>
          {games.mine.length > 0 && (
            <GameList title="Your games" games={games.mine} action={(g) => (g.status === 'waiting' ? 'Open' : 'Resume')} />
          )}
          <GameList title="Open games" games={games.open} action={() => 'Join'} empty="Nobody is waiting right now. Start a game and share the link." />
          <p className="more"><a href="#/history">Your finished games</a></p>
        </>
      )}
    </main>
  )
}

function GameList(props: {
  title: string
  games: Game[]
  action: (g: Game) => string
  empty?: string
}) {
  const { title, games, action, empty } = props
  return (
    <section>
      <h2>{title}</h2>
      {games.length === 0 && <p className="muted">{empty}</p>}
      <ul className="games">
        {games.map((g) => {
          const names = isSolo(g) ? 'Solo game' : g.game_players.map((p) => p.players.username).join(', ')
          return (
            <li key={g.id}>
              <div className="grow">
                <strong>{names}</strong>
                <p className="muted small">
                  {describeGame(g)}. {STATUS[g.status]}.
                </p>
              </div>
              <span className="marks">
                {g.game_players.map((p) => <Mark key={p.player_id} mark={p.mark} size={20} />)}
              </span>
              <a className="button" href={`#/game/${g.code}`} aria-label={`${action(g)}: ${names}`}>
                {action(g)}
              </a>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
