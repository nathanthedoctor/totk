import { useCallback, useEffect, useState } from 'react'
import { canUsePasskeys, check } from './auth'
import { supabase } from './db'
import { call, useAction, type Player } from './games'

type Passkey = { id: string; friendly_name?: string; created_at: string }

function usePasskeys() {
  const [passkeys, setPasskeys] = useState<Passkey[]>()
  const { busy, error, run } = useAction()
  const load = useCallback(async () => {
    const { data, error } = await supabase.auth.passkey.list()
    check(error, 'Could not load your passkeys.')
    setPasskeys(data ?? [])
  }, [])
  useEffect(() => {
    load().catch(() => {})
  }, [load])

  const add = () =>
    run(async () => {
      const { error } = await supabase.auth.registerPasskey()
      check(error, 'The passkey was not added. Try again when you are ready.')
      await load()
    })
  const remove = (passkeyId: string) =>
    run(async () => {
      const { error } = await supabase.auth.passkey.delete({ passkeyId })
      check(error, 'Could not remove that passkey.')
      await load()
    })
  return { passkeys, busy, error, add, remove }
}

const NUDGE_KEY = 'totk-bingo-no-passkey-nudge'

/** Offers a passkey once in the lobby, until one is added or the offer is dismissed. */
export function PasskeyNudge() {
  const { passkeys, busy, error, add } = usePasskeys()
  const [hidden, setHidden] = useState(() => localStorage.getItem(NUDGE_KEY) !== null)
  if (hidden || !canUsePasskeys || !passkeys || passkeys.length > 0) return null
  return (
    <div className="panel nudge">
      <p>Add a passkey to sign in with your fingerprint, face or device PIN.</p>
      <div className="row">
        <button disabled={busy} onClick={() => void add()}>Add a passkey</button>
        <button
          className="link"
          onClick={() => {
            localStorage.setItem(NUDGE_KEY, '1')
            setHidden(true)
          }}
        >
          Not now
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

export function Settings({ player, onRenamed }: { player: Player; onRenamed: (p: Player) => void }) {
  const { passkeys, busy, error, add, remove } = usePasskeys()
  const [email, setEmail] = useState('')
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? ''))
  }, [])

  return (
    <main className="narrow">
      <h1>Settings</h1>

      <ChangeUsername player={player} onRenamed={onRenamed} />

      <section>
        <h2>Email</h2>
        <p>{email}</p>
        <p className="muted small">You sign in with this. Other players never see it, and it can't be changed.</p>
      </section>

      <section>
        <h2>Passkeys</h2>
        <p className="muted">Sign in with your fingerprint, face or device PIN instead of a password.</p>
        {passkeys && passkeys.length > 0 && (
          <ul className="list">
            {passkeys.map((p) => (
              <li key={p.id}>
                <span>
                  {p.friendly_name || 'Passkey'}{' '}
                  <span className="muted small">added {new Date(p.created_at).toLocaleDateString()}</span>
                </span>
                <button className="link" disabled={busy} onClick={() => void remove(p.id)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {canUsePasskeys ? (
          <div className="row"><button disabled={busy} onClick={() => void add()}>Add a passkey</button></div>
        ) : (
          <p className="muted">This browser does not support passkeys.</p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <ChangePassword email={email} />

      <section>
        <button onClick={() => void supabase.auth.signOut({ scope: 'local' })}>Sign out on this device</button>
      </section>
    </main>
  )
}

function ChangeUsername({ player, onRenamed }: { player: Player; onRenamed: (p: Player) => void }) {
  const [name, setName] = useState(player.username)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <section>
      <h2>Username</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setSaved(false)
          void run(async () => {
            const next = await call<Player>('change_username', { p_username: name })
            onRenamed(next)
            setName(next.username)
            setSaved(true)
          })
        }}
      >
        <div className="row tight">
          <input
            aria-label="Username"
            required
            minLength={2}
            maxLength={20}
            autoComplete="nickname"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button disabled={busy || name.trim() === player.username}>Save</button>
        </div>
      </form>
      {saved && <p className="ok" role="status">Username changed. Your games show the new name.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}

function ChangePassword({ email }: { email: string }) {
  const [password, setPassword] = useState('')
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <section>
      <h2>Change password</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setSaved(false)
          void run(async () => {
            const { error } = await supabase.auth.updateUser({ password })
            check(error)
            setPassword('')
            setSaved(true)
          })
        }}
      >
        <input type="text" hidden readOnly autoComplete="username" value={email} />
        <div className="row tight">
          <input
            type="password"
            aria-label="New password"
            placeholder="New password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button disabled={busy}>Save</button>
        </div>
      </form>
      {saved && <p className="ok" role="status">Password changed.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
