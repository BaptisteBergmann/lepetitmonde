// Deliberately NOT a 'use server' module: every function takes a userId and
// trusts it, so exporting them from an action file would make each one a
// publicly callable endpoint. They take the Supabase client as a parameter so
// the cookie-bound server actions and the MCP endpoint (service-role client,
// user id from a verified API token) apply one and the same rule. Only import
// from server code that has already authenticated the user.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Enums } from '@utils/supabase/database.types'
import { actionError } from './actions/errors'
import { logger } from './logger'
import { hasAtLeast } from './roles'
import { PAGE_REGISTRY, type PageId } from './page_registry'
import { ancestorsOrSelf, descendantsOrSelf, type CircleNode } from './circle-tree'

type AccessLevel = Enums<'role'>

// A failed access query is not a denial. It is deliberately not an ActionError: the
// tracker sync route maps ActionError to a permanent "forbidden" (the user discards
// their queued work) but a query failure must be retried. It still fails closed, since
// callers never get a level back, and its message is generic so nothing from the
// database can reach a client.
export class AccessCheckError extends Error {
  constructor() {
    super('Access check unavailable')
  }
}

export type PageOverride = { enabled: boolean; required_role: AccessLevel }

// The access level of `userId` on `babyId`, or null when not a member. Throws
// AccessCheckError when the lookup itself fails.
export async function getMemberAccess(supabase: SupabaseClient, userId: string, babyId: string): Promise<AccessLevel | null> {
  const contextLogger = logger.child({ function: getMemberAccess.name, babyId })
  const { data, error } = await supabase
    .from('baby_access')
    .select('access_level')
    .eq('baby_id', babyId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) { contextLogger.error(error, "Error fetching member access"); throw new AccessCheckError() }
  return (data?.access_level as AccessLevel | undefined) ?? null
}

// Pure page rule: the page is enabled (override or registry default) and the
// member's rank is at least the page's required role. `admin` is always
// enabled and admin-only whatever the DB says.
export function canAccessPage(
  entry: { id: PageId; defaultRole: AccessLevel; defaultEnabled: boolean },
  override: PageOverride | null | undefined,
  level: AccessLevel | null | undefined,
): boolean {
  if (!level) return false
  if (entry.id === 'admin') return level === 'admin'

  const enabled = override?.enabled ?? entry.defaultEnabled
  const role = override?.required_role ?? entry.defaultRole
  return enabled && hasAtLeast(level, role)
}

// Same answer as hasPageAccess, for an explicit user. A non-member, a disabled
// page and a wrong role all fail the same way. Returns the access level.
export async function assertPageAccessForUser(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  pageId: PageId,
): Promise<AccessLevel> {
  const contextLogger = logger.child({ function: assertPageAccessForUser.name, babyId, pageId })

  const entry = PAGE_REGISTRY.find((page) => page.id === pageId)
  const level = await getMemberAccess(supabase, userId, babyId)
  if (!entry || !level) throw await actionError('unauthorized')

  const { data: override, error } = await supabase
    .from('page_settings')
    .select('enabled, required_role')
    .eq('baby_id', babyId)
    .eq('page_id', pageId)
    .maybeSingle()

  if (error) {
    contextLogger.error(error, "Error fetching page setting")
    throw new AccessCheckError()
  }

  if (!canAccessPage(entry, override as PageOverride | null, level)) {
    contextLogger.warn({ accessLevel: level }, "Blocked page access")
    throw await actionError('unauthorized')
  }
  return level
}

// The circle tree (id + parent) of one baby, for the in-memory expansion in circle-tree.ts.
// Only call it once the caller's membership of `babyId` has been checked.
export async function getCircleParentsWith(supabase: SupabaseClient, babyId: string): Promise<CircleNode[]> {
  const { data, error } = await supabase
    .from('circles')
    .select('id, parent_circle')
    .eq('baby_id', babyId)

  if (error) throw error
  return (data ?? []) as CircleNode[]
}

// Effective circles of `userId` in `babyId`: the direct circles plus all their ancestors
// (being in Grandparents means being reached by Close family and Family content). No
// caching, unlike getUserCircleIds.
export async function getViewerCircleIds(supabase: SupabaseClient, userId: string, babyId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('circles_access')
    .select('circle_id')
    .eq('baby_id', babyId)
    .eq('user_id', userId)

  if (error) throw error
  const direct = (data ?? []).map((row) => row.circle_id as string)
  if (direct.length === 0) return []
  return Array.from(ancestorsOrSelf(direct, await getCircleParentsWith(supabase, babyId)))
}

// Admins plus members of any of the target circles or the circles below them, minus
// `excludeUserId`. Same rule as the cookie-bound getVisibleUserIds (no circle = admins only).
export async function getVisibleUserIdsWith(
  supabase: SupabaseClient,
  babyId: string,
  circleIds: string[],
  excludeUserId?: string,
): Promise<string[]> {
  const contextLogger = logger.child({ function: getVisibleUserIdsWith.name, babyId })

  const { data: access, error: accessError } = await supabase
    .from('baby_access')
    .select('user_id, access_level')
    .eq('baby_id', babyId)

  // Best effort like the notifications it feeds, but a silent empty list would
  // hide that nobody got notified.
  if (accessError) contextLogger.error(accessError, "Error fetching baby admins")

  const recipientIds = new Set(
    (access ?? [])
      .filter((row) => row.access_level === 'admin')
      .map((row) => row.user_id as string),
  )

  if (circleIds.length > 0) {
    // No fallback to the tagged circles: a silently narrower audience would make the
    // "newly visible on edit" diff notify the same people twice. Let the error propagate.
    let audienceCircleIds: string[]
    try {
      audienceCircleIds = Array.from(descendantsOrSelf(circleIds, await getCircleParentsWith(supabase, babyId)))
    } catch (error) {
      contextLogger.error(error, "Error fetching circle tree")
      throw error
    }

    const { data: circleMembers, error: circleError } = await supabase
      .from('circles_access')
      .select('user_id')
      .eq('baby_id', babyId)
      .in('circle_id', audienceCircleIds)

    if (circleError) contextLogger.error(circleError, "Error fetching circle members")
    for (const row of circleMembers ?? []) recipientIds.add(row.user_id as string)
  }

  if (excludeUserId) recipientIds.delete(excludeUserId)

  return Array.from(recipientIds)
}

// A contributor must share with at least one of their own effective circles (they can then
// always see what they created, so no read path has to change). Admins are unrestricted.
// `circleIds` was already shape- and baby-checked by the caller.
export async function assertContributorCirclesWith(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  level: AccessLevel,
  circleIds: string[],
) {
  if (level !== 'contributor') return
  if (circleIds.length === 0) throw await actionError('contributorCircleRequired')
  const own = new Set(await getViewerCircleIds(supabase, userId, babyId))
  if (!circleIds.every((id) => own.has(id))) throw await actionError('unauthorized')
}

export async function assertCirclesInBabyWith(supabase: SupabaseClient, circleIds: string[], babyId: string) {
  const unique = Array.from(new Set(circleIds))
  if (unique.length === 0) return

  const contextLogger = logger.child({ function: assertCirclesInBabyWith.name, babyId, circleCount: unique.length })

  const { data, error } = await supabase
    .from('circles')
    .select('id')
    .in('id', unique)
    .eq('baby_id', babyId)

  if (error) {
    contextLogger.error(error, "Error checking circles")
    throw new AccessCheckError()
  }
  if (data.length !== unique.length) throw await actionError('unauthorized')
}
