import { useCallback } from 'react'
import { Loading, Mark } from './art'
import { DECKS, fetchHistory, MODES, useLive, type Player } from './games'
import { formatTime } from './progress'

export function History({ player }: { player: Player }) {
  const load = useCallback(() => fetchHistory(player.id), [player.id])
  const { data: games, failed, reload } = useLive(load)
  const wins = games?.filter((g) => g.winner_id === player.id).length ?? 0

  return (
    <main>
      <h1>History</h1>
      {failed && (
        <p className="error" role="alert">
          Could not load your games. <button className="link" onClick={() => void reload()}>Try again</button>
        </p>
      )}
      {!games ? (
        !failed && <Loading />
      ) : games.length === 0 ? (
        <p className="muted">Games you finish will show up here.</p>
      ) : (
        <>
          <p className="muted">You won {wins} of {games.length}.</p>
          <ul className="games history">
            {games.map((g) => {
              const winner = g.game_players.find((p) => p.player_id === g.winner_id)!
              const won = g.winner_id === player.id
              const names = g.game_players.map((p) => p.players.username).join(', ')
              return (
                <li key={g.id}>
                  <Mark mark={winner.mark} size={28} />
                  <div className="grow">
                    <strong>{names}</strong>
                    <p className="muted small">
                      {DECKS[g.deck].name}, {MODES[g.mode].name.toLowerCase()}.{' '}
                      {new Date(g.finished_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                    </p>
                  </div>
                  <div className="outcome">
                    <strong className={won ? 'won' : ''}>{won ? 'You won' : `${winner.players.username} won`}</strong>
                    <span className="muted small">{formatTime(g.elapsed_ms)}</span>
                  </div>
                  <a className="button" href={`#/game/${g.code}`} aria-label={`See the board from the game with ${names}`}>Board</a>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </main>
  )
}
