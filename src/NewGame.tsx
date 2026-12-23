import { useState } from 'react'
import { call, DECKS, EXTRA_MODES, MODES, useAction, type ExtraMode, type GameDeck, type Mode } from './games'

export function NewGame() {
  const [deck, setDeck] = useState<GameDeck>('standard')
  const [mode, setMode] = useState<Mode>('line')
  const [on, setOn] = useState<Record<ExtraMode, boolean>>({ lockout: false, mirror: false, penalties: false, free_centre: false })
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
              p_free_centre: on.free_centre,
              p_lockout: on.lockout,
              p_mirror: on.mirror,
              p_penalties: on.penalties,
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
          <legend>Modes</legend>
          {(Object.keys(EXTRA_MODES) as ExtraMode[]).map((m) => (
            <label key={m} className="option">
              <input type="checkbox" checked={on[m]} onChange={(e) => setOn({ ...on, [m]: e.target.checked })} />
              <span><strong>{EXTRA_MODES[m].name}</strong><span className="muted small">{EXTRA_MODES[m].about}</span></span>
            </label>
          ))}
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
