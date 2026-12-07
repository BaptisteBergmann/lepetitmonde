// Pure, client-safe role ranking. Postgres enum order is not relied on: the contributor
// value was appended after `viewer`, so the order lives here.
import type { Enums } from '@utils/supabase/database.types'

export type AccessLevel = Enums<'role'>

export const ROLE_RANK: Record<AccessLevel, number> = {
  viewer: 0,
  contributor: 1,
  admin: 2,
}

// Rank order, for pickers.
export const ROLES_BY_RANK: AccessLevel[] = ['viewer', 'contributor', 'admin']

export function isRole(value: unknown): value is AccessLevel {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROLE_RANK, value)
}

// Unknown, null or undefined levels have no access, whatever the requirement.
export function hasAtLeast(level: string | null | undefined, required: AccessLevel): boolean {
  if (!isRole(level)) return false
  return ROLE_RANK[level] >= ROLE_RANK[required]
}

// "Editor" = admin or contributor: can create content (own-only rules apply to contributors).
export function isEditor(level: string | null | undefined): boolean {
  return hasAtLeast(level, 'contributor')
}
