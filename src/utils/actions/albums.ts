'use server'

import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import { Tables } from '@utils/supabase/database.types'
import { revalidatePath } from 'next/cache'
import { assertIsAdmin } from './access'
import { getUserCircleIds } from './circles'
import { getUserAccess } from './users'
import { ensureBabyBucket, removeStorageObjects } from './storage'
import { nextUnsortedPosition, assertAlbumInBaby } from '@utils/albums-internal'
import { assertCirclesInBaby } from '@utils/feed-access'
import { normalizeText } from '@utils/feed-validation'
import { ALBUM_LIMITS } from '@utils/album-limits'
import { ALLOWED_IMAGE_CONTENT_TYPES, ALLOWED_VIDEO_CONTENT_TYPES } from '@utils/upload-content-types'
import { logger } from '../logger'
import { actionError } from './errors'
import { sanitizeTakenAt } from '@utils/taken-at'
import { hasUnsafePathSegment } from '@utils/storage-path'

// submittedByName: first name of the member who sent the photo for review (credit line), null for
// admin uploads, unknown names and photos whose sender deleted their account.
export type AlbumPhotoWithUrl = Tables<'album_photos'> & { url: string | null; thumbnailUrl: string | null; submittedByName: string | null }
export type AlbumWithDetails = Tables<'albums'> & {
  circleIds: string[]
  // sourceCircleIds: the photo's own post/story circles (admins only, else empty), used by the
  // photo info dialog to preview where the photo lands if moved back to "Unsorted".
  photos: (AlbumPhotoWithUrl & { sourceCircleIds: string[] })[]
  coverUrl: string | null
}
// Lighter shape for the Albums grid (getAlbums below) — a cover photo + count,
// not every photo row in every album, unlike AlbumWithDetails which backs the
// single-album detail page (getAlbum) where the full photo list is actually
// rendered.
export type AlbumSummary = Tables<'albums'> & {
  circleIds: string[]
  coverUrl: string | null
  photoCount: number
}
export type AlbumOption = Pick<AlbumSummary, 'id' | 'name' | 'circleIds'>
// Where a photo's effective circles come from. 'none' = no circles, so admin-only.
export type PhotoCircleSource = 'album' | 'post' | 'story' | 'none'
// circleIds / circleSource / sourceCircleIds are admin-only data: empty for everyone else so
// viewers never learn which circles exist. sourceCircleIds is the photo's own post/story
// snapshot, which applies again if the photo goes back to "Unsorted".
export type AlbumPhotoWithAlbum = AlbumPhotoWithUrl & {
  albumId: string | null
  albumName: string | null
  circleIds: string[]
  circleSource: PhotoCircleSource
  sourceCircleIds: string[]
}

function toStorageUrl(babyId: string, path: string) {
  return `/api/storage/${babyId}/${path.split('/').map(encodeURIComponent).join('/')}`
}

// Embedded sender of a photo (see SUBMITTER_SELECT).
type PhotoSubmitter = { submitter?: { first_name: string | null } | null }
const SUBMITTER_SELECT = 'submitter:users!album_photos_submitted_by_fkey (first_name)'

function toAlbumPhotoWithUrl(babyId: string, row: Tables<'album_photos'> & PhotoSubmitter): AlbumPhotoWithUrl {
  const { submitter, ...photo } = row
  return {
    ...photo,
    submittedByName: submitter?.first_name?.trim() || null,
    url: toStorageUrl(babyId, photo.storage_path),
    thumbnailUrl: photo.thumbnail_path ? toStorageUrl(babyId, photo.thumbnail_path) : null,
  }
}

// Takes a client-generated id (like createPost/createAnecdote) so the
// upload dropzone can start uploading to `albums/${id}/...` before the row
// exists — attachAlbumPhotos below assumes that exact path shape.
export async function createAlbum(id: string, babyId: string, rawName: string, circleIds: string[]) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: createAlbum.name, babyId })

  await assertIsAdmin(supabase, babyId)
  await assertCirclesInBaby(circleIds, babyId)
  const name = await normalizeText(rawName, ALBUM_LIMITS.name, { requiredKey: 'textRequired' })
  await ensureBabyBucket(babyId)

  // Retry-safe: if an earlier attempt inserted the album but failed on the
  // circles step, the client calls again with the same id. An existing row is
  // only reused when it belongs to this baby; otherwise it's someone else's id.
  const { data: existing, error: existingError } = await supabase
    .from('albums')
    .select('id, baby_id')
    .eq('id', id)
    .maybeSingle()

  if (existingError) { contextLogger.error(existingError, "Error checking existing album"); throw existingError }
  if (existing && existing.baby_id !== babyId) throw await actionError('unauthorized')

  if (!existing) {
    const { error } = await supabase
      .from('albums')
      .insert([{ id, baby_id: babyId, name }])

    if (error) { contextLogger.error(error, "Error creating album"); throw error }
  }

  const data = { id }

  const { data: currentRows, error: currentError } = await supabase
    .from('albums_circles')
    .select('circle_id')
    .eq('album_id', id)

  if (currentError) { contextLogger.error(currentError, "Error reading album circles"); throw currentError }

  const current = new Set(currentRows.map((row) => row.circle_id))
  const toAdd = Array.from(new Set(circleIds)).filter((circleId) => !current.has(circleId))

  if (toAdd.length > 0) {
    const { error: circlesError } = await supabase
      .from('albums_circles')
      .insert(toAdd.map((circleId) => ({ album_id: data.id, circle_id: circleId })))

    if (circlesError) { contextLogger.error(circlesError, "Error linking album circles"); throw circlesError }
  }

  contextLogger.info({ albumId: data.id }, "Album created")

  revalidatePath(`/baby/${babyId}/albums`)

  return data.id
}

// takenAt: capture date (yyyy-MM-dd) /api/upload read from EXIF before stripping it.
type NewPhotoFile = { filename: string; mimeType: string; thumbnailFilename?: string; takenAt?: string }

async function assertValidNewFiles(files: NewPhotoFile[]) {
  if (files.length > ALBUM_LIMITS.filesPerUpload) throw await actionError('tooManyFiles')
  if (files.some(({ mimeType }) => !ALLOWED_IMAGE_CONTENT_TYPES.has(mimeType) && !ALLOWED_VIDEO_CONTENT_TYPES.has(mimeType))) throw await actionError('invalidFileType')
}

// Shared by attachAlbumPhotos and attachUnsortedPhotos: inserts rows appended
// after whatever's already in that scope (album, or the baby's unsorted
// pile), so re-opening "add photos" never reshuffles/overwrites positions.
async function insertPhotoRows(babyId: string, albumId: string | null, folder: string, files: NewPhotoFile[]) {
  const supabase = await createClient()

  let countQuery = supabase.from('album_photos').select('id', { count: 'exact', head: true })
  countQuery = albumId ? countQuery.eq('album_id', albumId) : countQuery.eq('baby_id', babyId).is('album_id', null)
  const { count, error: countError } = await countQuery

  if (countError) throw countError

  const baseIndex = count ?? 0

  const { error } = await supabase
    .from('album_photos')
    .insert(files.map(({ filename, mimeType, thumbnailFilename, takenAt }, index) => ({
      album_id: albumId,
      baby_id: babyId,
      storage_path: `${folder}/${filename}`,
      thumbnail_path: thumbnailFilename ? `${folder}/thumbnails/${thumbnailFilename}` : null,
      position: baseIndex + index,
      mime_type: mimeType,
      taken_at: sanitizeTakenAt(takenAt),
    })))

  if (error) throw error
}

export async function attachAlbumPhotos(albumId: string, babyId: string, files: NewPhotoFile[]) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: attachAlbumPhotos.name, albumId, babyId })

  await assertIsAdmin(supabase, babyId)
  await assertAlbumInBaby(albumId, babyId)

  await assertValidNewFiles(files)

  // Filenames come back from /api/upload as a single path segment; anything
  // else would let the row point outside this album's folder.
  if (files.some(({ filename, thumbnailFilename }) => hasUnsafePathSegment(thumbnailFilename === undefined ? [filename] : [filename, thumbnailFilename]))) {
    contextLogger.warn("Rejected unsafe filename")
    throw await actionError('invalidFilename')
  }

  try {
    await insertPhotoRows(babyId, albumId, `albums/${albumId}`, files)
  } catch (error) {
    contextLogger.error(error, "Error attaching album photos")
    throw error
  }

  contextLogger.info({ count: files.length }, "Album photos attached")

  revalidatePath(`/baby/${babyId}/albums`)
  revalidatePath(`/baby/${babyId}/albums/${albumId}`)
}

// Photos with no album yet ("unsorted") — visible only to admins (post/story
// copies also to their source's circles, see album_photos_circles), until
// assignPhotoToAlbum below gives them an album (whose circles then apply).
export async function attachUnsortedPhotos(babyId: string, files: NewPhotoFile[]) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: attachUnsortedPhotos.name, babyId })

  await assertIsAdmin(supabase, babyId)

  await assertValidNewFiles(files)

  // Filenames come back from /api/upload as a single path segment; anything
  // else would let the row point outside this baby's photos folder.
  if (files.some(({ filename, thumbnailFilename }) => hasUnsafePathSegment(thumbnailFilename === undefined ? [filename] : [filename, thumbnailFilename]))) {
    contextLogger.warn("Rejected unsafe filename")
    throw await actionError('invalidFilename')
  }

  await ensureBabyBucket(babyId)

  try {
    await insertPhotoRows(babyId, null, `photos/${babyId}`, files)
  } catch (error) {
    contextLogger.error(error, "Error attaching unsorted photos")
    throw error
  }

  contextLogger.info({ count: files.length }, "Unsorted photos attached")

  revalidatePath(`/baby/${babyId}/albums`)
}

// Storage paths keep their `photos/${babyId}/...` prefix even after this —
// only the DB row's album_id changes, no need to move the underlying object.
export async function assignPhotoToAlbum(photoId: string, albumId: string, babyId: string) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: assignPhotoToAlbum.name, photoId, albumId, babyId })

  await assertIsAdmin(supabase, babyId)
  await assertAlbumInBaby(albumId, babyId)

  const { count, error: countError } = await supabase
    .from('album_photos')
    .select('id', { count: 'exact', head: true })
    .eq('album_id', albumId)

  if (countError) { contextLogger.error(countError, "Error counting target album photos"); throw countError }

  const { data: updated, error } = await supabase
    .from('album_photos')
    .update({ album_id: albumId, position: count ?? 0 })
    .eq('id', photoId)
    .eq('baby_id', babyId)
    .select('id')

  if (error) { contextLogger.error(error, "Error assigning photo to album"); throw error }
  if (!updated || updated.length === 0) throw await actionError('unauthorized')

  contextLogger.info("Photo assigned to album")

  revalidatePath(`/baby/${babyId}/albums`)
  revalidatePath(`/baby/${babyId}/albums/${albumId}`)
}

// Mirrors assignPhotoToAlbum but sends the photo back to the "unsorted"
// pool — used by the photo info modal's "remove from album" action.
export async function unassignPhotoFromAlbum(photoId: string, babyId: string) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: unassignPhotoFromAlbum.name, photoId, babyId })

  await assertIsAdmin(supabase, babyId)

  const { data: photo, error: fetchError } = await supabase
    .from('album_photos')
    .select('album_id')
    .eq('id', photoId)
    .eq('baby_id', babyId)
    .single()

  if (fetchError) { contextLogger.error(fetchError, "Error fetching photo before unassign"); throw fetchError }

  const position = await nextUnsortedPosition(supabase, babyId)

  const { error } = await supabase
    .from('album_photos')
    .update({ album_id: null, position })
    .eq('id', photoId)
    .eq('baby_id', babyId)

  if (error) { contextLogger.error(error, "Error unassigning photo from album"); throw error }

  contextLogger.info("Photo unassigned from album")

  revalidatePath(`/baby/${babyId}/albums`)
  if (photo.album_id) revalidatePath(`/baby/${babyId}/albums/${photo.album_id}`)
}

export async function updateAlbum(albumId: string, babyId: string, rawName: string, circleIds: string[]) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: updateAlbum.name, albumId, babyId })

  await assertIsAdmin(supabase, babyId)
  await assertAlbumInBaby(albumId, babyId)
  await assertCirclesInBaby(circleIds, babyId)
  const name = await normalizeText(rawName, ALBUM_LIMITS.name, { requiredKey: 'textRequired' })

  const { error } = await supabase
    .from('albums')
    .update({ name })
    .eq('id', albumId)
    .eq('baby_id', babyId)

  if (error) { contextLogger.error(error, "Error updating album"); throw error }

  // Insert-before-delete (no transaction available): if the second step fails
  // the album stays visible to a circle that was meant to lose access until the
  // next save, rather than silently becoming admin-only.
  const { data: currentRows, error: currentError } = await supabase
    .from('albums_circles')
    .select('circle_id')
    .eq('album_id', albumId)

  if (currentError) { contextLogger.error(currentError, "Error reading album circles"); throw currentError }

  const current = new Set(currentRows.map((row) => row.circle_id))
  const next = new Set(circleIds)
  const toAdd = [...next].filter((id) => !current.has(id))
  const toRemove = [...current].filter((id) => !next.has(id))

  if (toAdd.length > 0) {
    const { error: circlesError } = await supabase
      .from('albums_circles')
      .insert(toAdd.map((circleId) => ({ album_id: albumId, circle_id: circleId })))

    if (circlesError) { contextLogger.error(circlesError, "Error linking album circles"); throw circlesError }
  }

  if (toRemove.length > 0) {
    const { error: deleteCirclesError } = await supabase
      .from('albums_circles')
      .delete()
      .eq('album_id', albumId)
      .in('circle_id', toRemove)

    if (deleteCirclesError) { contextLogger.error(deleteCirclesError, "Error unlinking album circles"); throw deleteCirclesError }
  }

  contextLogger.info("Album updated")

  revalidatePath(`/baby/${babyId}/albums`)
  revalidatePath(`/baby/${babyId}/albums/${albumId}`)
}

// Scoped by babyId rather than albumId, since a photo may not have an album
// (unsorted) — deleting from the All Photos view and from an album detail
// page are the same operation.
export async function deletePhoto(photoId: string, babyId: string) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: deletePhoto.name, photoId, babyId })

  await assertIsAdmin(supabase, babyId)

  const { data: photo, error: fetchError } = await supabase
    .from('album_photos')
    .select('album_id, storage_path, thumbnail_path, source_post_id')
    .eq('id', photoId)
    .eq('baby_id', babyId)
    .single()

  if (fetchError) { contextLogger.error(fetchError, "Error fetching photo before delete"); throw fetchError }

  const { error } = await supabase
    .from('album_photos')
    .delete()
    .eq('id', photoId)
    .eq('baby_id', babyId)

  if (error) { contextLogger.error(error, "Error deleting photo"); throw error }

  // Row first, storage second: a leftover object is harmless, a row pointing
  // at a missing file is not.
  // A photo linked from a post (source_post_id) shares its storage object
  // with that post's own post_photos row — removing it here would break the
  // still-live post. Only unlink it from the Photos page; the post's delete
  // flow (deletePost) is what actually removes that storage, and cascades
  // this row away at the same time. Story-derived photos own an independent
  // copy (copyStoryPhotoToLibrary) and directly-uploaded ones always did —
  // both are safe to remove normally.
  if (!photo.source_post_id) {
    const paths = photo.thumbnail_path ? [photo.storage_path, photo.thumbnail_path] : [photo.storage_path]
    try {
      await removeStorageObjects(babyId, paths)
    } catch (err) {
      contextLogger.warn({ err }, "Photo row deleted but storage cleanup failed")
    }
  }

  contextLogger.info("Photo deleted")

  revalidatePath(`/baby/${babyId}/albums`)
  if (photo.album_id) revalidatePath(`/baby/${babyId}/albums/${photo.album_id}`)
}

export async function deleteAlbum(albumId: string, babyId: string) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: deleteAlbum.name, albumId, babyId })

  await assertIsAdmin(supabase, babyId)
  await assertAlbumInBaby(albumId, babyId)

  const { data: photos, error: fetchError } = await supabase
    .from('album_photos')
    .select('storage_path, thumbnail_path, source_post_id')
    .eq('album_id', albumId)
    .eq('baby_id', babyId)

  if (fetchError) { contextLogger.error(fetchError, "Error fetching album photos before delete"); throw fetchError }

  // Same reasoning as deletePhoto above: never remove storage for a photo
  // linked from a post — it's shared with that post's own post_photos row.
  const paths = photos
    .filter((photo) => !photo.source_post_id)
    .flatMap((photo) => (photo.thumbnail_path ? [photo.storage_path, photo.thumbnail_path] : [photo.storage_path]))
  const { error } = await supabase
    .from('albums')
    .delete()
    .eq('id', albumId)
    .eq('baby_id', babyId)

  if (error) { contextLogger.error(error, "Error deleting album"); throw error }

  if (paths.length > 0) {
    try {
      await removeStorageObjects(babyId, paths)
    } catch (err) {
      contextLogger.warn({ err }, "Album row deleted but storage cleanup failed")
    }
  }

  contextLogger.info("Album deleted")

  revalidatePath(`/baby/${babyId}/albums`)
}

async function withVisibility(babyId: string) {
  const supabase = await createClient()
  const { data: { user } } = await getAuthUser()

  const access = await getUserAccess(babyId)
  const isAdmin = !Array.isArray(access) && access.access_level === 'admin'
  const userCircleIds = new Set(user ? await getUserCircleIds(babyId, user.id) : [])

  return { supabase, isAdmin, userCircleIds }
}

function toAlbumWithDetails(babyId: string, isAdmin: boolean, row: {
  albums_circles: { circle_id: string }[]
  album_photos: (Tables<'album_photos'> & PhotoSubmitter & { album_photos_circles: { circle_id: string }[] })[]
  [key: string]: unknown
}): AlbumWithDetails {
  const { albums_circles, album_photos, ...album } = row
  const sortedPhotos = [...album_photos].sort((a, b) => a.position - b.position)
  const photos = sortedPhotos.map(({ album_photos_circles, ...photo }) => ({
    ...toAlbumPhotoWithUrl(babyId, photo),
    sourceCircleIds: isAdmin ? album_photos_circles.map((c) => c.circle_id) : [],
  }))

  return {
    ...(album as Tables<'albums'>),
    circleIds: albums_circles.map((ac) => ac.circle_id),
    photos,
    // A video without a poster has no image to show: the card falls back to its icon.
    coverUrl: photos[0]?.thumbnailUrl ?? (photos[0]?.mime_type?.startsWith('video/') ? null : photos[0]?.url) ?? null,
  }
}

// Covers and counts come from aliased embeds in getAlbums. The `cover` embed's
// order/limit apply per album, so each album gets at most its first photo.
export async function getAlbums(babyId: string): Promise<AlbumSummary[]> {
  const contextLogger = logger.child({ function: getAlbums.name, babyId })
  const { supabase, isAdmin, userCircleIds } = await withVisibility(babyId)

  const { data, error } = await supabase
    .from('albums')
    .select('*, albums_circles (circle_id), photo_count:album_photos(count), cover:album_photos(storage_path, thumbnail_path, mime_type)')
    .eq('baby_id', babyId)
    .order('created_at', { ascending: false })
    .order('position', { referencedTable: 'cover', ascending: true })
    .limit(1, { referencedTable: 'cover' })

  if (error) { contextLogger.error(error, "Error fetching albums"); return [] }

  const albums = data
    .filter((row) => isAdmin || row.albums_circles.some((ac: { circle_id: string }) => userCircleIds.has(ac.circle_id)))
    .map((row) => {
      const { albums_circles, photo_count, cover, ...album } = row
      const firstPhoto = cover[0]

      return {
        ...(album as Tables<'albums'>),
        circleIds: albums_circles.map((ac: { circle_id: string }) => ac.circle_id),
        coverUrl: firstPhoto?.thumbnail_path
          ? toStorageUrl(babyId, firstPhoto.thumbnail_path)
          : firstPhoto && !firstPhoto.mime_type?.startsWith('video/') ? toStorageUrl(babyId, firstPhoto.storage_path) : null,
        photoCount: photo_count[0]?.count ?? 0,
      }
    })

  contextLogger.debug({ count: albums.length }, "Albums received")

  return albums
}

// Slim list for the admin-only "move to album" select: no cover/count
// queries, and empty for non-admins since they never see that control.
export async function getAlbumOptions(babyId: string): Promise<AlbumOption[]> {
  const contextLogger = logger.child({ function: getAlbumOptions.name, babyId })

  const access = await getUserAccess(babyId)
  if (Array.isArray(access) || access.access_level !== 'admin') return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('albums')
    .select('id, name, albums_circles (circle_id)')
    .eq('baby_id', babyId)
    .order('created_at', { ascending: false })

  if (error) { contextLogger.error(error, "Error fetching album options"); return [] }

  return data.map((row) => ({
    id: row.id,
    name: row.name,
    circleIds: row.albums_circles.map((ac: { circle_id: string }) => ac.circle_id),
  }))
}

// Queries album_photos directly (rather than flattening getAlbums) so
// unsorted photos (album_id null) are included too — admin-only, except
// post/story copies, which follow their source's circles.
export async function getAllAlbumPhotos(babyId: string): Promise<AlbumPhotoWithAlbum[]> {
  const contextLogger = logger.child({ function: getAllAlbumPhotos.name, babyId })
  const { supabase, isAdmin, userCircleIds } = await withVisibility(babyId)

  const { data, error } = await supabase
    .from('album_photos')
    .select(`*, ${SUBMITTER_SELECT}, albums (id, name, albums_circles (circle_id)), album_photos_circles (circle_id)`)
    .eq('baby_id', babyId)
    .order('created_at', { ascending: false })

  if (error) { contextLogger.error(error, "Error fetching all album photos"); return [] }

  // A photo in an album follows the album's circles. An unsorted one follows the circles
  // of the post or story it came from (album_photos_circles); none = admin-only.
  const visible = data.filter((row) => {
    if (isAdmin) return true
    const circles = row.albums ? row.albums.albums_circles : row.album_photos_circles
    return circles.some((c: { circle_id: string }) => userCircleIds.has(c.circle_id))
  })

  const photos = visible.map((row) => {
    const { albums, album_photos_circles, ...photo } = row
    const ownCircleIds = album_photos_circles.map((c: { circle_id: string }) => c.circle_id)
    const albumCircleIds = albums?.albums_circles.map((c: { circle_id: string }) => c.circle_id) ?? []

    let circleSource: PhotoCircleSource = 'none'
    if (albums) circleSource = 'album'
    // No source_post_id = a story copy, even once the story itself is gone (source_story_id
    // is SET NULL on expiry) and only the album_photos_circles snapshot remains.
    else if (ownCircleIds.length > 0) circleSource = photo.source_post_id ? 'post' : 'story'

    return {
      ...toAlbumPhotoWithUrl(babyId, photo),
      albumId: albums?.id ?? null,
      albumName: albums?.name ?? null,
      circleIds: isAdmin ? (albums ? albumCircleIds : ownCircleIds) : [],
      circleSource: isAdmin ? circleSource : 'none',
      sourceCircleIds: isAdmin ? ownCircleIds : [],
    }
  })

  contextLogger.debug({ count: photos.length }, "All album photos received")

  return photos
}

export async function getAlbum(albumId: string, babyId: string): Promise<AlbumWithDetails | null> {
  const contextLogger = logger.child({ function: getAlbum.name, albumId, babyId })
  const { supabase, isAdmin, userCircleIds } = await withVisibility(babyId)

  const { data, error } = await supabase
    .from('albums')
    .select(`*, albums_circles (circle_id), album_photos (*, ${SUBMITTER_SELECT}, album_photos_circles (circle_id))`)
    .eq('id', albumId)
    .eq('baby_id', babyId)
    .single()

  if (error || !data) { contextLogger.warn("Album not found"); return null }

  const visible = isAdmin || data.albums_circles.some((ac: { circle_id: string }) => userCircleIds.has(ac.circle_id))
  if (!visible) { contextLogger.warn("Album not visible to caller"); return null }

  return toAlbumWithDetails(babyId, isAdmin, data)
}
