import { useState } from 'react'
import type { Deck } from './db'
import { call, MODES, useAction, type Mode, type Player } from './games'

const DECKS: { id: Deck; name: string; about: string }[] = [
  { id: 'standard', name: 'Standard', about: 'Exploring, cooking, shrines and a bit of fighting.' },
  { id: 'combat', name: 'Combat', about: 'Nearly all fighting. Harder.' },
]

export function NewGame({ player }: { player: Player }) {
  const [deck, setDeck] = useState<Deck>('standard')
  const [mode, setMode] = useState<Mode>('line')
  const [freeCentre, setFreeCentre] = useState(false)
  const { busy, error, run } = useAction()

  return (
    <main className="narrow">
      <h1>New game</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const code = await call<string>('create_game', {
              p_player: player.id,
              p_deck: deck,
              p_mode: mode,
              p_free_centre: freeCentre,
            })
            location.replace(`#/game/${code}`)
          })
        }}
      >
        <fieldset>
          <legend>Challenges</legend>
          {DECKS.map((d) => (
            <label key={d.id} className="option">
              <input type="radio" name="deck" checked={deck === d.id} onChange={() => setDeck(d.id)} />
              <span><strong>{d.name}</strong><span className="muted small">{d.about}</span></span>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>How to win</legend>
          {(Object.keys(MODES) as Mode[]).map((m) => (
            <label key={m} className="option">
              <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
              <span><strong>{MODES[m].name}</strong><span className="muted small">{MODES[m].goal}</span></span>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Extras</legend>
          <label className="option">
            <input type="checkbox" checked={freeCentre} onChange={(e) => setFreeCentre(e.target.checked)} />
            <span><strong>Free centre square</strong><span className="muted small">The middle square counts for everyone.</span></span>
          </label>
        </fieldset>
        <div className="row">
          <button className="primary" disabled={busy}>Create game</button>
          <a className="button" href="#/">Cancel</a>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main>
  )
}
