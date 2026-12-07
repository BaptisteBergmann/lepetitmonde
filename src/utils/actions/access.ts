// Deliberately NOT a 'use server' module: these helpers take user/baby ids
// with no auth check of their own (and getEmailsForUserIds uses the service
// role), so exporting them from an action file would make each one a
// publicly callable endpoint. Only import from server code that has already
// verified the caller.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@utils/supabase/server'
import { createAdminClient } from '@utils/supabase/admin'
import { actionError } from './errors'
import { getVisibleUserIdsWith } from '../member-access'

// Accepts any Supabase client: the cookie client for server actions, the
// service-role client for the MCP endpoint (where the user id comes from a
// verified API token rather than a session).
export async function assertIsAdminForUser(supabase: SupabaseClient, userId: string, babyId: string) {
  const { data: access, error } = await supabase
    .from('baby_access')
    .select('access_level')
    .eq('baby_id', babyId)
    .eq('user_id', userId)
    .single()

  if (error || !access || access.access_level !== 'admin') {
    throw await actionError('unauthorized')
  }
}

// Admin or contributor. Returns the level so callers can apply the contributor's own-only
// rules (a contributor edits and deletes only the rows they created).
export async function assertCanEditForUser(supabase: SupabaseClient, userId: string, babyId: string): Promise<'admin' | 'contributor'> {
  const { data: access, error } = await supabase
    .from('baby_access')
    .select('access_level')
    .eq('baby_id', babyId)
    .eq('user_id', userId)
    .single()

  if (error || !access || (access.access_level !== 'admin' && access.access_level !== 'contributor')) {
    throw await actionError('unauthorized')
  }
  return access.access_level
}

export async function assertCanEdit(supabase: SupabaseClient, babyId: string) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw await actionError('unauthorized')

  const level = await assertCanEditForUser(supabase, user.id, babyId)
  return { userId: user.id, level }
}

export async function assertIsAdmin(supabase: SupabaseClient, babyId: string) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw await actionError('unauthorized')

  await assertIsAdminForUser(supabase, user.id, babyId)
}

// Mirrors the "no circle assigned = hidden, admin-only" visibility rule
// already applied client-side when reading posts/events (see withVisibility
// in posts.ts and getEvents in events.ts), but inverted: given a set of
// target circles, who is allowed to see it? Used to compute who should be
// notified about baby-scoped content without over-notifying people who
// couldn't see it in the first place.
export async function getVisibleUserIds(babyId: string, circleIds: string[], excludeUserId?: string): Promise<string[]> {
  return getVisibleUserIdsWith(await createClient(), babyId, circleIds, excludeUserId)
}

// Every member of a baby (viewer, contributor, admin), for content that isn't
// circle-scoped at all — e.g. guess_questions, which any member can see
// once approved.
export async function getAllBabyMemberIds(babyId: string, excludeUserId?: string): Promise<string[]> {
  const supabase = await createClient()

  const { data: access } = await supabase
    .from('baby_access')
    .select('user_id')
    .eq('baby_id', babyId)

  return (access ?? [])
    .map((row) => row.user_id)
    .filter((userId) => userId !== excludeUserId)
}

// Email addresses for a set of user ids — `public.users` has no `email`
// column (only `auth.users` does), so this goes through the Auth admin API
// instead of a table select. Used for broadcast emails from the admin page
// rather than in-app notifications.
export async function getEmailsForUserIds(userIds: string[]): Promise<string[]> {
  const adminClient = createAdminClient()

  const emails = await Promise.all(
    userIds.map(async (userId) => {
      const { data } = await adminClient.auth.admin.getUserById(userId)
      return data.user?.email ?? null
    })
  )

  return emails.filter((email): email is string => !!email)
}

// Every admin of a baby — e.g. to notify about a new member joining.
export async function getBabyAdminIds(babyId: string, excludeUserId?: string): Promise<string[]> {
  const supabase = await createClient()

  const { data: access } = await supabase
    .from('baby_access')
    .select('user_id')
    .eq('baby_id', babyId)
    .eq('access_level', 'admin')

  return (access ?? [])
    .map((row) => row.user_id)
    .filter((userId) => userId !== excludeUserId)
}
