import { useState } from 'react'
import { Mark } from './art'
import type { GameDetail, PenaltyCard, Player } from './games'
import { formatTime } from './progress'

export const nameOf = (game: GameDetail, id: string | null) =>
  game.game_players.find((p) => p.player_id === id)?.players.username ?? 'Someone'

/** Has a penalty they have not completed yet. */
export const isPenalized = (game: GameDetail, id: string) =>
  game.status !== 'finished' && game.penalty_cards.some((c) => c.given_to === id && !c.done) &&
  !game.game_players.find((p) => p.player_id === id)?.gave_up

/** Penalties you got, then the one you can give, then everyone else's. */
export function Penalties(props: {
  game: GameDetail
  player: Player
  busy: boolean
  onGive: (to: string) => void
  onDone: (from: string) => void
}) {
  const { game, player, busy, onGive, onDone } = props
  const given = game.penalty_cards
    .filter((c) => c.given_to !== null)
    .sort((a, b) => a.given_at_ms! - b.given_at_ms!)
  const toGive = game.penalty_cards.find((c) => c.player_id === player.id && c.given_to === null)
  const show = (c: PenaltyCard) => (
    <Given key={c.player_id} card={c} game={game} player={player} busy={busy} onDone={() => onDone(c.player_id)} />
  )
  return (
    <>
      {given.filter((c) => c.given_to === player.id).map(show)}
      {toGive && game.status !== 'finished' && <ToGive card={toGive} game={game} player={player} busy={busy} onGive={onGive} />}
      {given.filter((c) => c.given_to !== player.id).map(show)}
    </>
  )
}

function Given(props: { card: PenaltyCard; game: GameDetail; player: Player; busy: boolean; onDone: () => void }) {
  const { card, game, player, busy, onDone } = props
  const mine = card.given_to === player.id
  const open = !card.done && game.status !== 'finished' && !game.game_players.find((p) => p.player_id === card.given_to)?.gave_up
  return (
    <section className={`panel penalty ${mine && open ? 'mine' : ''}`}>
      <h2>{mine ? 'Your penalty' : `${nameOf(game, card.given_to)}'s penalty`}</h2>
      <p>{card.penalty}</p>
      <p className="muted small">
        From {card.player_id === player.id ? 'you' : nameOf(game, card.player_id)} at {formatTime(card.given_at_ms ?? 0)}
      </p>
      {card.done && <p className="done small">Completed</p>}
      {open && !mine && <p className="muted small">Not completed yet</p>}
      {open && mine && <button className="primary" disabled={busy} onClick={onDone}>I completed it</button>}
    </section>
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
