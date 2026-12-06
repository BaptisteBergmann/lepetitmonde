'use server'

import { createClient } from '@utils/supabase/server'
import { logger } from '@utils/logger'
import { withTiming } from '@utils/timing'
import { getFeedViewer, isVisibleTo, type FeedViewer } from '@utils/feed-access'
import { hasPageAccess } from '@utils/actions/page_settings'
import { hasFeature } from '@utils/plan-limits'
import { getRequestTimeZone } from '@utils/care-timezone'
import { isValidDay, todayInZone, zonedDayBounds } from '@utils/care-time'
import {
  FREE_ITEM_LIMIT,
  MAX_YEARS_BACK,
  candidateDates,
  monthlyApplies,
  pickFreeSubset,
  type Ago,
  type CandidateDate,
  type OnThisDayItem,
  type OnThisDayMedia,
  type OnThisDayResult,
} from '@utils/on-this-day'

// Bounds each query: a baby can't realistically have this many memories on the
// same calendar day across all the candidate dates.
const ROW_LIMIT = 200

type SortableItem = OnThisDayItem & { sortAt: string }

function storageUrl(babyId: string, path: string) {
  return `/api/storage/${babyId}/${path.split('/').map(encodeURIComponent).join('/')}`
}

function toMedia(babyId: string, path: string, thumbnailPath: string | null, mimeType: string | null): OnThisDayMedia {
  return {
    url: storageUrl(babyId, path),
    thumbnailUrl: thumbnailPath ? storageUrl(babyId, thumbnailPath) : null,
    mimeType: mimeType ?? 'image/jpeg',
  }
}

// One `and(...)` window per candidate date. Only ISO strings built from
// zonedDayBounds go in, so nothing client-controlled reaches the PostgREST
// filter syntax.
function windowsFilter(column: string, candidates: CandidateDate[], tz: string) {
  return candidates
    .map(({ date }) => {
      const { start, end } = zonedDayBounds(date, tz)
      return `and(${column}.gte.${start.toISOString()},${column}.lt.${end.toISOString()})`
    })
    .join(',')
}

// Posts, anecdotes, highlighted stories and album photos from the same date in
// earlier months (baby under a year old) or years, limited to what the caller
// can already see in the feed. Returns null for a non-member, a member without
// feed access, or a member with no circle. `date` is only honoured on plans
// with full access.
export async function getOnThisDay(babyId: string, date?: string): Promise<OnThisDayResult | null> {
  const contextLogger = logger.child({ function: getOnThisDay.name, babyId })

  const viewer = await getFeedViewer(babyId)
  if (!viewer) return null
  if (!viewer.isAdmin && viewer.circleIds.size === 0) return null
  if (!(await hasPageAccess(babyId, 'feed'))) return null

  const tz = await getRequestTimeZone()
  const today = todayInZone(tz)
  const isFull = await hasFeature(babyId, 'on_this_day_full')
  const day = isFull && typeof date === 'string' && isValidDay(date) && date <= today ? date : today

  const { result, durationMs } = await withTiming(() => loadItems(babyId, viewer, day, tz))
  const all = result.sort(compareItems)
  const shown = isFull ? all : pickFreeSubset(all, FREE_ITEM_LIMIT)

  contextLogger.info({ day, isFull, total: all.length, durationMs }, "On this day loaded")

  return {
    day,
    today,
    isFull,
    items: shown.map(withoutSortKey),
    hiddenCount: all.length - shown.length,
  }
}

function withoutSortKey(item: SortableItem): OnThisDayItem {
  const { sortAt: _sortAt, ...rest } = item
  void _sortAt
  return rest
}

// Newest date first; within a date, items with media first, then chronological.
function compareItems(a: SortableItem, b: SortableItem) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1
  const aMedia = a.media.length > 0
  const bMedia = b.media.length > 0
  if (aMedia !== bMedia) return aMedia ? -1 : 1
  return a.sortAt < b.sortAt ? -1 : a.sortAt > b.sortAt ? 1 : 0
}

async function loadItems(babyId: string, viewer: FeedViewer, day: string, tz: string): Promise<SortableItem[]> {
  const contextLogger = logger.child({ function: loadItems.name, babyId, day })
  const supabase = await createClient()

  const [oldestPost, profile, anecdotesAllowed, albumsAllowed] = await Promise.all([
    supabase.from('posts').select('taken_at').eq('baby_id', babyId).order('taken_at', { ascending: true }).limit(1).maybeSingle(),
    supabase.from('baby_health_profiles').select('birth_date').eq('baby_id', babyId).maybeSingle(),
    hasPageAccess(babyId, 'anecdotes'),
    hasPageAccess(babyId, 'albums'),
  ])
  if (oldestPost.error) contextLogger.error(oldestPost.error, "Error fetching oldest post")
  if (profile.error) contextLogger.error(profile.error, "Error fetching birth date")

  const oldestPostDate = oldestPost.data?.taken_at ?? null
  const birthDate = profile.data?.birth_date ?? null
  // The look-back starts at the earliest of the two so a post dated before the
  // birth (a scan, say) isn't missed.
  // With neither, look back as far as the cap allows so other sources
  // (stories, anecdotes, album photos) still surface.
  const earliest =
    [oldestPostDate, birthDate].filter((d): d is string => !!d).sort()[0] ??
    `${Number(day.slice(0, 4)) - MAX_YEARS_BACK}-01-01`
  // Monthly matches while under a year: from the birth date, or the oldest post
  // when the birth date isn't set.
  const monthlyAnchor = birthDate ?? oldestPostDate
  const candidates = candidateDates(day, {
    monthly: monthlyAnchor ? monthlyApplies(day, monthlyAnchor) : false,
    earliest,
  })
  if (candidates.length === 0) return []

  const agoByDate = new Map<string, Ago>(candidates.map(({ date, ago }) => [date, ago]))
  const dates = candidates.map(({ date }) => date)
  const dayOf = (iso: string) => todayInZone(tz, new Date(iso))

  const [posts, anecdotes, stories, albumPhotos] = await Promise.all([
    supabase
      .from('posts')
      .select('id, caption, taken_at, created_at, posts_circles (circle_id), post_photos (storage_path, thumbnail_path, mime_type, position)')
      .eq('baby_id', babyId)
      .in('taken_at', dates)
      .limit(ROW_LIMIT),
    anecdotesAllowed
      ? supabase
        .from('anecdotes')
        .select('id, content, happened_at, photo_path, photo_thumbnail_path, photo_mime_type, anecdotes_circles (circle_id)')
        .eq('baby_id', babyId)
        .or(windowsFilter('happened_at', candidates, tz))
        .limit(ROW_LIMIT)
      : Promise.resolve(null),
    supabase
      .from('stories')
      .select('id, caption, created_at, media_path, thumbnail_path, mime_type, stories_circles (circle_id)')
      .eq('baby_id', babyId)
      .is('expires_at', null)
      .or(windowsFilter('created_at', candidates, tz))
      .limit(ROW_LIMIT),
    albumsAllowed
      ? supabase
        .from('album_photos')
        .select('id, album_id, storage_path, thumbnail_path, mime_type, position, taken_at, created_at, albums (name, albums_circles (circle_id))')
        .eq('baby_id', babyId)
        .in('taken_at', dates)
        .is('source_post_id', null)
        .is('source_story_id', null)
        .order('position', { ascending: true })
        .limit(ROW_LIMIT)
      : Promise.resolve(null),
  ])

  const items: SortableItem[] = []

  if (posts.error) contextLogger.error(posts.error, "Error fetching posts")
  for (const post of posts.data ?? []) {
    const ago = agoByDate.get(post.taken_at)
    if (!ago || !isVisibleTo(viewer, post.posts_circles.map((pc) => pc.circle_id))) continue
    items.push({
      kind: 'post',
      id: post.id,
      date: post.taken_at,
      ago,
      text: post.caption,
      media: [...post.post_photos]
        .sort((a, b) => a.position - b.position)
        .map((photo) => toMedia(babyId, photo.storage_path, photo.thumbnail_path, photo.mime_type)),
      href: `/baby/${babyId}/feed?postId=${post.id}`,
      sortAt: post.created_at,
    })
  }

  if (anecdotes?.error) contextLogger.error(anecdotes.error, "Error fetching anecdotes")
  for (const anecdote of anecdotes?.data ?? []) {
    const date = dayOf(anecdote.happened_at)
    const ago = agoByDate.get(date)
    if (!ago || !isVisibleTo(viewer, anecdote.anecdotes_circles.map((ac) => ac.circle_id))) continue
    items.push({
      kind: 'anecdote',
      id: anecdote.id,
      date,
      ago,
      text: anecdote.content,
      media: anecdote.photo_path
        ? [toMedia(babyId, anecdote.photo_path, anecdote.photo_thumbnail_path, anecdote.photo_mime_type)]
        : [],
      href: `/baby/${babyId}/anecdotes`,
      sortAt: anecdote.happened_at,
    })
  }

  if (stories.error) contextLogger.error(stories.error, "Error fetching stories")
  for (const story of stories.data ?? []) {
    const date = dayOf(story.created_at)
    const ago = agoByDate.get(date)
    if (!ago || !isVisibleTo(viewer, story.stories_circles.map((sc) => sc.circle_id))) continue
    items.push({
      kind: 'story',
      id: story.id,
      date,
      ago,
      text: story.caption,
      media: [toMedia(babyId, story.media_path, story.thumbnail_path, story.mime_type)],
      href: `/baby/${babyId}/feed?storyId=${story.id}`,
      sortAt: story.created_at,
    })
  }

  if (albumPhotos?.error) contextLogger.error(albumPhotos.error, "Error fetching album photos")
  // One item per album and day. Photos not in an album (unsorted) have no
  // circles, so only admins see them, same as the albums page.
  const albumGroups = new Map<string, SortableItem>()
  for (const photo of albumPhotos?.data ?? []) {
    if (!photo.taken_at) continue
    const ago = agoByDate.get(photo.taken_at)
    const album = Array.isArray(photo.albums) ? photo.albums[0] : photo.albums
    const circleIds = album ? album.albums_circles.map((ac) => ac.circle_id) : []
    if (!ago || !isVisibleTo(viewer, circleIds)) continue

    const key = `${photo.album_id ?? 'unsorted'}|${photo.taken_at}`
    const media = toMedia(babyId, photo.storage_path, photo.thumbnail_path, photo.mime_type)
    const existing = albumGroups.get(key)
    if (existing) {
      existing.media.push(media)
      continue
    }
    albumGroups.set(key, {
      kind: 'album',
      id: photo.album_id ?? `unsorted-${photo.taken_at}`,
      date: photo.taken_at,
      ago,
      text: album?.name ?? null,
      media: [media],
      href: photo.album_id ? `/baby/${babyId}/albums/${photo.album_id}` : `/baby/${babyId}/albums`,
      sortAt: photo.created_at,
    })
  }
  items.push(...albumGroups.values())

  return items
}
