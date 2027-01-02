import { useCallback, useState } from 'react'
import { Loading, Mark } from './art'
import { call, describeGame, fetchHistory, GAME_LISTS, isSolo, useAction, useLive, type Player } from './games'
import { formatTime } from './progress'
import { RemoveGame } from './RemoveGame'

export function History({ player }: { player: Player }) {
  const load = useCallback(() => fetchHistory(player.id), [player.id])
  const { data: games, failed, reload } = useLive(load, GAME_LISTS)
  const solo = games?.filter(isSolo) ?? []
  const shared = games?.filter((g) => !isSolo(g)) ?? []
  const wins = shared.filter((g) => g.winner_id === player.id).length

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
          {shared.length > 0 && <p className="muted">You won {wins} of {shared.length} against other players.</p>}
          {solo.length > 1 && <ClearSolo count={solo.length} onDone={reload} />}
          <ul className="games history">
            {games.map((g) => {
              const winner = g.game_players.find((p) => p.player_id === g.winner_id)
              const won = g.winner_id === player.id
              const names = isSolo(g) ? 'Solo game' : g.game_players.map((p) => p.players.username).join(', ')
              return (
                <li key={g.id}>
                  <Mark mark={(winner ?? g.game_players[0]).mark} size={28} />
                  <div className="grow">
                    <strong>{names}</strong>
                    <p className="muted small">
                      {describeGame(g)}.{' '}
                      {new Date(g.finished_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                    </p>
                    {g.note && <p className="small">Note: {g.note}</p>}
                    {isSolo(g) && <RemoveGame game={g} onDone={reload} />}
                  </div>
                  <div className="outcome">
                    <strong className={won && !isSolo(g) ? 'won' : ''}>
                      {!winner ? 'Gave up' : isSolo(g) ? 'Finished' : won ? 'You won' : `${winner.players.username} won`}
                    </strong>
                    <span className="muted small">{formatTime(g.elapsed_ms)}</span>
                  </div>
                  <a className="button" href={`#/game/${g.code}`} aria-label={`See the board: ${names}`}>Board</a>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </main>
  )
}

function ClearSolo({ count, onDone }: { count: number; onDone: () => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <div className="clear">
      {asking ? (
        <>
          <p>Are you sure? All your finished solo games ({count}) are deleted for good.</p>
          <div className="row">
            <button
              className="danger"
              disabled={busy}
              onClick={() => void run(async () => {
                await call('remove_solo_games')
                await onDone()
              })}
            >
              Yes, remove them
            </button>
            <button onClick={() => setAsking(false)}>Keep them</button>
          </div>
        </>
      ) : (
        <button onClick={() => setAsking(true)}>Remove all solo games</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
