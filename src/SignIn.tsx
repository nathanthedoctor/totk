import { useState } from 'react'
import { Ring } from './art'
import { canUsePasskeys, check } from './auth'
import { openedDeadLink, supabase } from './db'
import { call, useAction, type Player } from './games'

export function SignIn({ joining }: { joining?: string }) {
  const [creating, setCreating] = useState(false)
  const [forgot, setForgot] = useState(openedDeadLink)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()

  // On success the session change moves the app on; nothing to do here.
  const submit = () =>
    run(async () => {
      const details = { email: email.trim(), password }
      const { error } = creating
        ? await supabase.auth.signUp(details)
        : await supabase.auth.signInWithPassword(details)
      check(error)
    })
  const withPasskey = () =>
    run(async () => {
      const { error } = await supabase.auth.signInWithPasskey()
      check(error, 'Passkey sign-in did not finish. Try again, or use your password.')
    })

  if (forgot) return <ForgotPassword email={email} onBack={() => setForgot(false)} />

  return (
    <main className="entry">
      <Ring size={220} />
      <h1>TotK Bingo</h1>
      <p className="muted">
        {joining
          ? `Sign in to see game ${joining}.`
          : 'Race your friends across Hyrule, one square at a time.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          required
          autoFocus
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          required
          minLength={creating ? 8 : undefined}
          autoComplete={creating ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {creating && <p className="muted small">At least 8 characters.</p>}
        <button className="primary wide" disabled={busy}>{creating ? 'Create account' : 'Sign in'}</button>
        {!creating && canUsePasskeys && (
          <button type="button" className="wide" disabled={busy} onClick={() => void withPasskey()}>
            Sign in with a passkey
          </button>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {!creating && (
          <p className="switch">
            <button type="button" className="link" onClick={() => setForgot(true)}>Forgot your password?</button>
          </p>
        )}
        <p className="switch">
          {creating ? 'Already have an account?' : 'New here?'}{' '}
          <button type="button" className="link" onClick={() => setCreating(!creating)}>
            {creating ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </form>
    </main>
  )
}

function ForgotPassword({ email: typed, onBack }: { email: string; onBack: () => void }) {
  const [email, setEmail] = useState(typed)
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <main className="entry">
      <Ring size={220} />
      <h1>Reset password</h1>
      {sent ? (
        <p role="status">
          If {email.trim()} has an account, a link is on its way. It can take a few minutes, so check your
          spam folder too.
        </p>
      ) : (
        <>
          <p className="muted">
            {openedDeadLink
              ? 'That link has expired or was already used. Get a new one here.'
              : 'We will email you a link to choose a new one.'}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void run(async () => {
                const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                  redirectTo: `${location.origin}/`,
                })
                check(error)
                setSent(true)
              })
            }}
          >
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              required
              autoFocus
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button className="primary wide" disabled={busy}>Send link</button>
            {error && <p className="error" role="alert">{error}</p>}
          </form>
        </>
      )}
      <p className="switch"><button className="link" onClick={onBack}>Back to sign in</button></p>
    </main>
  )
}

/** Shown after opening the link in a reset email, which signs the player in. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()
  return (
    <main className="entry">
      <Ring size={220} />
      <h1>Choose a new password</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const { error } = await supabase.auth.updateUser({ password })
            check(error)
            onDone()
          })
        }}
      >
        <label htmlFor="password">New password</label>
        <input
          id="password"
          type="password"
          required
          autoFocus
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p className="muted small">At least 8 characters.</p>
        <button className="primary wide" disabled={busy}>Save and continue</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main>
  )
}

export function PickName({ onPicked }: { onPicked: (p: Player) => void }) {
  const [name, setName] = useState('')
  const { busy, error, run } = useAction()
  return (
    <main className="entry">
      <Ring size={220} />
      <h1>Pick a username</h1>
      <p className="muted">This is what other players see. Your email stays private.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => onPicked(await call<Player>('claim_username', { p_username: name })))
        }}
      >
        <label htmlFor="name">Username</label>
        <input
          id="name"
          required
          autoFocus
          autoComplete="nickname"
          minLength={2}
          maxLength={20}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary wide" disabled={busy}>Continue</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main>
  )
}
