'use server'

import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import { Tables, TablesInsert } from '@utils/supabase/database.types'
import { revalidatePath } from 'next/cache'
import { getTranslations } from 'next-intl/server'
import { getVisibleUserIds, getEmailsForUserIds } from './access'
import { getUserCircleIds } from './circles'
import { getUserAccess } from './users'
import { ensureBabyBucket, removeStorageObjects } from './storage'
import { linkPostPhotos } from '@utils/albums-internal'
import { notifyUsers } from './notify'
import { bestEffort } from '@utils/side-effects'
import { sendNewPostEmails } from '@/utils/email'
import type { Comment } from './comments'
import type { ReactionsData } from './reactions'
import type { PollWithResults } from './polls'
import type { PostViewsData } from './views'
import { getCommentsForPosts, getReactionsForPosts, getPollsForPosts, getPostViewsForPosts } from '@utils/feed-loaders'
import { logger } from '../logger'
import { actionError } from './errors'
import { ALLOWED_IMAGE_CONTENT_TYPES, ALLOWED_VIDEO_CONTENT_TYPES } from '@utils/upload-content-types'
import { hasUnsafePathSegment } from '@utils/storage-path'
import { assertCanModifyPost, assertCirclesInBaby, assertContributorCircles, assertEditor } from '@utils/feed-access'
import { FEED_LIMITS, normalizeText } from '@utils/feed-validation'

type NewPost = TablesInsert<'posts'>
export type PostPhotoWithUrl = Pick<Tables<'post_photos'>, 'id' | 'storage_path' | 'thumbnail_path' | 'mime_type' | 'position'> & { url: string | null; thumbnailUrl: string | null }
export type PostWithDetails = Tables<'posts'> & {
  circle_ids: string[]
  photos: PostPhotoWithUrl[]
  comments: Comment[]
  reactions: ReactionsData
  poll: PollWithResults | null
  views: PostViewsData
}

// Creates the row only. Nobody is notified here: the modal attaches the
// poll and every photo first, then calls publishPost, so a notification
// never opens a post that is still missing its media.
export async function createPost(post: NewPost, circleIds: string[]) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: createPost.name, babyId: post.baby_id })

  // Admin or contributor. created_by is never taken from the client: the column default
  // (auth.uid()) sets it. Contributors must target at least one of their own circles.
  const viewer = await assertEditor(post.baby_id)
  await assertCirclesInBaby(circleIds, post.baby_id)
  await assertContributorCircles(viewer, circleIds)
  const caption = await normalizeText(post.caption, FEED_LIMITS.postCaption)
  const { data: { user } } = await getAuthUser()
  if (!user) throw await actionError('unauthenticated')
  await ensureBabyBucket(post.baby_id)

  const { data, error } = await supabase
    .from('posts')
    .insert([{
      id: post.id,
      baby_id: post.baby_id,
      taken_at: post.taken_at,
      caption,
    }])
    .select('id')
    .single()

  if (error) {
    // The modal reuses its client-generated postId when retrying. If the
    // first call landed but its response was lost, the retry hits the
    // duplicate id: treat it as success when it's the caller's own post in
    // this baby, bringing it in line with the retried values (the user may
    // have edited them, and nobody has been notified yet). Any other
    // existing row keeps failing with the original error.
    if (error.code === '23505' && post.id) {
      const { data: existing, error: existingError } = await supabase
        .from('posts')
        .select('id, baby_id, created_by')
        .eq('id', post.id)
        .maybeSingle()

      if (existingError) contextLogger.error(existingError, "Error checking existing post on retry")

      if (existing && existing.baby_id === post.baby_id && existing.created_by === user.id) {
        await syncRetriedPost(existing.id, post.baby_id, post.taken_at, caption, circleIds, contextLogger)
        contextLogger.info({ postId: existing.id }, "Post already existed (retry)")
        return existing.id
      }
    }

    contextLogger.error(error, "Error creating post")
    throw error
  }

  if (circleIds.length > 0) {
    const { error: circlesError } = await supabase
      .from('posts_circles')
      .insert(circleIds.map((circleId) => ({ post_id: data.id, circle_id: circleId })))

    if (circlesError) {
      contextLogger.error(circlesError, "Error linking post circles")
      // The modal retries with the same postId; leaving the row behind would
      // make that retry fail on the duplicate id, so undo it before failing.
      const { error: rollbackError } = await supabase
        .from('posts')
        .delete()
        .eq('id', data.id)
        .eq('baby_id', post.baby_id)
      if (rollbackError) contextLogger.error(rollbackError, "Error rolling back post without circles")
      throw circlesError
    }
  }

  contextLogger.info({ postId: data.id }, "Post created")

  return data.id
}

// Also covers a retry after an earlier circles failure whose rollback failed
// too, which left the row behind without its circles.
async function syncRetriedPost(
  postId: string,
  babyId: string,
  takenAt: string | undefined,
  caption: string | null,
  circleIds: string[],
  contextLogger: typeof logger
) {
  const supabase = await createClient()

  const { error: updateError } = await supabase
    .from('posts')
    .update({ taken_at: takenAt, caption })
    .eq('id', postId)
    .eq('baby_id', babyId)

  if (updateError) { contextLogger.error(updateError, "Error updating retried post"); throw updateError }

  let staleCircles = supabase.from('posts_circles').delete().eq('post_id', postId)
  // assertCirclesInBaby already matched every circleId to a uuid row, so
  // none can hold the commas or parentheses that would break this filter.
  if (circleIds.length > 0) staleCircles = staleCircles.not('circle_id', 'in', `(${circleIds.join(',')})`)
  const { error: deleteError } = await staleCircles

  if (deleteError) { contextLogger.error(deleteError, "Error clearing stale circles on retried post"); throw deleteError }

  if (circleIds.length > 0) {
    const { error: circlesError } = await supabase
      .from('posts_circles')
      .upsert(
        circleIds.map((circleId) => ({ post_id: postId, circle_id: circleId })),
        { onConflict: 'post_id,circle_id', ignoreDuplicates: true }
      )

    if (circlesError) { contextLogger.error(circlesError, "Error linking circles on retried post"); throw circlesError }
  }
}

// Sends the new-post push (and optional email) once the post is complete.
// Recipients come from the circles stored on the post, never from client
// input. Not idempotent on the server: the modal's `published` state and
// pending lock are what prevent a double send (editor action, own post for contributors).
export async function publishPost(postId: string, babyId: string, sendEmail: boolean) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: publishPost.name, postId, babyId })

  const { viewer, post } = await assertCanModifyPost(postId, babyId)

  const { data: postRow, error: postError } = await supabase
    .from('posts')
    .select('caption')
    .eq('id', postId)
    .eq('baby_id', babyId)
    .single()

  if (postError) { contextLogger.error(postError, "Error fetching post to publish"); throw postError }

  const recipients = await getVisibleUserIds(babyId, post.circleIds, viewer.userId)
  const t = await getTranslations('pushNotifications')
  const body = postRow.caption || t('newPost.bodyFallback')
  await notifyUsers(babyId, 'new_post', {
    title: t('newPost.title'),
    body,
    url: `/baby/${babyId}/feed?postId=${postId}`,
  }, recipients)

  // The push above has already gone out: throwing from here would make the
  // modal retry publishPost and send it a second time, so an email failure
  // is logged and swallowed instead.
  if (sendEmail === true) {
    try {
      const { data: baby, error: babyError } = await supabase
        .from('babies')
        .select('baby_surname')
        .eq('id', babyId)
        .single()

      if (babyError) {
        contextLogger.error(babyError, "Error fetching baby for new-post email")
      } else {
        const emails = await getEmailsForUserIds(recipients)
        const postUrl = `${process.env.SITE_URL}/baby/${babyId}/feed?postId=${postId}`
        await sendNewPostEmails(emails, baby.baby_surname, body, postUrl)
      }
    } catch (emailError) {
      contextLogger.error(emailError, "Error sending new-post emails")
    }
  }

  contextLogger.info({ recipientCount: recipients.length, sendEmail }, "Post published")

  revalidatePath(`/baby/${babyId}/feed`)
}

type PostUpdate = { caption: string | null; taken_at: string }

export async function updatePost(postId: string, babyId: string, update: PostUpdate, circleIds: string[]) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: updatePost.name, postId, babyId })

  // The posts_circles delete/insert below is keyed by postId alone, so the
  // post must be proven to belong to this baby first.
  const { viewer } = await assertCanModifyPost(postId, babyId)
  await assertCirclesInBaby(circleIds, babyId)
  await assertContributorCircles(viewer, circleIds)
  const caption = await normalizeText(update.caption, FEED_LIMITS.postCaption)

  // Snapshot who could see this post *before* the circle change, so that
  // after re-linking we can notify only the people newly able to see it —
  // never re-notifying admins or members of a circle that was already
  // assigned (see getVisibleUserIds' "newly visible" doc comment).
  const { data: { user } } = await supabase.auth.getUser()
  const { data: oldLinks, error: oldLinksError } = await supabase
    .from('posts_circles')
    .select('circle_id')
    .eq('post_id', postId)

  if (oldLinksError) { contextLogger.error(oldLinksError, "Error fetching current post circles"); throw oldLinksError }

  const oldCircleIds = oldLinks.map((row) => row.circle_id)
  const previouslyVisible = new Set(await getVisibleUserIds(babyId, oldCircleIds, user?.id))

  const { error } = await supabase
    .from('posts')
    .update({
      taken_at: update.taken_at,
      caption,
    })
    .eq('id', postId)
    .eq('baby_id', babyId)

  if (error) { contextLogger.error(error, "Error updating post"); throw error }

  const { error: deleteCirclesError } = await supabase
    .from('posts_circles')
    .delete()
    .eq('post_id', postId)

  if (deleteCirclesError) { contextLogger.error(deleteCirclesError, "Error clearing post circles"); throw deleteCirclesError }

  if (circleIds.length > 0) {
    const { error: circlesError } = await supabase
      .from('posts_circles')
      .insert(circleIds.map((circleId) => ({ post_id: postId, circle_id: circleId })))

    if (circlesError) { contextLogger.error(circlesError, "Error linking post circles"); throw circlesError }
  }

  contextLogger.info("Post updated")

  const nowVisible = await getVisibleUserIds(babyId, circleIds, user?.id)
  const newlyVisible = nowVisible.filter((id) => !previouslyVisible.has(id))
  if (newlyVisible.length > 0) {
    const t = await getTranslations('pushNotifications')
    await notifyUsers(babyId, 'new_post', {
      title: t('newPost.title'),
      body: caption || t('newPost.bodyFallback'),
      url: `/baby/${babyId}/feed?postId=${postId}`,
    }, newlyVisible)
  }

  revalidatePath(`/baby/${babyId}/feed`)
  revalidatePath(`/baby/${babyId}/albums`)
}

export async function attachPostPhotos(
  postId: string,
  babyId: string,
  files: { filename: string; mimeType: string; thumbnailFilename?: string }[]
) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: attachPostPhotos.name, postId, babyId })

  await assertCanModifyPost(postId, babyId)

  // Filenames come back from /api/upload as a single path segment; anything
  // else would let the row point outside this post's folder.
  if (files.some(({ filename, thumbnailFilename }) => hasUnsafePathSegment(thumbnailFilename === undefined ? [filename] : [filename, thumbnailFilename]))) {
    contextLogger.warn("Rejected unsafe filename")
    throw await actionError('invalidFilename')
  }
  if (files.some(({ mimeType }) => !ALLOWED_IMAGE_CONTENT_TYPES.has(mimeType) && !ALLOWED_VIDEO_CONTENT_TYPES.has(mimeType))) {
    throw await actionError('invalidFileType')
  }

  // The post may already have photos (added from the edit modal, or a retry):
  // new ones go after them, and files attached by an earlier call whose
  // response was lost are skipped.
  const { data: existing, error: existingError } = await supabase
    .from('post_photos')
    .select('storage_path, position')
    .eq('post_id', postId)

  if (existingError) { contextLogger.error(existingError, "Error fetching current post photos"); throw existingError }

  const existingPaths = new Set(existing.map((photo) => photo.storage_path))
  const nextPosition = existing.reduce((next, photo) => Math.max(next, photo.position + 1), 0)

  const photoRows = files
    .map(({ filename, mimeType, thumbnailFilename }) => ({
      post_id: postId,
      storage_path: `posts/${postId}/${filename}`,
      thumbnail_path: thumbnailFilename ? `posts/${postId}/thumbnails/${thumbnailFilename}` : null,
      mime_type: mimeType,
    }))
    .filter((row) => !existingPaths.has(row.storage_path))
    .map((row, index) => ({ ...row, position: nextPosition + index }))

  if (photoRows.length === 0) return

  const { error } = await supabase.from('post_photos').insert(photoRows)

  if (error) { contextLogger.error(error, "Error attaching post photos"); throw error }

  contextLogger.info({ count: photoRows.length }, "Post photos attached")

  // Mirror onto the Photos page (see .claude/plans/post-story-photos-to-photo-page.md)
  // — shares the same storage objects just inserted above, no re-upload.
  await bestEffort(contextLogger, "Error mirroring post photos to Photos page", () =>
    linkPostPhotos(postId, babyId, photoRows.map(({ storage_path, thumbnail_path, mime_type }) => ({
      storagePath: storage_path,
      thumbnailPath: thumbnail_path,
      mimeType: mime_type,
    })))
  )

  revalidatePath(`/baby/${babyId}/feed`)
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

// Non-admins get an aliased inner embed on posts_circles so the circle filter
// runs in SQL, before any limit (same trick as getPostActivityBeyond). The
// plain posts_circles embed stays unfiltered so rows keep all their circles.
function selectPosts(supabase: Awaited<ReturnType<typeof createClient>>, isAdmin: boolean, circleIds: string[]) {
  return isAdmin
    ? supabase.from('posts').select('*, posts_circles (circle_id), post_photos (id, storage_path, thumbnail_path, mime_type, position)')
    : supabase
        .from('posts')
        .select('*, posts_circles (circle_id), post_photos (id, storage_path, thumbnail_path, mime_type, position), visible:posts_circles!inner(circle_id)')
        .in('visible.circle_id', circleIds)
}

async function toPostWithDetails(row: {
  baby_id: string
  posts_circles: { circle_id: string }[]
  post_photos: Pick<Tables<'post_photos'>, 'id' | 'storage_path' | 'thumbnail_path' | 'mime_type' | 'position'>[]
  [key: string]: unknown
}): Promise<PostWithDetails> {
  // `visible` is the SQL-side filter alias, not data for callers.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { posts_circles, post_photos, visible: _visible, ...post } = row
  const sortedPhotos = [...post_photos].sort((a, b) => a.position - b.position)
  const photos = sortedPhotos.map((photo) => ({
    ...photo,
    url: `/api/storage/${row.baby_id}/${photo.storage_path.split('/').map(encodeURIComponent).join('/')}`,
    thumbnailUrl: photo.thumbnail_path
      ? `/api/storage/${row.baby_id}/${photo.thumbnail_path.split('/').map(encodeURIComponent).join('/')}`
      : null,
  }))

  return {
    ...(post as Tables<'posts'>),
    circle_ids: posts_circles.map((pc) => pc.circle_id),
    photos,
    comments: [],
    reactions: { breakdown: [], myEmoji: null },
    poll: null,
    views: { count: 0, names: [] },
  }
}

// Fills in comments/reactions/poll/views for a batch of posts in one query
// per data type instead of one per post — the initial useEffect-per-post-
// card fan-out was the main source of request/DB load on a busy feed page.
async function attachInteractionData(babyId: string, posts: PostWithDetails[]): Promise<PostWithDetails[]> {
  if (posts.length === 0) return posts

  const postIds = posts.map((post) => post.id)
  const [comments, reactions, polls, views] = await Promise.all([
    getCommentsForPosts(postIds, babyId),
    getReactionsForPosts(postIds, babyId),
    getPollsForPosts(postIds, babyId),
    getPostViewsForPosts(posts.map((post) => ({ id: post.id, created_by: post.created_by })), babyId),
  ])

  return posts.map((post) => ({
    ...post,
    comments: comments[post.id] ?? [],
    reactions: reactions[post.id] ?? { breakdown: [], myEmoji: null },
    poll: polls[post.id] ?? null,
    views: views[post.id] ?? { count: 0, names: [] },
  }))
}

// Cursor values are interpolated into a PostgREST .or() filter string, so only
// well-formed values are accepted: commas or parentheses would otherwise inject
// extra filter clauses. posts.taken_at is a `date` column (plain YYYY-MM-DD),
// created_at is a timestamptz (ISO-8601 with an offset).
const CURSOR_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const CURSOR_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/

function isCursorDate(value: unknown): value is string {
  return typeof value === 'string' && CURSOR_DATE_RE.test(value) && Number.isFinite(Date.parse(value))
}

function isCursorTimestamp(value: unknown): value is string {
  return typeof value === 'string' && CURSOR_TIMESTAMP_RE.test(value) && Number.isFinite(Date.parse(value))
}

export async function getPosts(
  babyId: string,
  { limit, before }: { limit: number; before?: { takenAt: string; createdAt: string } }
): Promise<PostWithDetails[]> {
  const contextLogger = logger.child({ function: getPosts.name, babyId, limit, before })
  const { supabase, isAdmin, userCircleIds } = await withVisibility(babyId)

  const safeLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 10, 1), 50)

  if (before && !(isCursorDate(before.takenAt) && isCursorTimestamp(before.createdAt))) {
    contextLogger.warn("Rejected malformed getPosts cursor")
    return []
  }

  const circleIds = [...userCircleIds]
  // No circle = admin-only posts, so a non-admin outside every circle sees nothing.
  if (!isAdmin && circleIds.length === 0) return []

  let query = selectPosts(supabase, isAdmin, circleIds)
    .eq('baby_id', babyId)
    .order('taken_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(safeLimit)

  // The original strings go into the filter unchanged: re-serialising with
  // toISOString() would drop microseconds and break the created_at tie-break.
  if (before) {
    query = query.or(
      `taken_at.lt.${before.takenAt},and(taken_at.eq.${before.takenAt},created_at.lt.${before.createdAt})`
    )
  }

  const { data, error } = await query

  if (error) { contextLogger.error(error, "Error fetching posts"); return [] }

  const visibleRows = data.filter(
    (row) => isAdmin || row.posts_circles.some((pc: { circle_id: string }) => userCircleIds.has(pc.circle_id))
  )
  const visible = await attachInteractionData(babyId, await Promise.all(visibleRows.map(toPostWithDetails)))

  contextLogger.debug({ count: visible.length }, "Posts received")

  return visible
}

// Used to deep-link a notification straight to the post it concerns, even
// when that post isn't on the feed's first page. Returns null (not an
// error) when the post is missing/deleted or not visible to the caller, so
// callers can silently fall back to the normal feed.
export async function getPostById(postId: string, babyId: string): Promise<PostWithDetails | null> {
  const contextLogger = logger.child({ function: getPostById.name, postId, babyId })
  const { supabase, isAdmin, userCircleIds } = await withVisibility(babyId)

  const { data, error } = await supabase
    .from('posts')
    .select('*, posts_circles (circle_id), post_photos (id, storage_path, thumbnail_path, mime_type, position)')
    .eq('id', postId)
    .eq('baby_id', babyId)
    .maybeSingle()

  if (error) { contextLogger.error(error, "Error fetching post by id"); return null }
  if (!data) return null

  const visible = isAdmin || data.posts_circles.some((pc: { circle_id: string }) => userCircleIds.has(pc.circle_id))
  if (!visible) return null

  const [withDetails] = await attachInteractionData(babyId, [await toPostWithDetails(data)])
  return withDetails
}

export async function getPostsForRange(babyId: string, from: string, to: string): Promise<PostWithDetails[]> {
  const contextLogger = logger.child({ function: getPostsForRange.name, babyId, from, to })
  const { supabase, isAdmin, userCircleIds } = await withVisibility(babyId)

  const circleIds = [...userCircleIds]
  if (!isAdmin && circleIds.length === 0) return []

  const { data, error } = await selectPosts(supabase, isAdmin, circleIds)
    .eq('baby_id', babyId)
    .gte('taken_at', from)
    .lte('taken_at', to)

  if (error) { contextLogger.error(error, "Error fetching posts for range"); return [] }

  const visibleRows = data.filter(
    (row) => isAdmin || row.posts_circles.some((pc: { circle_id: string }) => userCircleIds.has(pc.circle_id))
  )
  const visible = await attachInteractionData(babyId, await Promise.all(visibleRows.map(toPostWithDetails)))

  contextLogger.debug({ count: visible.length }, "Posts for range received")

  return visible
}

export async function getPostActivityBeyond(babyId: string, from: string, to: string): Promise<{ hasBefore: boolean; hasAfter: boolean }> {
  const contextLogger = logger.child({ function: getPostActivityBeyond.name, babyId, from, to })
  const { supabase, isAdmin, userCircleIds } = await withVisibility(babyId)
  const circleIds = [...userCircleIds]

  // No circle = admin-only posts, so a non-admin outside every circle sees nothing.
  if (!isAdmin && circleIds.length === 0) return { hasBefore: false, hasAfter: false }

  // Existence check: stop at the first visible post instead of loading them all.
  // For non-admins the visibility filter runs in SQL via an inner join on
  // posts_circles, so limit(1) can't land on a hidden post.
  const hasVisiblePost = async (side: 'before' | 'after') => {
    const base = isAdmin
      ? supabase.from('posts').select('id')
      : supabase.from('posts').select('id, visible:posts_circles!inner(circle_id)').in('visible.circle_id', circleIds)
    const scoped = base.eq('baby_id', babyId)
    const { data, error } = await (side === 'before' ? scoped.lt('taken_at', from) : scoped.gt('taken_at', to)).limit(1)
    if (error) { contextLogger.error(error, `Error checking ${side === 'before' ? 'earlier' : 'later'} posts`); return false }
    return data.length > 0
  }

  const [hasBefore, hasAfter] = await Promise.all([hasVisiblePost('before'), hasVisiblePost('after')])
  return { hasBefore, hasAfter }
}

export async function deletePost(postId: string, babyId: string) {
  const supabase = await createClient()
  const contextLogger = logger.child({ function: deletePost.name, postId, babyId })

  // Before touching storage, not just before the baby-scoped row delete.
  await assertCanModifyPost(postId, babyId)

  const { data: photos, error: photosError } = await supabase
    .from('post_photos')
    .select('storage_path, thumbnail_path')
    .eq('post_id', postId)

  if (photosError) { contextLogger.error(photosError, "Error fetching post photos before delete"); throw photosError }

  if (photos.length > 0) {
    const paths = photos.flatMap((p) => p.thumbnail_path ? [p.storage_path, p.thumbnail_path] : [p.storage_path])
    await removeStorageObjects(babyId, paths)
  }

  const { error } = await supabase
    .from('posts')
    .delete()
    .eq('id', postId)
    .eq('baby_id', babyId)

  if (error) { contextLogger.error(error, "Error deleting post"); throw error }

  contextLogger.info("Post deleted")

  revalidatePath(`/baby/${babyId}/feed`)
  revalidatePath(`/baby/${babyId}/albums`)
}
