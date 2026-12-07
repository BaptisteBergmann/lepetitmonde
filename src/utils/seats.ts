// Editor seats (admin + contributor). Viewers are free.
//
// The SaaS plan limits (Free 2, Pro 6, Family unlimited) are evaluated per owner across all
// of their babies, not per baby. `babies.owner_id` doesn't exist yet, so until billing lands
// the count is per baby, but everything goes through countEditorSeats/checkSeatLimit so the
// switch to "distinct editors across the owner's babies" is a change in this file only.
//
// Nothing here ever removes or demotes anyone: only *new* grants are checked. Existing
// over-limit seats (after a downgrade, say) keep their rights.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { actionError } from '@utils/actions/errors'
import { logger } from '@utils/logger'
import { isEditor } from './roles'

export async function countEditorSeats(supabase: SupabaseClient, babyId: string): Promise<number> {
  const { count, error } = await supabase
    .from('baby_access')
    .select('user_id', { count: 'exact', head: true })
    .eq('baby_id', babyId)
    .in('access_level', ['admin', 'contributor'])

  if (error) throw error
  return count ?? 0
}

// Always allows until billing exists (saas-polish.md #6). Later: delegate to plan-limits.ts
// `checkLimit(ownerId, 'editor_seat')`, evaluated against `babies.owner_id`.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function checkSeatLimit(babyId: string, currentSeats: number): Promise<{ allowed: boolean }> {
  return { allowed: true }
}

// True when granting an editor seat is allowed, or when the change doesn't add one
// (contributor <-> admin, demotions, viewer -> viewer).
export async function isEditorSeatAvailable(
  supabase: SupabaseClient,
  babyId: string,
  change: { from: string | null | undefined; to: string },
): Promise<boolean> {
  if (isEditor(change.from) || !isEditor(change.to)) return true

  const seats = await countEditorSeats(supabase, babyId)
  const { allowed } = await checkSeatLimit(babyId, seats)
  if (!allowed) logger.child({ function: isEditorSeatAvailable.name, babyId }).info({ seats }, 'Editor seat limit reached')
  return allowed
}

export async function assertEditorSeatAvailable(
  supabase: SupabaseClient,
  babyId: string,
  change: { from: string | null | undefined; to: string },
): Promise<void> {
  if (!(await isEditorSeatAvailable(supabase, babyId, change))) throw await actionError('seatLimitReached')
}
