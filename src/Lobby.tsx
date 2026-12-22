import { PasskeyNudge } from './Settings'
import { Loading, Mark, Ring } from './art'
import { DECKS, fetchGames, MAX_PLAYERS, MODES, useLive, type Game, type Player } from './games'

const STATUS = { waiting: 'Waiting to start', playing: 'In progress', paused: 'Paused', finished: 'Finished' }

export function Lobby({ player }: { player: Player }) {
  const { data: games, failed, reload } = useLive(fetchGames)

  const isMine = (g: Game) => g.game_players.some((p) => p.player_id === player.id)
  const mine = games?.filter(isMine) ?? []
  const others = games?.filter((g) => !isMine(g)) ?? []
  const open = others.filter((g) => g.status === 'waiting' && g.game_players.length < MAX_PLAYERS)
  const running = others.filter((g) => g.status !== 'waiting')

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
          {mine.length > 0 && <GameList title="Your games" games={mine} action={(g) => (g.status === 'waiting' ? 'Open' : 'Resume')} />}
          <GameList title="Open games" games={open} action={() => 'Join'} empty="Nobody is waiting right now. Start a game and share the link." />
          <p className="more"><a href="#/history">Your finished games</a></p>
          {running.length > 0 && <GameList title="Already under way" games={running} />}
        </>
      )}
    </main>
  )
}

function GameList(props: {
  title: string
  games: Game[]
  action?: (g: Game) => string
  empty?: string
}) {
  const { title, games, action, empty } = props
  return (
    <section>
      <h2>{title}</h2>
      {games.length === 0 && <p className="muted">{empty}</p>}
      <ul className="games">
        {games.map((g) => (
          <li key={g.id}>
            <div className="grow">
              <strong>{g.game_players.map((p) => p.players.username).join(', ')}</strong>
              <p className="muted small">
                {DECKS[g.deck].name}, {MODES[g.mode].name.toLowerCase()}. {STATUS[g.status]}.
              </p>
            </div>
            <span className="marks">
              {g.game_players.map((p) => <Mark key={p.player_id} mark={p.mark} size={20} />)}
            </span>
            {action && (
              <a
                className="button"
                href={`#/game/${g.code}`}
                aria-label={`${action(g)} game with ${g.game_players.map((p) => p.players.username).join(', ')}`}
              >
                {action(g)}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
