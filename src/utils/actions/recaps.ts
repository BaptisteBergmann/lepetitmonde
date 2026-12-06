'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@utils/supabase/server'
import { logger } from '@utils/logger'
import { getRequestTimeZone } from '@utils/care-timezone'
import { shiftDay, todayInZone } from '@utils/care-time'
import { assertAdmin, getFeedViewer } from '@utils/feed-access'
import { hasPageAccess } from '@utils/actions/page_settings'
import { actionError } from '@utils/actions/errors'
import { hasFeature } from '@utils/plan-limits'
import { photoLimit } from '@utils/recap-select'
import { buildRecapCore, buildRecapCovers, type RecapContent } from '@utils/recaps-content'
import type { RecapRow } from '@utils/recaps-core'
import { feedCardWindow, recapKey, recapPath } from '@utils/recap-periods'

// Every function here is a callable endpoint: each one re-checks the session, the
// membership and the feed page itself, and a missing recap and a hidden one both give null.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type RecapSummary = {
  id: string
  kind: 'month' | 'year'
  // Month index (1..24) or calendar year, as used in the URL.
  key: string
  monthIndex: number | null
  year: number | null
  // Last day included, for display.
  periodStart: string
  periodLastDay: string
  isFull: boolean
  href: string
}

export type RecapView = RecapSummary & {
  babyName: string
  isAdmin: boolean
  content: RecapContent
  // album_photos ids of the recap's post photos, admins on a full recap only.
  shareAlbumPhotoIds: string[]
  hasPins: boolean
  photoLimit: number
}

function toSummary(babyId: string, row: RecapRow, isFull: boolean): RecapSummary {
  const kind = row.kind === 'year' ? 'year' : 'month'
  return {
    id: row.id,
    kind,
    key: recapKey(row),
    monthIndex: row.month_index,
    year: kind === 'year' ? Number(row.period_end.slice(0, 4)) - 1 : null,
    periodStart: row.period_start,
    periodLastDay: shiftDay(row.period_end, -1),
    isFull,
    href: recapPath(babyId, row),
  }
}

async function isFullRecap(babyId: string, row: RecapRow) {
  return row.full_access || await hasFeature(babyId, row.kind === 'year' ? 'recap_yearly' : 'recap_full')
}

async function getBabyName(babyId: string) {
  const supabase = await createClient()
  const { data } = await supabase.from('babies').select('baby_surname').eq('id', babyId).maybeSingle()
  return data?.baby_surname ?? ''
}

// Null for a non-member, a member without feed access, or an id that isn't a baby.
async function openViewer(babyId: string) {
  if (typeof babyId !== 'string' || !UUID_RE.test(babyId)) return null
  const viewer = await getFeedViewer(babyId)
  if (!viewer) return null
  if (!(await hasPageAccess(babyId, 'feed'))) return null
  return viewer
}

export async function getRecap(babyId: string, kind: 'month' | 'year', key: string): Promise<RecapView | null> {
  const contextLogger = logger.child({ function: getRecap.name, babyId, kind })
  const viewer = await openViewer(babyId)
  if (!viewer) return null

  const tz = await getRequestTimeZone()
  const supabase = await createClient()

  let query = supabase.from('baby_recaps').select('*').eq('baby_id', babyId).eq('kind', kind)
  if (kind === 'month') {
    const n = Number(key)
    if (!/^\d{1,2}$/.test(key) || n < 1 || n > 24) return null
    query = query.eq('month_index', n)
  } else if (kind === 'year') {
    const year = Number(key)
    if (!/^\d{4}$/.test(key) || year > Number(todayInZone(tz).slice(0, 4))) return null
    query = query.eq('period_end', `${year + 1}-01-01`)
  } else {
    return null
  }

  const { data: row, error } = await query.maybeSingle()
  if (error) { contextLogger.error(error, "Error fetching recap"); return null }
  if (!row) return null

  const isFull = await isFullRecap(babyId, row)
  const content = await buildRecapCore(supabase, viewer.userId, babyId, row, {
    tz,
    include: isFull
      ? { photos: true, firsts: true, growth: true, tracker: true, picker: viewer.isAdmin }
      : { photos: true, firsts: true },
  })

  // A recap this viewer sees nothing of is the same as one that doesn't exist.
  if (content.photoCount === 0 && content.firsts.length === 0 && !content.growth && !content.tracker) return null

  let shareAlbumPhotoIds: string[] = []
  if (viewer.isAdmin && isFull) {
    const shown = content.photos.filter((photo) => photo.postId)
    const postIds = [...new Set(shown.map((photo) => photo.postId as string))]
    if (postIds.length > 0) {
      // Post photos are mirrored into album_photos (unsorted) by the post upload.
      const { data: mirrored, error: mirrorError } = await supabase
        .from('album_photos')
        .select('id, storage_path, source_post_id')
        .eq('baby_id', babyId)
        .in('source_post_id', postIds)
      if (mirrorError) contextLogger.error(mirrorError, "Error fetching album photos to share")
      const wanted = new Set(shown.map((photo) => `${photo.postId}|${photo.storagePath}`))
      shareAlbumPhotoIds = (mirrored ?? [])
        .filter((photo) => wanted.has(`${photo.source_post_id}|${photo.storage_path}`))
        .map((photo) => photo.id)
    }
  }

  return {
    ...toSummary(babyId, row, isFull),
    babyName: await getBabyName(babyId),
    isAdmin: viewer.isAdmin,
    content,
    shareAlbumPhotoIds,
    hasPins: row.pinned_photo_ids.length > 0,
    photoLimit: photoLimit(kind),
  }
}

export type RecapListItem = RecapSummary & { cover: RecapContent['cover']; photoCount: number }

// Recaps the viewer can see something of, the current yearly one first, then newest first.
export async function listRecaps(babyId: string): Promise<{ babyName: string; isAdmin: boolean; needsBirthDate: boolean; items: RecapListItem[] } | null> {
  const contextLogger = logger.child({ function: listRecaps.name, babyId })
  const viewer = await openViewer(babyId)
  if (!viewer) return null

  const tz = await getRequestTimeZone()
  const today = todayInZone(tz)
  const supabase = await createClient()

  const [rows, profile, babyName] = await Promise.all([
    supabase.from('baby_recaps').select('*').eq('baby_id', babyId).order('period_end', { ascending: false }),
    supabase.from('baby_health_profiles').select('birth_date').eq('baby_id', babyId).maybeSingle(),
    getBabyName(babyId),
  ])
  if (rows.error) { contextLogger.error(rows.error, "Error listing recaps"); return null }

  const covers = await buildRecapCovers(supabase, viewer.userId, babyId, rows.data, tz)
  const built = await Promise.all(rows.data.map(async (row) => ({
    row,
    summary: toSummary(babyId, row, await isFullRecap(babyId, row)),
    photoCount: covers.get(row.id)?.photoCount ?? 0,
    cover: covers.get(row.id)?.cover ?? null,
  })))

  const items = built
    .filter(({ photoCount }) => photoCount > 0)
    .sort((a, b) => {
      const season = (x: typeof a) => (x.row.kind === 'year' && feedCardWindow(x.row, today) ? 1 : 0)
      return season(b) - season(a)
    })
    .map(({ summary, cover, photoCount }) => ({ ...summary, cover, photoCount }))

  return {
    babyName,
    isAdmin: viewer.isAdmin,
    needsBirthDate: viewer.isAdmin && !profile.error && !profile.data?.birth_date,
    items,
  }
}

export type RecapCardData = RecapSummary & {
  babyName: string
  cover: NonNullable<RecapContent['cover']>
  photoCount: number
  firstsCount: number
}

// The recap to show on the feed today (yearly in season, else the monthly one that is still
// fresh), with preview numbers only. Null when there is none, or the viewer sees no photo of
// it. `hasRecaps` lets the feed link to the list once the card is gone.
export async function getFeedRecapCard(babyId: string): Promise<{ card: RecapCardData | null; hasRecaps: boolean } | null> {
  const contextLogger = logger.child({ function: getFeedRecapCard.name, babyId })
  const viewer = await openViewer(babyId)
  if (!viewer) return null

  const tz = await getRequestTimeZone()
  const today = todayInZone(tz)
  const supabase = await createClient()

  const { data: rows, error } = await supabase
    .from('baby_recaps')
    .select('*')
    .eq('baby_id', babyId)
    .order('period_end', { ascending: false })
  if (error) { contextLogger.error(error, "Error fetching recaps for the feed"); return null }
  if (rows.length === 0) return { card: null, hasRecaps: false }

  // A fresh monthly recap first (the yearly one stays up for two months and would otherwise
  // hide every December and January month birthday), then the yearly one. A recap the viewer
  // sees no photo of is skipped for the next one.
  const inWindow = rows.filter((r) => feedCardWindow(r, today))
  const ordered = [...inWindow.filter((r) => r.kind === 'month'), ...inWindow.filter((r) => r.kind === 'year')]

  let row: RecapRow | undefined
  let content: RecapContent | undefined
  for (const candidate of ordered) {
    const built = await buildRecapCore(supabase, viewer.userId, babyId, candidate, { tz, include: { photos: true, firsts: true } })
    if (built.cover) { row = candidate; content = built; break }
  }
  if (!row || !content?.cover) return { card: null, hasRecaps: true }

  return {
    hasRecaps: true,
    card: {
      ...toSummary(babyId, row, await isFullRecap(babyId, row)),
      babyName: await getBabyName(babyId),
      cover: content.cover,
      photoCount: content.photoCount,
      firstsCount: content.firsts.length,
    },
  }
}

// Admin only. `photoIds` are post_photos ids of this baby's posts dated inside the recap's
// period; an empty list goes back to the automatic selection.
export async function setRecapPhotos(babyId: string, recapId: string, photoIds: string[]) {
  const contextLogger = logger.child({ function: setRecapPhotos.name, babyId, recapId })
  if (typeof babyId !== 'string' || !UUID_RE.test(babyId)) throw await actionError('unauthorized')
  const viewer = await assertAdmin(babyId)

  if (typeof recapId !== 'string' || !UUID_RE.test(recapId)) throw await actionError('invalidInput')
  if (!Array.isArray(photoIds) || photoIds.some((id) => typeof id !== 'string' || !UUID_RE.test(id))) throw await actionError('invalidInput')
  const ids = [...new Set(photoIds.map((id) => id.toLowerCase()))]

  const supabase = await createClient()
  const { data: row, error: rowError } = await supabase
    .from('baby_recaps')
    .select('id, kind, period_start, period_end')
    .eq('id', recapId)
    .eq('baby_id', babyId)
    .maybeSingle()
  if (rowError) { contextLogger.error(rowError, "Error fetching recap"); throw rowError }
  if (!row) throw await actionError('unauthorized')

  if (ids.length > photoLimit(row.kind === 'year' ? 'year' : 'month')) throw await actionError('invalidInput')

  if (ids.length > 0) {
    const { data: found, error: photosError } = await supabase
      .from('post_photos')
      .select('id, posts!inner (baby_id, taken_at)')
      .in('id', ids)
      .eq('posts.baby_id', babyId)
      // Videos never show in a recap. A photo with no mime type is an image.
      .or('mime_type.is.null,mime_type.not.like.video/*')
      .gte('posts.taken_at', row.period_start)
      .lt('posts.taken_at', row.period_end)
    if (photosError) { contextLogger.error(photosError, "Error checking recap photos"); throw photosError }
    if (found.length !== ids.length) throw await actionError('invalidInput')
  }

  const { error } = await supabase
    .from('baby_recaps')
    .update({ pinned_photo_ids: ids, updated_at: new Date().toISOString(), updated_by: viewer.userId })
    .eq('id', recapId)
    .eq('baby_id', babyId)
  if (error) { contextLogger.error(error, "Error saving recap photos"); throw error }

  contextLogger.info({ count: ids.length }, "Recap photos saved")
  revalidatePath(`/baby/${babyId}/recaps`, 'layout')
  revalidatePath(`/baby/${babyId}/feed`)
}
