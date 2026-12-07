// Deliberately NOT a 'use server' module: it trusts the userId it is given. Only import
// from server code that has already authenticated the user (src/utils/actions/recaps.ts).
//
// Contents of a recap, computed when it is viewed and never stored, so every viewer gets
// their own visibility: a post shared only with parents never shows up for a grandparent,
// and a deleted post disappears from the recap. Each source checks its own page access
// (feed, anecdotes, calendar, health, tracker) and is left out when the viewer lacks it.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Enums } from '@utils/supabase/database.types'
import { logger } from '@utils/logger'
import { canUse } from '@utils/digest-core'
import { isVisibleTo, type FeedViewer } from '@utils/feed-access'
import { getMemberAccess, getViewerCircleIds } from '@utils/member-access'
import { listEventsCore } from '@utils/events-core'
import { listGrowthMeasurementsCore } from '@utils/health-core'
import { getTrackerRangeCore } from '@utils/care-core'
import { computeDayTotals, shiftDay, todayInZone, zonedDayBounds } from '@utils/care-time'
import { isEditor } from '@utils/roles'
import {
  bestPerMonth,
  chronological,
  daysBetween,
  photoLimit,
  pickBestPhotos,
  type RecapCandidate,
} from '@utils/recap-select'
import type { RecapRow } from '@utils/recaps-core'

export type RecapPhoto = {
  id: string
  url: string
  thumbnailUrl: string | null
  mimeType: string
  // yyyy-MM-dd
  date: string
  caption: string | null
  // Set for post photos (they can be pinned and shared); null for anecdote photos.
  postId: string | null
  storagePath: string
}

export type RecapFirst =
  | { kind: 'milestone'; id: string; date: string; milestoneType: Enums<'milestone_type'>; title: string }
  | { kind: 'anecdote'; id: string; date: string; text: string }

export type RecapMetric = { value: number; delta: number | null }
export type RecapGrowth = { weightG: RecapMetric | null; lengthMm: RecapMetric | null; headMm: RecapMetric | null }
// Averages per day over the days of the period with at least one entry.
export type RecapTracker = {
  days: number
  feeds: number
  bottleMl: number | null
  sleepMinutes: number
  wet: number
  dirty: number
}

export type RecapContent = {
  photoCount: number
  // The recap's photos (pinned or automatic), chronological.
  photos: RecapPhoto[]
  cover: RecapPhoto | null
  // Yearly only: one entry per month of the period, `cover` null for an empty month.
  months: { month: string; cover: RecapPhoto | null }[] | null
  firsts: RecapFirst[]
  growth: RecapGrowth | null
  tracker: RecapTracker | null
  // Every visible photo of the period, for the admin picker only.
  pickerPhotos: RecapPhoto[]
}

export type RecapInclude = { photos?: boolean; firsts?: boolean; growth?: boolean; tracker?: boolean; picker?: boolean }

const ROW_LIMIT = 1000
const POST_SPAN_LIMIT = 5000
const ANECDOTE_SHOWN = 5
const ID_CHUNK = 100

function storageUrl(babyId: string, path: string) {
  return `/api/storage/${babyId}/${path.split('/').map(encodeURIComponent).join('/')}`
}

function isVideo(mimeType: string | null) {
  return !!mimeType && mimeType.startsWith('video/')
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

async function loadViewer(supabase: SupabaseClient, userId: string, babyId: string): Promise<FeedViewer | null> {
  const level = await getMemberAccess(supabase, userId, babyId)
  if (!level) return null
  const isAdmin = level === 'admin'
  return { userId, isAdmin, isEditor: isEditor(level), circleIds: new Set(isAdmin ? [] : await getViewerCircleIds(supabase, userId, babyId)) }
}

// One section failing must not take the page down: it is logged and left out.
async function section<T>(name: string, babyId: string, load: () => Promise<T | null>): Promise<T | null> {
  try {
    return await load()
  } catch (err) {
    logger.child({ function: 'recapSection', babyId, section: name }).error(err, 'Recap section failed')
    return null
  }
}

// Reactions + 2 x comments per post. Counts every comment, whoever can see it: it only
// ranks photos, the text and the names never leave the database.
async function scoreByPost(supabase: SupabaseClient, postIds: string[]): Promise<Map<string, number>> {
  const scores = new Map<string, number>(postIds.map((id) => [id, 0]))
  for (const ids of chunks(postIds, ID_CHUNK)) {
    const [reactions, comments] = await Promise.all([
      supabase.from('post_reactions').select('post_id').in('post_id', ids),
      supabase.from('post_comments').select('post_id').in('post_id', ids),
    ])
    if (reactions.error) throw reactions.error
    if (comments.error) throw comments.error
    for (const row of reactions.data) scores.set(row.post_id, (scores.get(row.post_id) ?? 0) + 1)
    for (const row of comments.data) scores.set(row.post_id, (scores.get(row.post_id) ?? 0) + 2)
  }
  return scores
}

type Anecdote = { id: string; text: string; date: string; photo: { path: string; thumbnail: string | null; mimeType: string } | null }

// Anecdotes of the period the viewer can see (circle rule), or null without page access.
async function loadAnecdotes(
  supabase: SupabaseClient,
  userId: string,
  viewer: FeedViewer,
  babyId: string,
  row: RecapRow,
  tz: string,
): Promise<Anecdote[] | null> {
  if (!(await canUse(supabase, userId, babyId, 'anecdotes'))) return null
  const { data, error } = await supabase
    .from('anecdotes')
    .select('id, content, happened_at, photo_path, photo_thumbnail_path, photo_mime_type, anecdotes_circles (circle_id)')
    .eq('baby_id', babyId)
    .gte('happened_at', zonedDayBounds(row.period_start, tz).start.toISOString())
    .lt('happened_at', zonedDayBounds(row.period_end, tz).start.toISOString())
    .order('happened_at', { ascending: false })
    .limit(ROW_LIMIT)
  if (error) throw error

  return data
    .filter((a) => isVisibleTo(viewer, (a.anecdotes_circles as { circle_id: string }[]).map((ac) => ac.circle_id)))
    .map((a) => ({
      id: a.id as string,
      text: a.content as string,
      date: todayInZone(tz, new Date(a.happened_at as string)),
      photo: a.photo_path
        ? { path: a.photo_path as string, thumbnail: (a.photo_thumbnail_path as string | null) ?? null, mimeType: (a.photo_mime_type as string | null) ?? 'image/jpeg' }
        : null,
    }))
}

type PhotoPool = { candidates: RecapCandidate[]; byId: Map<string, RecapPhoto> }

// Every image of the period the viewer may see: photos of visible posts, plus photos of
// visible anecdotes when the anecdotes page is open to them. Videos are left out.
async function loadPhotoPool(
  supabase: SupabaseClient,
  viewer: FeedViewer,
  babyId: string,
  row: RecapRow,
  anecdotes: Anecdote[] | null,
): Promise<PhotoPool> {
  const candidates: RecapCandidate[] = []
  const byId = new Map<string, RecapPhoto>()

  // A list over two years can pass PostgREST's 1000-row cap: page until a short page.
  const posts: {
    id: string
    caption: string | null
    taken_at: string
    posts_circles: { circle_id: string }[]
    post_photos: { id: string; storage_path: string; thumbnail_path: string | null; mime_type: string | null; position: number }[]
  }[] = []
  for (let offset = 0; offset < POST_SPAN_LIMIT; offset += ROW_LIMIT) {
    const { data, error } = await supabase
      .from('posts')
      .select('id, caption, taken_at, posts_circles (circle_id), post_photos (id, storage_path, thumbnail_path, mime_type, position)')
      .eq('baby_id', babyId)
      .gte('taken_at', row.period_start)
      .lt('taken_at', row.period_end)
      .order('taken_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + ROW_LIMIT - 1)
    if (error) throw error
    posts.push(...data)
    if (data.length < ROW_LIMIT) break
  }

  const visible = posts.filter((post) => isVisibleTo(viewer, post.posts_circles.map((pc) => pc.circle_id)))
  const scores = await scoreByPost(supabase, visible.filter((p) => p.post_photos.length > 0).map((p) => p.id))

  for (const post of visible) {
    for (const photo of post.post_photos) {
      if (isVideo(photo.mime_type)) continue
      byId.set(photo.id, {
        id: photo.id,
        url: storageUrl(babyId, photo.storage_path),
        thumbnailUrl: photo.thumbnail_path ? storageUrl(babyId, photo.thumbnail_path) : null,
        mimeType: photo.mime_type ?? 'image/jpeg',
        date: post.taken_at,
        caption: post.caption,
        postId: post.id,
        storagePath: photo.storage_path,
      })
      candidates.push({ id: photo.id, groupId: post.id, date: post.taken_at, score: scores.get(post.id) ?? 0, position: photo.position })
    }
  }

  for (const a of anecdotes ?? []) {
    if (!a.photo || isVideo(a.photo.mimeType)) continue
    const id = `anecdote-${a.id}`
    byId.set(id, {
      id,
      url: storageUrl(babyId, a.photo.path),
      thumbnailUrl: a.photo.thumbnail ? storageUrl(babyId, a.photo.thumbnail) : null,
      mimeType: a.photo.mimeType,
      date: a.date,
      caption: a.text,
      postId: null,
      storagePath: a.photo.path,
    })
    candidates.push({ id, groupId: id, date: a.date, score: 0, position: 0 })
  }

  return { candidates, byId }
}

// Admin pins win when any of them is still visible; otherwise the automatic selection.
function selectPhotos(row: RecapRow, pool: PhotoPool): RecapCandidate[] {
  const kind = row.kind === 'year' ? 'year' : 'month'
  const limit = photoLimit(kind)
  const pinned = new Set(row.pinned_photo_ids)
  if (pinned.size > 0) {
    const kept = pool.candidates.filter((c) => pinned.has(c.id)).sort(chronological).slice(0, limit)
    if (kept.length > 0) return kept
  }
  return pickBestPhotos(pool.candidates, { kind, periodStart: row.period_start, limit })
}

function monthKeys(row: RecapRow): string[] {
  const keys: string[] = []
  const lastDay = shiftDay(row.period_end, -1)
  let [y, m] = row.period_start.split('-').map(Number)
  const [ey, em] = lastDay.split('-').map(Number)
  while (y < ey || (y === ey && m <= em)) {
    keys.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return keys
}

async function loadFirsts(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  row: RecapRow,
  anecdotes: Anecdote[] | null,
): Promise<RecapFirst[]> {
  const firsts: RecapFirst[] = (anecdotes ?? [])
    .slice(0, ANECDOTE_SHOWN)
    .map((a) => ({ kind: 'anecdote' as const, id: a.id, date: a.date, text: a.text }))

  if (await canUse(supabase, userId, babyId, 'calendar')) {
    const events = await listEventsCore(supabase, userId, babyId, { from: row.period_start, to: shiftDay(row.period_end, -1) })
    for (const event of events) {
      if (event.kind !== 'life_stage' || !event.milestone_type) continue
      firsts.push({ kind: 'milestone', id: event.id, date: event.event_date, milestoneType: event.milestone_type, title: event.title })
    }
  }

  return firsts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

async function loadGrowth(supabase: SupabaseClient, userId: string, babyId: string, row: RecapRow): Promise<RecapGrowth | null> {
  if (!(await canUse(supabase, userId, babyId, 'health'))) return null
  const [inPeriod, before] = await Promise.all([
    listGrowthMeasurementsCore(supabase, userId, babyId, { from: row.period_start, to: shiftDay(row.period_end, -1) }),
    listGrowthMeasurementsCore(supabase, userId, babyId, { to: shiftDay(row.period_start, -1), limit: 20 }),
  ])
  // Both lists are newest first: the first non-null value is the latest one.
  const metric = (pick: (m: (typeof inPeriod)[number]) => number | null): RecapMetric | null => {
    const latest = inPeriod.map(pick).find((v): v is number => v !== null)
    if (latest === undefined) return null
    const previous = before.map(pick).find((v): v is number => v !== null)
    return { value: latest, delta: previous === undefined ? null : latest - previous }
  }
  const growth: RecapGrowth = {
    weightG: metric((m) => m.weight_g),
    lengthMm: metric((m) => m.length_mm),
    headMm: metric((m) => m.head_circumference_mm),
  }
  return growth.weightG || growth.lengthMm || growth.headMm ? growth : null
}

async function loadTracker(supabase: SupabaseClient, userId: string, babyId: string, row: RecapRow, tz: string): Promise<RecapTracker | null> {
  if (!(await canUse(supabase, userId, babyId, 'tracker'))) return null
  const today = todayInZone(tz)
  const last = shiftDay(row.period_end, -1)
  const to = last < today ? last : today
  if (row.period_start > to) return null

  const events = await getTrackerRangeCore(supabase, userId, babyId, row.period_start, to)
  if (events.length === 0) return null

  const now = new Date()
  const sum = { feeds: 0, bottleMl: 0, sleepMs: 0, wet: 0, dirty: 0 }
  let days = 0
  for (const day of daysBetween(row.period_start, shiftDay(to, 1))) {
    const t = computeDayTotals(events, day, now)
    if (t.feedCount + t.sleepMs + t.wetCount + t.dirtyCount === 0) continue
    days += 1
    sum.feeds += t.feedCount
    sum.bottleMl += t.bottleMl
    sum.sleepMs += t.sleepMs
    sum.wet += t.wetCount
    sum.dirty += t.dirtyCount
  }
  if (days === 0) return null

  const avg = (n: number) => Math.round((n / days) * 10) / 10
  return {
    days,
    feeds: avg(sum.feeds),
    bottleMl: sum.bottleMl > 0 ? Math.round(sum.bottleMl / days) : null,
    sleepMinutes: Math.round(sum.sleepMs / 60_000 / days),
    wet: avg(sum.wet),
    dirty: avg(sum.dirty),
  }
}

// Photos, cover and (yearly) month strip of one recap from a pool of visible candidates.
function derivePhotos(row: RecapRow, pool: PhotoPool) {
  const toPhoto = (c: RecapCandidate) => pool.byId.get(c.id) as RecapPhoto
  const selected = selectPhotos(row, pool)
  const photos = selected.map(toPhoto)
  if (row.kind === 'year') {
    const best = bestPerMonth(pool.candidates, monthKeys(row))
    const months = [...best].map(([month, c]) => ({ month, cover: c ? toPhoto(c) : null }))
    return { photos, cover: months.find((m) => m.cover)?.cover ?? null, months }
  }
  // The selection is chronological; the cover is its best-ranked photo.
  const top = [...selected].sort((a, b) => b.score - a.score)[0]
  return { photos, cover: top ? toPhoto(top) : null, months: null }
}

// Builds the contents of `row` for `userId`, with that user's own page access and circle
// visibility. `include` picks the sections (the feed card and the list only need some).
// A section the viewer can't use, or that fails, is null/empty and the rest still renders.
export async function buildRecapCore(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  row: RecapRow,
  { tz, include }: { tz: string; include: RecapInclude },
): Promise<RecapContent> {
  const empty: RecapContent = { photoCount: 0, photos: [], cover: null, months: null, firsts: [], growth: null, tracker: null, pickerPhotos: [] }
  // The recap must belong to this baby: callers pass rows they read for `babyId`, this makes it explicit.
  if (row.baby_id !== babyId) return empty

  const viewer = await loadViewer(supabase, userId, babyId)
  if (!viewer) return empty

  const [anecdotes, growth, tracker] = await Promise.all([
    include.photos || include.firsts
      ? section('anecdotes', babyId, () => loadAnecdotes(supabase, userId, viewer, babyId, row, tz))
      : Promise.resolve(null),
    include.growth ? section('growth', babyId, () => loadGrowth(supabase, userId, babyId, row)) : Promise.resolve(null),
    include.tracker ? section('tracker', babyId, () => loadTracker(supabase, userId, babyId, row, tz)) : Promise.resolve(null),
  ])

  const content: RecapContent = { ...empty, growth, tracker }

  if (include.photos) {
    const pool = await section('photos', babyId, async () => {
      if (!(await canUse(supabase, userId, babyId, 'feed'))) return null
      // Anecdote photos only count when the anecdotes page is open to this viewer (anecdotes is null otherwise).
      return loadPhotoPool(supabase, viewer, babyId, row, anecdotes)
    })
    if (pool) {
      const { photos, cover, months } = derivePhotos(row, pool)
      content.photoCount = pool.candidates.length
      content.photos = photos
      content.cover = cover
      content.months = months
      if (include.picker) content.pickerPhotos = pool.candidates.filter((c) => !c.id.startsWith('anecdote-')).sort(chronological).map((c) => pool.byId.get(c.id) as RecapPhoto)
    }
  }

  if (include.firsts) {
    content.firsts = (await section('firsts', babyId, () => loadFirsts(supabase, userId, babyId, row, anecdotes))) ?? []
  }

  return content
}

// Photo count and cover of several recaps at once (the list page): one viewer lookup, one
// access check and one posts query for the whole span, bucketed per recap in memory.
export async function buildRecapCovers(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  rows: RecapRow[],
  tz: string,
): Promise<Map<string, { photoCount: number; cover: RecapPhoto | null }>> {
  const out = new Map<string, { photoCount: number; cover: RecapPhoto | null }>()
  const mine = rows.filter((row) => row.baby_id === babyId)
  if (mine.length === 0) return out

  const viewer = await loadViewer(supabase, userId, babyId)
  if (!viewer) return out

  const span = {
    period_start: mine.reduce((min, r) => (r.period_start < min ? r.period_start : min), mine[0].period_start),
    period_end: mine.reduce((max, r) => (r.period_end > max ? r.period_end : max), mine[0].period_end),
  } as RecapRow
  const pool = await section('photos', babyId, async () => {
    if (!(await canUse(supabase, userId, babyId, 'feed'))) return null
    const anecdotes = await section('anecdotes', babyId, () => loadAnecdotes(supabase, userId, viewer, babyId, span, tz))
    return loadPhotoPool(supabase, viewer, babyId, span, anecdotes)
  })
  if (!pool) return out

  for (const row of mine) {
    const candidates = pool.candidates.filter((c) => c.date >= row.period_start && c.date < row.period_end)
    const { cover } = derivePhotos(row, { candidates, byId: pool.byId })
    out.set(row.id, { photoCount: candidates.length, cover })
  }
  return out
}
