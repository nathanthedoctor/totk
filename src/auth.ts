import { useCallback, useEffect, useState } from 'react'
import { openedResetLink, supabase } from './db'
import { call, type Player } from './games'

export const canUsePasskeys = typeof window !== 'undefined' && 'PublicKeyCredential' in window

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'That email and password do not match.',
  user_already_exists: 'There is already an account with that email. Sign in instead.',
  email_exists: 'There is already an account with that email. Sign in instead.',
  email_address_not_authorized: 'Reset emails can only go to a few addresses for now. Ask whoever runs the game.',
  over_email_send_rate_limit: 'Too many emails sent. Try again in an hour.',
  weak_password: 'Use at least 8 characters for the password.',
  same_password: 'That is already your password.',
  email_address_invalid: 'That email address does not look right.',
  validation_failed: 'That email address does not look right.',
  over_request_rate_limit: 'Too many tries. Wait a minute and try again.',
}

/** Throws a message fit to show the player, if there is an error. */
export function check(error: { code?: string } | null, fallback = 'Something went wrong. Try again.') {
  if (error) throw new Error(MESSAGES[error.code ?? ''] ?? fallback)
}

export type Auth =
  | { state: 'loading' }
  | { state: 'failed'; retry: () => void }
  | { state: 'signed-out' }
  | { state: 'resetting'; done: () => void }
  | { state: 'needs-name'; setPlayer: (p: Player) => void }
  | { state: 'ready'; player: Player; setPlayer: (p: Player) => void }

export function useAuth(): Auth {
  // undefined until the saved session has been read.
  const [userId, setUserId] = useState<string | null>()
  const [player, setPlayer] = useState<Player | null>()
  const [failed, setFailed] = useState(false)
  const [resetting, setResetting] = useState(openedResetLink)

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const load = useCallback(() => {
    setFailed(false)
    return call<Player | null>('my_player')
  }, [])

  useEffect(() => {
    setPlayer(undefined)
    if (!userId) return
    let live = true
    load().then((p) => live && setPlayer(p), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [userId, load])

  if (userId === null) return { state: 'signed-out' }
  if (userId && resetting) return { state: 'resetting', done: () => setResetting(false) }
  if (failed) {
    return { state: 'failed', retry: () => void load().then(setPlayer, () => setFailed(true)) }
  }
  if (userId === undefined || player === undefined) return { state: 'loading' }
  if (player === null) return { state: 'needs-name', setPlayer }
  return { state: 'ready', player, setPlayer }
}
