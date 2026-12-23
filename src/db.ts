import { createClient } from '@supabase/supabase-js'

// Read before the client below consumes the address: these come from the link in a
// "reset your password" email.
export const openedResetLink = /[#&]type=recovery/.test(location.hash)
export const openedDeadLink = /[#&]error_code=/.test(location.hash)
if (openedDeadLink) history.replaceState(null, '', location.pathname)

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_KEY,
  // Sessions are kept in the browser and renewed on their own until you sign out.
  { auth: { experimental: { passkey: true } } },
)

export type Deck = 'standard' | 'combat'

/** What the Challenges page lists: both decks, and the penalties. */
export type ListName = Deck | 'penalties'

export type Challenge = {
  id: number
  deck: ListName
  text: string
  variation_group: string | null
  active: boolean
}

export async function fetchChallenges(): Promise<Challenge[]> {
  const [challenges, penalties] = await Promise.all([
    supabase.from('challenges').select('id, deck, text, variation_group, active').order('text'),
    supabase.from('penalties').select('id, text, active').order('text'),
  ])
  const error = challenges.error ?? penalties.error
  if (error) throw new Error(error.message)
  return [
    ...challenges.data!,
    ...penalties.data!.map((p) => ({ ...p, deck: 'penalties' as const, variation_group: null })),
  ]
}

/** Calls a password-checked function. Resolves to an error message, or null on success. */
export async function admin(
  fn: 'admin_check' | 'admin_save_challenge' | 'admin_set_active' | 'admin_save_penalty' | 'admin_set_penalty_active',
  args: Record<string, unknown>,
): Promise<string | null> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) return 'Could not reach the database. Try again.'
  return (data as { error: string | null }).error
}
