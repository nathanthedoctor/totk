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

export type Challenge = {
  id: number
  deck: Deck
  text: string
  variation_group: string | null
  active: boolean
}

export async function fetchChallenges(): Promise<Challenge[]> {
  const { data, error } = await supabase
    .from('challenges')
    .select('id, deck, text, variation_group, active')
    .order('text')
  if (error) throw new Error(error.message)
  return data
}

/** Calls a password-checked function. Resolves to an error message, or null on success. */
export async function admin(
  fn: 'admin_check' | 'admin_save_challenge' | 'admin_set_active',
  args: Record<string, unknown>,
): Promise<string | null> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) return 'Could not reach the database. Try again.'
  return (data as { error: string | null }).error
}
