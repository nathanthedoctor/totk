import { useState } from 'react'
import { call, DECKS, EXTRA_MODES, MODES, useAction, type ExtraMode, type Mode } from './games'
import type { Deck } from './db'

const CHOICES: Deck[] = ['standard', 'combat']

export function NewGame() {
  const [deck, setDeck] = useState<Deck>('standard')
  const [mode, setMode] = useState<Mode>('line')
  const [on, setOn] = useState<Record<ExtraMode, boolean>>({ lockout: false, mirror: false, penalties: false })
  const { busy, error, run } = useAction()
  const lockout = on.lockout || mode === 'most'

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
              p_free_centre: false,
              p_lockout: lockout,
              p_mirror: on.mirror,
              p_penalties: on.penalties,
            })
            location.replace(`#/game/${code}`)
          })
        }}
      >
        <fieldset>
          <legend>Challenges</legend>
          {CHOICES.map((d) => (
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
              <input
                type="checkbox"
                checked={m === 'lockout' ? lockout : on[m]}
                disabled={m === 'lockout' && mode === 'most'}
                onChange={(e) => setOn({ ...on, [m]: e.target.checked })}
              />
              <span><strong>{EXTRA_MODES[m].name}{m === 'lockout' && mode === 'most' && ' (always on for Most squares)'}</strong><span className="muted small">{EXTRA_MODES[m].about}</span></span>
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
