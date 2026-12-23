import { useState } from 'react'
import { call, isSolo, useAction, type Game, type Player } from './games'

/** Removes a started game for good. Everyone who played has to agree. */
export function RemoveGame(props: {
  game: Game
  player: Player
  onDone: () => Promise<void>
  onRemoved?: () => void
}) {
  const { game, player, onDone, onRemoved } = props
  const { busy, error, run } = useAction()
  const [asking, setAsking] = useState(false)
  const agreed = game.game_players.filter((p) => p.wants_removed)
  const mine = agreed.some((p) => p.player_id === player.id)
  const names = (players: Game['game_players']) => players.map((p) => p.players.username).join(', ')

  const send = (agree: boolean) =>
    run(async () => {
      const result = await call<string>('remove_game', { p_game: game.id, p_agree: agree })
      setAsking(false)
      if (result === 'removed' && onRemoved) onRemoved()
      else await onDone()
    })

  return (
    <div className="remove">
      {asking ? (
        <>
          <p className="small">
            {isSolo(game)
              ? 'Are you sure? The game is deleted for good.'
              : 'Are you sure? Everyone who played has to agree. Then the game is deleted for good.'}
          </p>
          <div className="row">
            <button className="danger" disabled={busy} onClick={() => void send(true)}>
              {isSolo(game) ? 'Yes, remove it' : 'Yes, ask the others'}
            </button>
            <button onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </>
      ) : mine ? (
        <p className="muted small">
          Waiting for {names(game.game_players.filter((p) => !p.wants_removed))} to agree to remove this game.{' '}
          <button className="link" disabled={busy} onClick={() => void send(false)}>Never mind</button>
        </p>
      ) : agreed.length > 0 ? (
        <>
          <p className="small">{names(agreed)} {agreed.length > 1 ? 'want' : 'wants'} to delete this game for good. Is that OK?</p>
          <div className="row">
            <button className="danger" disabled={busy} onClick={() => void send(true)}>Yes, remove it</button>
            <button disabled={busy} onClick={() => void send(false)}>No, keep it</button>
          </div>
        </>
      ) : (
        <button className="link" aria-label={`Remove game with ${names(game.game_players)}`} onClick={() => setAsking(true)}>Remove game</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
