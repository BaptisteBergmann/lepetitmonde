'use server'

import { revalidatePath } from 'next/cache'
import { getTranslations } from 'next-intl/server'
import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import { Tables } from '@utils/supabase/database.types'
import { getMemberAccess } from '@utils/member-access'
import { createAdminClient } from '@utils/supabase/admin'
import { verifyUploadReceipt } from '@utils/upload-receipt'
import { assertCanSubmitForUser, countPendingSubmissions, fitsPendingCaps, removeUnreferencedObjects } from '@utils/submission-access'
import { assertAlbumInBaby } from '@utils/albums-internal'
import { SUBMISSION_LIMITS } from '@utils/album-limits'
import { sanitizeTakenAt } from '@utils/taken-at'
import { hasUnsafePathSegment } from '@utils/storage-path'
import { ALLOWED_IMAGE_CONTENT_TYPES, ALLOWED_VIDEO_CONTENT_TYPES } from '@utils/upload-content-types'
import { logger } from '../logger'
import { assertIsAdmin, getBabyAdminIds } from './access'
import { notifyUsers } from './notify'
import { actionError } from './errors'

// Everything below that takes a babyId checks it itself: the sender actions through
// membership (and, for sending, the Albums page and circle rules), the review actions
// through assertIsAdmin. Ids from the client are validated and every query is scoped by
// baby_id; photo_submissions also has RLS (senders see their own rows, admins all of them).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHA256_RE = /^[0-9a-f]{64}$/
const MAX_APPROVE_IDS = 100

export type SubmissionItem = {
  id: string
  batchId: string
  mimeType: string
  takenAt: string | null
  createdAt: string
  url: string
  thumbnailUrl: string | null
}

export type PendingSubmission = SubmissionItem & {
  submittedBy: string
  // First name of the sender; null when unknown, the UI then shows a generic label.
  senderName: string | null
}

// What the client reports back after /api/upload stored a file. Nothing here is trusted on its
// own: `receipt` (and `thumbnailReceipt`) are HMACs from the upload route over the path, the
// sha256 and the stored content type, so a forged hash, type or path fails verification.
export type SubmittedFile = {
  filename: string
  mimeType: string
  contentHash: string
  receipt: string
  thumbnailFilename?: string
  thumbnailReceipt?: string
  takenAt?: string
}

type SubmissionRow = Tables<'photo_submissions'>

function toStorageUrl(babyId: string, path: string) {
  return `/api/storage/${babyId}/${path.split('/').map(encodeURIComponent).join('/')}`
}

function toItem(babyId: string, row: SubmissionRow): SubmissionItem {
  return {
    id: row.id,
    batchId: row.batch_id,
    mimeType: row.mime_type,
    takenAt: row.taken_at,
    createdAt: row.created_at,
    url: toStorageUrl(babyId, row.storage_path),
    thumbnailUrl: row.thumbnail_path ? toStorageUrl(babyId, row.thumbnail_path) : null,
  }
}

async function requireUser() {
  const { data: { user } } = await getAuthUser()
  if (!user) throw await actionError('unauthorized')
  return user
}

async function assertValidIds(ids: unknown, max: number): Promise<string[]> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > max || ids.some((id) => typeof id !== 'string' || !UUID_RE.test(id))) {
    throw await actionError('invalidInput')
  }
  return Array.from(new Set(ids as string[]))
}

function storagePathsOf(rows: Pick<SubmissionRow, 'storage_path' | 'thumbnail_path'>[]) {
  return rows.flatMap((row) => row.thumbnail_path ? [row.storage_path, row.thumbnail_path] : [row.storage_path])
}

// Records the files /api/upload just stored under submissions/<userId>/<batchId>/. They stay
// pending (visible to the sender and the admins) until an admin approves them. The paths are
// built here from the session and each one must carry a valid upload receipt, so the client
// cannot point a row at a file it did not upload (or at one that is already in the library).
// A retry after a lost response is safe: files already recorded are reported, never deleted.
export async function submitPhotos(babyId: string, batchId: string, files: SubmittedFile[]) {
  const user = await requireUser()
  const supabase = await createClient()
  const contextLogger = logger.child({ function: submitPhotos.name, babyId })

  await assertCanSubmitForUser(supabase, user.id, babyId)

  if (typeof batchId !== 'string' || !UUID_RE.test(batchId)) throw await actionError('invalidInput')
  if (!Array.isArray(files) || files.length === 0) throw await actionError('invalidInput')
  if (files.length > SUBMISSION_LIMITS.filesPerBatch) throw await actionError('tooManyFiles')

  const folder = `submissions/${user.id}/${batchId}`
  const seenPaths = new Set<string>()
  for (const file of files) {
    const isVideo = ALLOWED_VIDEO_CONTENT_TYPES.has(file?.mimeType)
    if (!isVideo && !ALLOWED_IMAGE_CONTENT_TYPES.has(file?.mimeType)) throw await actionError('invalidFileType')
    if (typeof file.contentHash !== 'string' || !SHA256_RE.test(file.contentHash)) throw await actionError('invalidInput')
    if (typeof file.filename !== 'string' || (file.thumbnailFilename !== undefined && typeof file.thumbnailFilename !== 'string')) {
      throw await actionError('invalidInput')
    }
    // Filenames come back from /api/upload as a single path segment; anything else would let
    // the row point outside the sender's folder.
    if (hasUnsafePathSegment(file.thumbnailFilename === undefined ? [file.filename] : [file.filename, file.thumbnailFilename])) {
      contextLogger.warn('Rejected unsafe filename')
      throw await actionError('invalidFilename')
    }

    const path = `${folder}/${file.filename}`
    const thumbnailPath = file.thumbnailFilename ? `${folder}/thumbnails/${file.thumbnailFilename}` : null
    const fileOk = verifyUploadReceipt(
      { kind: 'file', babyId, userId: user.id, path, contentHash: file.contentHash, contentType: file.mimeType },
      file.receipt,
    )
    const thumbnailOk = thumbnailPath === null || verifyUploadReceipt(
      { kind: 'thumb', babyId, userId: user.id, path: thumbnailPath, contentHash: '', contentType: 'image/jpeg' },
      file.thumbnailReceipt,
    )
    if (!fileOk || !thumbnailOk) {
      contextLogger.warn('Rejected submission: invalid upload receipt')
      throw await actionError('invalidInput')
    }
    // The same object twice in one batch would make two rows share a file.
    if (seenPaths.has(path) || (thumbnailPath !== null && seenPaths.has(thumbnailPath))) throw await actionError('invalidInput')
    seenPaths.add(path)
    if (thumbnailPath !== null) seenPaths.add(thumbnailPath)
  }

  // A path the library already points at was recorded by an earlier call whose response never
  // arrived (or has been approved since). Report it as recorded; touching it could break that row.
  const admin = createAdminClient()
  const paths = files.map((file) => `${folder}/${file.filename}`)
  const [recordedPending, recordedLibrary] = await Promise.all([
    admin.from('photo_submissions').select('storage_path').eq('baby_id', babyId).in('storage_path', paths),
    admin.from('album_photos').select('storage_path').eq('baby_id', babyId).in('storage_path', paths),
  ])
  if (recordedPending.error) throw recordedPending.error
  if (recordedLibrary.error) throw recordedLibrary.error
  const recordedPaths = new Set([...(recordedPending.data ?? []), ...(recordedLibrary.data ?? [])].map((row) => row.storage_path))
  const alreadyRecorded = files.filter((file) => recordedPaths.has(`${folder}/${file.filename}`)).length
  files = files.filter((file) => !recordedPaths.has(`${folder}/${file.filename}`))
  if (files.length === 0) return { sent: 0, skipped: 0, alreadyRecorded }

  // Only the files still to record count against the caps.
  const videoCount = files.filter((file) => ALLOWED_VIDEO_CONTENT_TYPES.has(file.mimeType)).length
  const pending = await countPendingSubmissions(supabase, babyId, user.id)
  const fits = fitsPendingCaps(pending, files.length, videoCount)
  if (!fits.total) throw await actionError('tooManyPending', { max: SUBMISSION_LIMITS.pendingPerUser })
  if (!fits.videos) throw await actionError('tooManyPendingVideos', { max: SUBMISSION_LIMITS.pendingVideosPerUser })

  // Looked up before inserting, so this batch does not count as its own predecessor.
  const { count: recentCount, error: recentError } = await supabase
    .from('photo_submissions')
    .select('id', { count: 'exact', head: true })
    .eq('baby_id', babyId)
    .eq('submitted_by', user.id)
    .gte('created_at', new Date(Date.now() - SUBMISSION_LIMITS.notifyWindowMinutes * 60_000).toISOString())
  if (recentError) contextLogger.warn(recentError, 'Could not check recent submissions, notifying anyway')
  const sentRecently = (recentCount ?? 0) > 0

  const rows = files.map((file) => ({
    baby_id: babyId,
    submitted_by: user.id,
    batch_id: batchId,
    storage_path: `${folder}/${file.filename}`,
    thumbnail_path: file.thumbnailFilename ? `${folder}/thumbnails/${file.thumbnailFilename}` : null,
    mime_type: file.mimeType,
    // A video carries no capture date we can trust: it is read from images only.
    taken_at: ALLOWED_VIDEO_CONTENT_TYPES.has(file.mimeType) ? null : sanitizeTakenAt(file.takenAt),
    content_hash: file.contentHash,
  }))

  // Through the user client so the insert_own policy applies. A row that hits the unique
  // (baby_id, content_hash) index was sent by someone a moment ago: skipped, not an error.
  const { data: inserted, error } = await supabase
    .from('photo_submissions')
    .upsert(rows, { onConflict: 'baby_id,content_hash', ignoreDuplicates: true })
    .select('content_hash')

  if (error) {
    contextLogger.error(error, 'Error recording submissions')
    throw error
  }

  const insertedHashes = new Set((inserted ?? []).map((row) => row.content_hash))
  const skipped = rows.filter((row) => !insertedHashes.has(row.content_hash))
  if (skipped.length > 0) {
    // Their files were stored but no row points at them: remove them instead of orphaning
    // them, unless a row (this sender's earlier one, an approved photo) still uses the path.
    await removeUnreferencedObjects(admin, babyId, storagePathsOf(skipped)).catch((err: unknown) => {
      contextLogger.error(err, 'Error removing skipped duplicate files')
    })
  }

  contextLogger.info({ count: insertedHashes.size, skipped: skipped.length }, 'Photos submitted')

  revalidatePath(`/baby/${babyId}/albums`)
  revalidatePath(`/baby/${babyId}/admin`, 'layout')

  // One notification per batch, and none when this sender already pinged the admins a moment
  // ago (a second batch right after the first would only be noise).
  if (insertedHashes.size > 0 && !sentRecently) {
    const { data: profile } = await supabase.from('users').select('first_name').eq('id', user.id).maybeSingle()
    const adminIds = await getBabyAdminIds(babyId, user.id)
    const t = await getTranslations('pushNotifications')
    await notifyUsers(babyId, 'new_photo_submission', {
      title: t('newPhotoSubmission.title'),
      body: t('newPhotoSubmission.body', {
        name: profile?.first_name?.trim() || t('newMember.unnamedFallback'),
        count: insertedHashes.size,
      }),
      url: `/baby/${babyId}/admin/photos`,
    }, adminIds)
  }

  return { sent: insertedHashes.size, skipped: skipped.length, alreadyRecorded }
}

// The caller's own pending items, newest first.
export async function getMySubmissions(babyId: string): Promise<SubmissionItem[]> {
  const { data: { user } } = await getAuthUser()
  if (!user) return []
  const supabase = await createClient()
  const contextLogger = logger.child({ function: getMySubmissions.name, babyId })

  if (!(await getMemberAccess(supabase, user.id, babyId))) return []

  const { data, error } = await supabase
    .from('photo_submissions')
    .select('*')
    .eq('baby_id', babyId)
    .eq('submitted_by', user.id)
    .order('created_at', { ascending: false })

  if (error) { contextLogger.error(error, 'Error fetching own submissions'); return [] }

  return data.map((row) => toItem(babyId, row))
}

// The sender takes back one of their own pending items: the row and its files go.
export async function deleteMySubmission(babyId: string, id: string) {
  const user = await requireUser()
  const supabase = await createClient()
  const contextLogger = logger.child({ function: deleteMySubmission.name, babyId })

  if (typeof id !== 'string' || !UUID_RE.test(id)) throw await actionError('invalidInput')

  // A missing row and somebody else's row fail the same way, so ids can't be probed.
  const { data, error } = await supabase
    .from('photo_submissions')
    .delete()
    .eq('id', id)
    .eq('baby_id', babyId)
    .eq('submitted_by', user.id)
    .select('storage_path, thumbnail_path')

  if (error) { contextLogger.error(error, 'Error deleting own submission'); throw error }
  if (!data || data.length === 0) throw await actionError('unauthorized')

  // The row is already gone: a failed cleanup must not turn the delete into an error.
  try {
    await removeUnreferencedObjects(createAdminClient(), babyId, storagePathsOf(data))
  } catch (err) {
    contextLogger.error(err, 'Error removing files of a deleted submission')
  }

  contextLogger.info('Own submission deleted')

  revalidatePath(`/baby/${babyId}/albums`)
  revalidatePath(`/baby/${babyId}/admin`, 'layout')
}

// The review queue: every pending item of the baby, newest first, with the sender's first name.
export async function getPendingSubmissions(babyId: string): Promise<PendingSubmission[]> {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: getPendingSubmissions.name, babyId })

  await assertIsAdmin(supabase, babyId)

  const { data, error } = await supabase
    .from('photo_submissions')
    .select('*')
    .eq('baby_id', babyId)
    .order('created_at', { ascending: false })

  if (error) { contextLogger.error(error, 'Error fetching pending submissions'); throw error }

  const senderIds = Array.from(new Set(data.map((row) => row.submitted_by)))
  const names = new Map<string, string | null>()
  if (senderIds.length > 0) {
    const { data: users, error: usersError } = await supabase
      .from('users')
      .select('id, first_name')
      .in('id', senderIds)
    if (usersError) contextLogger.warn(usersError, 'Could not read sender names')
    for (const row of users ?? []) names.set(row.id, row.first_name?.trim() || null)
  }

  return data.map((row) => ({
    ...toItem(babyId, row),
    submittedBy: row.submitted_by,
    senderName: names.get(row.submitted_by) ?? null,
  }))
}

// Moves the items into the library (one transaction, in the database), into `albumId` or, when
// null, into the admin-only "unsorted" pile. Returns how many were still pending: fewer than
// asked means another admin got there first.
export async function approveSubmissions(babyId: string, ids: string[], albumId: string | null) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: approveSubmissions.name, babyId })

  await assertIsAdmin(supabase, babyId)
  const validIds = await assertValidIds(ids, MAX_APPROVE_IDS)
  if (albumId !== null) {
    if (typeof albumId !== 'string' || !UUID_RE.test(albumId)) throw await actionError('invalidInput')
    await assertAlbumInBaby(albumId, babyId)
  }

  // Who sent what, read before the move: the rows are gone from photo_submissions afterwards.
  const { data: before, error: beforeError } = await supabase
    .from('photo_submissions')
    .select('id, submitted_by')
    .eq('baby_id', babyId)
    .in('id', validIds)
  if (beforeError) { contextLogger.error(beforeError, 'Error reading submissions to approve'); throw beforeError }

  const { data, error } = await supabase.rpc('approve_photo_submissions', {
    p_baby_id: babyId,
    p_ids: validIds,
    ...(albumId ? { p_album_id: albumId } : {}),
  })

  if (error) { contextLogger.error(error, 'Error approving submissions'); throw error }

  const approved = data ?? 0
  contextLogger.info({ requested: validIds.length, approved }, 'Submissions approved')

  revalidatePath(`/baby/${babyId}/albums`)
  revalidatePath(`/baby/${babyId}/admin`, 'layout')

  if (approved > 0) await notifySendersOfApproval(babyId, before ?? [], validIds, contextLogger)

  return { approved, requested: validIds.length }
}

// Rejected items are deleted, files included: nobody sees them again, so keeping them would
// only hold personal data for no purpose. The sender is not told.
export async function rejectSubmissions(babyId: string, ids: string[]) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: rejectSubmissions.name, babyId })

  await assertIsAdmin(supabase, babyId)
  const validIds = await assertValidIds(ids, MAX_APPROVE_IDS)

  const { data, error } = await supabase
    .from('photo_submissions')
    .delete()
    .in('id', validIds)
    .eq('baby_id', babyId)
    .select('storage_path, thumbnail_path')

  if (error) { contextLogger.error(error, 'Error rejecting submissions'); throw error }

  if (data.length > 0) await removeUnreferencedObjects(createAdminClient(), babyId, storagePathsOf(data))

  contextLogger.info({ requested: validIds.length, rejected: data.length }, 'Submissions rejected')

  revalidatePath(`/baby/${babyId}/albums`)
  revalidatePath(`/baby/${babyId}/admin`, 'layout')

  return { rejected: data.length, requested: validIds.length }
}

// One light push per sender per approve action ("3 of your photos were added"), deep-linking to
// Albums. A row still in photo_submissions was not moved by this call (another admin's race, or
// already handled), so it is not counted. Never throws: the approval already happened.
async function notifySendersOfApproval(
  babyId: string,
  before: { id: string; submitted_by: string }[],
  requestedIds: string[],
  contextLogger: typeof logger,
) {
  try {
    const supabase = await createClient()
    const { data: stillPending, error } = await supabase
      .from('photo_submissions')
      .select('id')
      .eq('baby_id', babyId)
      .in('id', requestedIds)
    if (error) { contextLogger.warn(error, 'Could not tell which submissions moved, no push sent'); return }

    const pendingIds = new Set((stillPending ?? []).map((row) => row.id))
    const perSender = new Map<string, number>()
    for (const row of before) {
      if (pendingIds.has(row.id)) continue
      perSender.set(row.submitted_by, (perSender.get(row.submitted_by) ?? 0) + 1)
    }

    const { data: { user } } = await getAuthUser()
    const t = await getTranslations('pushNotifications')
    await Promise.all(Array.from(perSender).filter(([senderId]) => senderId !== user?.id).map(([senderId, count]) =>
      notifyUsers(babyId, 'photo_submission_approved', {
        title: t('photosApproved.title'),
        body: t('photosApproved.body', { count }),
        url: `/baby/${babyId}/albums`,
      }, [senderId])
    ))
  } catch (err) {
    contextLogger.error(err, 'Error notifying senders of approval')
  }
}
