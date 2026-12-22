import { useState } from 'react'
import { Ring } from './art'
import { call, useAction, type Player } from './games'

export function SignIn({ onSignIn, joining }: { onSignIn: (p: Player) => void; joining?: string }) {
  const [name, setName] = useState('')
  const { busy, error, run } = useAction()

  return (
    <main className="entry">
      <Ring size={280} />
      <h1>TotK Bingo</h1>
      <p className="muted">
        {joining
          ? `Pick a username to see game ${joining}.`
          : 'Race your friends across Hyrule, one square at a time.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => onSignIn(await call<Player>('sign_in', { p_username: name })))
        }}
      >
        <label htmlFor="username">Username</label>
        <div className="row">
          <input
            id="username"
            required
            autoFocus
            autoComplete="username"
            minLength={2}
            maxLength={20}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="primary" disabled={busy}>Enter</button>
        </div>
        <p className="muted small">Played before? Use the same name to get your games back.</p>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main>
  )
}
