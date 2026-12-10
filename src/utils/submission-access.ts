// Deliberately NOT a 'use server' module: every helper takes a user id and trusts it, so
// exporting them from an action file would make each one a publicly callable endpoint. Only
// import from server code that has already authenticated the user (the upload route and
// the photo_submissions actions).
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { actionError } from './actions/errors'
import { getMemberAccess, assertPageAccessForUser, getViewerCircleIds } from './member-access'
import { SUBMISSION_LIMITS } from './album-limits'
import { removeStorageObjects } from './actions/storage'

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

type StorageEntry = { name: string; id: string | null; metadata: { size?: number } | null }

// Lists every object under `prefix` (folders are entries without an id), with its size.
async function listObjects(supabaseAdmin: SupabaseClient, bucket: string, prefix: string, depth: number): Promise<{ path: string; size: number }[]> {
  const found: { path: string; size: number }[] = []
  const folders: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin.storage.from(bucket).list(prefix, { limit: 1000, offset })
    if (error) throw error
    const entries = (data ?? []) as StorageEntry[]
    for (const entry of entries) {
      if (entry.id === null) folders.push(`${prefix}/${entry.name}`)
      else found.push({ path: `${prefix}/${entry.name}`, size: entry.metadata?.size ?? 0 })
    }
    if (entries.length < 1000) break
  }
  if (depth > 0) {
    const nested = await Promise.all(folders.map((folder) => listObjects(supabaseAdmin, bucket, folder, depth - 1)))
    found.push(...nested.flat())
  }
  return found
}

// What a sender has stored under submissions/<userId>/ that the library does not hold yet:
// pending files and orphans (stored, never recorded), thumbnails included. Approved files stay
// in that folder for good, so the ones album_photos references are left out, or the budget
// would fill up as items get approved. Uses the service-role client; `babyId` and `userId`
// must be checked ones.
export async function getSubmissionFolderUsage(supabaseAdmin: SupabaseClient, babyId: string, userId: string) {
  const [objects, approved] = await Promise.all([
    listObjects(supabaseAdmin, babyId, `submissions/${userId}`, 2),
    supabaseAdmin
      .from('album_photos')
      .select('storage_path, thumbnail_path')
      .eq('baby_id', babyId)
      .eq('submitted_by', userId),
  ])
  if (approved.error) throw approved.error
  const inLibrary = new Set((approved.data ?? []).flatMap((row) => [row.storage_path, row.thumbnail_path].filter((p): p is string => !!p)))
  const open = objects.filter((object) => !inLibrary.has(object.path))
  return { files: open.length, bytes: open.reduce((sum, object) => sum + object.size, 0) }
}

// Removes the objects no row of the baby points at any more (pending or approved). A path can
// be shared with a row that survives (a retry after a lost response, an approved item), and
// deleting that file would break it. Service-role client, scoped by the checked `babyId`.
export async function removeUnreferencedObjects(supabaseAdmin: SupabaseClient, babyId: string, paths: string[]) {
  if (paths.length === 0) return
  const inList = `(${paths.map((path) => `"${path.replace(/"/g, '\\"')}"`).join(',')})`
  const [pending, approved] = await Promise.all([
    supabaseAdmin.from('photo_submissions').select('storage_path, thumbnail_path').eq('baby_id', babyId)
      .or(`storage_path.in.${inList},thumbnail_path.in.${inList}`),
    supabaseAdmin.from('album_photos').select('storage_path, thumbnail_path').eq('baby_id', babyId)
      .or(`storage_path.in.${inList},thumbnail_path.in.${inList}`),
  ])
  if (pending.error) throw pending.error
  if (approved.error) throw approved.error
  const referenced = new Set([...(pending.data ?? []), ...(approved.data ?? [])]
    .flatMap((row) => [row.storage_path, row.thumbnail_path].filter((p): p is string => !!p)))
  const orphans = paths.filter((path) => !referenced.has(path))
  if (orphans.length > 0) await removeStorageObjects(babyId, orphans)
}
