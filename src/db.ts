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

/** A change waiting for a second person. */
export type ListChange = {
  id: number
  action: 'add' | 'edit' | 'retire' | 'restore'
  list: ListName
  target_id: number | null
  old_text: string | null
  new_text: string | null
  old_group: string | null
  new_group: string | null
  proposed_by: string
  players: { username: string }
}

export async function fetchChanges(): Promise<ListChange[]> {
  const { data, error } = await supabase
    .from('list_changes')
    .select('id, action, list, target_id, old_text, new_text, old_group, new_group, proposed_by, players (username)')
    .order('id')
    .returns<ListChange[]>()
  if (error) throw new Error(error.message)
  return data
}

/** Calls a password-checked function. Resolves to an error message, or null on success. */
export async function admin(
  fn: 'admin_check' | 'propose_change' | 'decide_change',
  args: Record<string, unknown>,
): Promise<string | null> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) return 'Could not reach the database. Try again.'
  return (data as { error: string | null }).error
}
