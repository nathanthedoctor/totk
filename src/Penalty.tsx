import { useState } from 'react'
import { Mark } from './art'
import type { GameDetail, PenaltyCard, Player } from './games'
import { formatTime } from './progress'

export const nameOf = (game: GameDetail, id: string | null) =>
  game.game_players.find((p) => p.player_id === id)?.players.username ?? 'Someone'

/** Penalties a player got and has not completed yet. */
export const openPenalties = (game: GameDetail, id: string) =>
  game.status === 'finished' || game.game_players.find((p) => p.player_id === id)?.gave_up
    ? []
    : game.penalty_cards.filter((c) => c.given_to === id && !c.done)

/** Penalties you got, then the one you can give. Opponents' penalties show on their mini boards. */
export function Penalties(props: {
  game: GameDetail
  player: Player
  busy: boolean
  onGive: (to: string) => void
  onDone: (from: string) => void
}) {
  const { game, player, busy, onGive, onDone } = props
  const open = openPenalties(game, player.id)
  const got = game.penalty_cards
    .filter((c) => c.given_to === player.id)
    .sort((a, b) => a.given_at_ms! - b.given_at_ms!)
  const toGive = game.penalty_cards.find((c) => c.player_id === player.id && c.given_to === null)
  return (
    <>
      {got.map((c) => (
        <section key={c.player_id} className={`panel penalty ${open.includes(c) ? 'mine' : ''}`}>
          <h2>Your penalty</h2>
          <p>{c.penalty}</p>
          <p className="muted small">From {nameOf(game, c.player_id)} at {formatTime(c.given_at_ms ?? 0)}</p>
          {c.done && <p className="done small">Completed</p>}
          {open.includes(c) && (
            <button className="primary" disabled={busy} onClick={() => onDone(c.player_id)}>I completed it</button>
          )}
        </section>
      ))}
      {toGive && game.status !== 'finished' && <ToGive card={toGive} game={game} player={player} busy={busy} onGive={onGive} />}
    </>
  )
}

function ToGive(props: { card: PenaltyCard; game: GameDetail; player: Player; busy: boolean; onGive: (to: string) => void }) {
  const { card, game, player, busy, onGive } = props
  const [choosing, setChoosing] = useState(false)
  const me = game.game_players.find((p) => p.player_id === player.id)!
  const others = game.game_players.filter((p) => p !== me && !p.gave_up)
  if (me.gave_up) return null
  const only = others.length === 1 ? others[0] : undefined
  return (
    <section className="panel penalty">
      <h2>Your penalty challenge</h2>
      <p><strong>{card.challenge}</strong></p>
      <h2 className="next">{only ? `What ${only.players.username} gets if you do it` : 'What an opponent gets if you do it'}</h2>
      <p>{card.penalty}</p>
      {choosing ? (
        <>
          <p className="small">
            {only ? `${only.players.username} gets the penalty now.` : 'Who gets the penalty?'} This can't be undone.
          </p>
          <div className="row">
            {only ? (
              <button className="primary" disabled={busy || game.status !== 'playing'} onClick={() => onGive(only.player_id)}>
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
          <p className="muted small">Only you can see this. It fills no square.</p>
          <button disabled={game.status !== 'playing'} onClick={() => setChoosing(true)}>I did it</button>
        </>
      )}
    </section>
  )
}
