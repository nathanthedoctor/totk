import { useState } from 'react'
import { call, useAction, type Game } from './games'

/** Deletes a finished solo game. Games with other players stay in everyone's history. */
export function RemoveGame({ game, onDone }: { game: Game; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction()
  const [asking, setAsking] = useState(false)
  return (
    <div className="remove">
      {asking ? (
        <>
          <p className="small">Are you sure? The game is deleted for good.</p>
          <div className="row">
            <button
              className="danger"
              disabled={busy}
              onClick={() => void run(async () => {
                await call('remove_game', { p_game: game.id })
                await onDone()
              })}
            >
              Yes, remove it
            </button>
            <button onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </>
      ) : (
        <button className="link" onClick={() => setAsking(true)}>Remove game</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
