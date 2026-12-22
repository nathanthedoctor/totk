import { useState } from 'react'
import { call, DECKS, MODES, useAction, type GameDeck, type Mode } from './games'

export function NewGame() {
  const [deck, setDeck] = useState<GameDeck>('standard')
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
          {(Object.keys(DECKS) as GameDeck[]).map((d) => (
            <label key={d} className="option">
              <input type="radio" name="deck" checked={deck === d} onChange={() => setDeck(d)} />
              <span><strong>{DECKS[d].name}</strong><span className="muted small">{DECKS[d].about}</span></span>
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
