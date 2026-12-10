// Deliberately NOT a 'use server' module: every helper takes a user id and trusts it, so
// exporting them from an action file would make each one a publicly callable endpoint. Only
// import from server code that has already authenticated the user (the upload route and
// the photo_submissions actions).
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { actionError } from './actions/errors'
import { getMemberAccess, assertPageAccessForUser, getViewerCircleIds } from './member-access'
import { SUBMISSION_LIMITS } from './album-limits'

// Sending needs what viewing the Albums page needs: the page is open to the member's role
// and, unless they are an admin, they are in at least one circle (the same "no circle yet"
// rule the page applies). Any role may send, contributors and viewers included.
export async function assertCanSubmitForUser(supabase: SupabaseClient, userId: string, babyId: string) {
  const level = await getMemberAccess(supabase, userId, babyId)
  if (!level) throw await actionError('unauthorized')
  await assertPageAccessForUser(supabase, userId, babyId, 'albums')
  if (level !== 'admin' && (await getViewerCircleIds(supabase, userId, babyId)).length === 0) {
    throw await actionError('unauthorized')
  }
  return level
}

// Pending items (all, and videos among them) one sender has waiting in one baby.
export async function countPendingSubmissions(supabase: SupabaseClient, babyId: string, userId: string) {
  const base = () => supabase
    .from('photo_submissions')
    .select('id', { count: 'exact', head: true })
    .eq('baby_id', babyId)
    .eq('submitted_by', userId)

  const [total, videos] = await Promise.all([base(), base().like('mime_type', 'video/%')])
  if (total.error) throw total.error
  if (videos.error) throw videos.error
  return { total: total.count ?? 0, videos: videos.count ?? 0 }
}

// Whether adding `adding` more items (`addingVideos` of them videos) stays inside the caps.
export function fitsPendingCaps(pending: { total: number; videos: number }, adding: number, addingVideos: number) {
  return {
    total: pending.total + adding <= SUBMISSION_LIMITS.pendingPerUser,
    videos: pending.videos + addingVideos <= SUBMISSION_LIMITS.pendingVideosPerUser,
  }
}

// Whether an identical item (same sha256) was already sent to this baby, pending or
// approved. Needs a client that sees every row of the baby: pass the service-role client
// (the sender cannot see other people's pending rows). `babyId` must be a checked one.
export async function isDuplicateSubmission(supabaseAdmin: SupabaseClient, babyId: string, contentHash: string) {
  const [pending, approved] = await Promise.all([
    supabaseAdmin.from('photo_submissions').select('id', { head: true, count: 'exact' }).eq('baby_id', babyId).eq('content_hash', contentHash),
    supabaseAdmin.from('album_photos').select('id', { head: true, count: 'exact' }).eq('baby_id', babyId).eq('content_hash', contentHash),
  ])
  if (pending.error) throw pending.error
  if (approved.error) throw approved.error
  return (pending.count ?? 0) > 0 || (approved.count ?? 0) > 0
}
