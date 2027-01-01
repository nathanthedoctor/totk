import { useState } from 'react'
import { Mark } from './art'
import type { GameDetail, Player } from './games'
import { formatTime } from './progress'

export const nameOf = (game: GameDetail, id: string | null) =>
  game.game_players.find((p) => p.player_id === id)?.players.username ?? 'Someone'

/** The penalty challenge while it's up for grabs, then the penalty once someone earns it. */
export function PenaltyCard(props: {
  game: GameDetail
  player: Player
  busy: boolean
  onGive: (to: string) => void
  onSkip: (how: 'paid' | 'forfeit') => void
}) {
  const { game, player, busy, onGive, onSkip } = props
  const [choosing, setChoosing] = useState(false)
  const [skipping, setSkipping] = useState<'paid' | 'forfeit'>()
  if (!game.penalty_challenge) return null
  const me = game.game_players.find((p) => p.player_id === player.id)!

  if (game.penalty) {
    const mine = game.penalty_to === player.id
    const giver = game.penalty_by === player.id ? 'you' : nameOf(game, game.penalty_by)
    const victim = mine ? 'You' : nameOf(game, game.penalty_to)
    const canSkip = mine && !game.penalty_out && !me.gave_up && game.status === 'playing'
    return (
      <section className={`panel penalty ${mine && !game.penalty_out ? 'mine' : ''}`}>
        <h2>{mine ? 'Your penalty' : `${nameOf(game, game.penalty_to)}'s penalty`}</h2>
        <p>{game.penalty_out ? <s>{game.penalty}</s> : game.penalty}</p>
        {game.penalty_out === 'paid' && <p><strong>{victim} bought a way out. {mine ? 'You owe' : `${victim} owes`} {giver} $5.</strong></p>}
        {game.penalty_out === 'forfeit' && <p><strong>{victim} forfeited instead.</strong></p>}
        <p className="muted small">
          From {giver} at {formatTime(game.penalty_at_ms ?? 0)}
        </p>
        {canSkip && !skipping && (
          <div className="row">
            <button onClick={() => setSkipping('paid')}>Pay $5 instead</button>
            <button onClick={() => setSkipping('forfeit')}>Forfeit</button>
          </div>
        )}
        {canSkip && skipping && (
          <>
            <p className="small">
              {skipping === 'paid'
                ? `You'll owe ${giver} $5, and you pay them yourself. This can't be undone.`
                : game.game_players.filter((p) => !p.gave_up).length === 2
                  ? `${nameOf(game, game.game_players.find((p) => !p.gave_up && p !== me)!.player_id)} wins the game. This can't be undone.`
                  : `You're out, and the others play on. This can't be undone.`}
            </p>
            <div className="row">
              <button className={skipping === 'forfeit' ? 'danger' : 'primary'} disabled={busy} onClick={() => onSkip(skipping)}>
                {skipping === 'paid' ? 'Yes, pay $5' : 'Yes, forfeit'}
              </button>
              <button className="link" onClick={() => setSkipping(undefined)}>Never mind</button>
            </div>
          </>
        )}
      </section>
    )
  }
  if (game.status === 'finished') return null

  const others = game.game_players.filter((p) => p !== me && !p.gave_up)
  return (
    <section className="panel penalty">
      <h2>Penalty challenge</h2>
      <p><strong>{game.penalty_challenge}</strong></p>
      {choosing ? (
        <>
          <p className="small">
            {others.length === 1
              ? `${others[0].players.username} gets a random penalty. This can't be undone.`
              : "Who gets the penalty? This can't be undone."}
          </p>
          <div className="row">
            {others.length === 1 ? (
              <button className="primary" disabled={busy || game.status !== 'playing'} onClick={() => onGive(others[0].player_id)}>
                Confirm
              </button>
            ) : others.map((p) => (
              <button key={p.player_id} disabled={busy || game.status !== 'playing'} onClick={() => onGive(p.player_id)}>
                <span className="person"><Mark mark={p.mark} size={18} /> {p.players.username}</span>
              </button>
            ))}
            <button className="link" onClick={() => setChoosing(false)}>Not yet</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">First to do it gives an opponent a random penalty. It fills no square.</p>
          {!me.gave_up && <button disabled={game.status !== 'playing'} onClick={() => setChoosing(true)}>I did it</button>}
        </>
      )}
    </section>
  )
}
