// Ownership/visibility guards for the feed's Server Actions.
//
// Deliberately NOT a 'use server' module: these take ids and return data
// about them, so exposing them as callable endpoints would turn them into
// an existence/visibility oracle. Only import from server code.
//
// Every child id (post, story, comment, poll, option, highlight, circle)
// coming from the client must be checked against `babyId` here before an
// action reads or writes it: feed tables have no RLS yet (see
// .claude/plans/rls.md), so these checks are the only protection. A missing
// item and a hidden item fail the same way so callers can't probe ids.
import 'server-only'
import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import type { Tables } from '@utils/supabase/database.types'
import { getUserAccess } from '@utils/actions/users'
import { getUserCircleIds } from '@utils/actions/circles'
import { getCircleParents } from '@utils/circle-parents'
import { sharesCircleThroughTree } from '@utils/circle-tree'
import { actionError } from '@utils/actions/errors'
import { logger } from '@utils/logger'
import { assertCirclesInBabyWith, assertPageAccessForUser } from '@utils/member-access'

export type FeedViewer = {
  userId: string
  isAdmin: boolean
  // Admin or contributor: may create content. Contributors only touch what they created.
  isEditor: boolean
  circleIds: Set<string>
}

// Same rule as withVisibility/getPosts in posts.ts: admins see everything in
// their baby; others need one of the item's circles among their effective circles
// (direct circles plus ancestors, see getUserCircleIds). No circle = admin-only.
function canSee(viewer: FeedViewer, itemCircleIds: string[]) {
  return viewer.isAdmin || itemCircleIds.some((id) => viewer.circleIds.has(id))
}

// canSee for loaders outside this file (On this day), so the rule isn't copied
// a fifth time.
export function isVisibleTo(viewer: FeedViewer, itemCircleIds: string[]) {
  return canSee(viewer, itemCircleIds)
}

export async function getFeedViewer(babyId: string): Promise<FeedViewer | null> {
  const { data: { user } } = await getAuthUser()
  if (!user) return null

  const access = await getUserAccess(babyId)
  if (Array.isArray(access)) return null

  const isAdmin = access.access_level === 'admin'
  const isEditor = access.access_level === 'admin' || access.access_level === 'contributor'
  const circleIds = new Set(await getUserCircleIds(babyId, user.id))

  return { userId: user.id, isAdmin, isEditor, circleIds }
}

export async function assertMember(babyId: string): Promise<FeedViewer> {
  const viewer = await getFeedViewer(babyId)
  if (!viewer) throw await actionError('unauthorized')
  return viewer
}

export async function assertAdmin(babyId: string): Promise<FeedViewer> {
  const viewer = await getFeedViewer(babyId)
  if (!viewer?.isAdmin) throw await actionError('unauthorized')
  return viewer
}

// Admin or contributor. Pair with assertCanModify for edits and deletes of existing items.
export async function assertEditor(babyId: string): Promise<FeedViewer> {
  const viewer = await getFeedViewer(babyId)
  if (!viewer?.isEditor) throw await actionError('unauthorized')
  // A contributor must not write on a page they can't open (admins keep their old behavior).
  if (!viewer.isAdmin) await assertPageAccessForUser(await createClient(), viewer.userId, babyId, 'feed')
  return viewer
}

// Admins modify anything; a contributor only what they created. Fails like a hidden item
// (`unauthorized`) so ids can't be probed.
export function canModify(viewer: FeedViewer, createdBy: string | null | undefined) {
  return viewer.isAdmin || (viewer.isEditor && !!createdBy && createdBy === viewer.userId)
}

export async function assertCanModify(viewer: FeedViewer, createdBy: string | null | undefined) {
  if (!canModify(viewer, createdBy)) throw await actionError('unauthorized')
}

// Contributors must share with at least one of their own effective circles, so they can
// always see what they posted and no visibility rule has to change. Admins are unrestricted.
export async function assertContributorCircles(viewer: FeedViewer, circleIds: string[]) {
  if (viewer.isAdmin) return
  if (circleIds.length === 0) throw await actionError('contributorCircleRequired')
  if (!circleIds.every((id) => viewer.circleIds.has(id))) throw await actionError('unauthorized')
}

export type VisiblePost = { id: string; created_by: string; circleIds: string[] }

export async function findVisiblePost(
  postId: string,
  babyId: string,
  viewerArg?: FeedViewer | null
): Promise<{ viewer: FeedViewer; post: VisiblePost } | null> {
  const contextLogger = logger.child({ function: 'findVisiblePost', postId, babyId })
  const viewer = viewerArg === undefined ? await getFeedViewer(babyId) : viewerArg
  if (!viewer) return null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('posts')
    .select('id, created_by, posts_circles (circle_id)')
    .eq('id', postId)
    .eq('baby_id', babyId)
    .maybeSingle()

  if (error) { contextLogger.error(error, "Error checking post visibility"); return null }
  if (!data) return null

  const circleIds = data.posts_circles.map((pc) => pc.circle_id)
  if (!canSee(viewer, circleIds)) return null

  return { viewer, post: { id: data.id, created_by: data.created_by, circleIds } }
}

export async function assertPostVisible(postId: string, babyId: string, viewer?: FeedViewer | null) {
  const found = await findVisiblePost(postId, babyId, viewer)
  if (!found) throw await actionError('unauthorized')
  return found
}

// Edit/delete gate for a post: editor, post visible, and (for contributors) own post.
export async function assertCanModifyPost(postId: string, babyId: string) {
  const viewer = await assertEditor(babyId)
  const found = await assertPostVisible(postId, babyId, viewer)
  await assertCanModify(viewer, found.post.created_by)
  return found
}

export type VisibleStory = { id: string; created_by: string | null; circleIds: string[] }

// Expired-but-unpruned stories count as not visible (pruning is lazy, in getActiveStories).
// Highlighted stories pass because their expires_at is null.
export async function findVisibleStory(
  storyId: string,
  babyId: string,
  viewerArg?: FeedViewer | null
): Promise<{ viewer: FeedViewer; story: VisibleStory } | null> {
  const contextLogger = logger.child({ function: 'findVisibleStory', storyId, babyId })
  const viewer = viewerArg === undefined ? await getFeedViewer(babyId) : viewerArg
  if (!viewer) return null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('stories')
    .select('id, created_by, stories_circles (circle_id)')
    .eq('id', storyId)
    .eq('baby_id', babyId)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .maybeSingle()

  if (error) { contextLogger.error(error, "Error checking story visibility"); return null }
  if (!data) return null

  const circleIds = data.stories_circles.map((sc) => sc.circle_id)
  if (!canSee(viewer, circleIds)) return null

  return { viewer, story: { id: data.id, created_by: data.created_by, circleIds } }
}

export async function assertStoryVisible(storyId: string, babyId: string, viewer?: FeedViewer | null) {
  const found = await findVisibleStory(storyId, babyId, viewer)
  if (!found) throw await actionError('unauthorized')
  return found
}

export async function assertCanModifyStory(storyId: string, babyId: string) {
  const viewer = await assertEditor(babyId)
  const found = await assertStoryVisible(storyId, babyId, viewer)
  await assertCanModify(viewer, found.story.created_by)
  return found
}

export async function findVisibleAnecdote(
  anecdoteId: string,
  babyId: string,
  viewerArg?: FeedViewer | null
): Promise<{ viewer: FeedViewer; anecdote: { id: string; circleIds: string[] } } | null> {
  const contextLogger = logger.child({ function: 'findVisibleAnecdote', anecdoteId, babyId })
  const viewer = viewerArg === undefined ? await getFeedViewer(babyId) : viewerArg
  if (!viewer) return null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('anecdotes')
    .select('id, anecdotes_circles (circle_id)')
    .eq('id', anecdoteId)
    .eq('baby_id', babyId)
    .maybeSingle()

  if (error) { contextLogger.error(error, "Error checking anecdote visibility"); return null }
  if (!data) return null

  const circleIds = data.anecdotes_circles.map((ac) => ac.circle_id)
  if (!canSee(viewer, circleIds)) return null

  return { viewer, anecdote: { id: data.id, circleIds } }
}

// True when an album_photos row of this baby owns the storage path and the
// viewer can see it: through its album's circles, or for an unsorted photo
// (album_id null) through the circles of the post/story it came from
// (album_photos_circles, kept after a story is gone). Two .eq() queries rather than an .or() filter
// string: camera filenames can hold commas/parentheses that break PostgREST's
// unquoted `or` syntax.
export async function canSeeAlbumPhotoPath(
  objectPath: string,
  babyId: string,
  viewer: FeedViewer
): Promise<boolean> {
  const contextLogger = logger.child({ function: 'canSeeAlbumPhotoPath', babyId })
  const supabase = await createClient()

  for (const column of ['storage_path', 'thumbnail_path'] as const) {
    const { data, error } = await supabase
      .from('album_photos')
      .select('album_id, albums (albums_circles (circle_id)), album_photos_circles (circle_id)')
      .eq('baby_id', babyId)
      .eq(column, objectPath)

    if (error) { contextLogger.error(error, "Error checking album photo visibility"); return false }

    for (const row of data) {
      if (!row.album_id) {
        if (canSee(viewer, row.album_photos_circles.map((pc) => pc.circle_id))) return true
        continue
      }
      const album = Array.isArray(row.albums) ? row.albums[0] : row.albums
      if (!album) continue
      if (canSee(viewer, album.albums_circles.map((ac) => ac.circle_id))) return true
    }
  }

  return false
}

// Visibility of a storage object for the media proxy. Admins see everything;
// others need the owning post/story/anecdote, or the album photo row (album or
// post/story circles, see canSeeAlbumPhotoPath), to be
// visible. Missing and hidden are indistinguishable to the caller.
export async function canViewStorageObject(
  babyId: string,
  segments: string[],
  viewer: FeedViewer
): Promise<boolean> {
  if (viewer.isAdmin) return true

  const [kind, ownerId] = segments
  const objectPath = segments.join('/')

  // What a member sent for review: submissions/<senderId>/<batchId>/... is the sender's own,
  // pending or not. Once an admin approves it, everyone else follows the album's visibility
  // through canSeeAlbumPhotoPath below.
  if (kind === 'submissions' && ownerId === viewer.userId) return true

  if (ownerId) {
    if (kind === 'posts' && await findVisiblePost(ownerId, babyId, viewer)) return true
    if (kind === 'stories' && await findVisibleStory(ownerId, babyId, viewer)) return true
    if (kind === 'anecdotes' && await findVisibleAnecdote(ownerId, babyId, viewer)) return true
  }

  // Post photos mirrored into a visible album, story copies under
  // photos/<babyId>/<storyId>/, and photos moved between albums.
  return canSeeAlbumPhotoPath(objectPath, babyId, viewer)
}

export type VisibleComment = Pick<Tables<'post_comments'>, 'id' | 'post_id' | 'user_id' | 'circle_ids'>

// The parent post must be visible AND the comment itself must be visible
// (admin, its author, or a circle overlap with the commenter's circles at
// the time, matched through the circle tree — same rule as getComments).
export async function assertCommentVisible(commentId: string, babyId: string, viewerArg?: FeedViewer | null) {
  const contextLogger = logger.child({ function: 'assertCommentVisible', commentId, babyId })
  const viewer = viewerArg === undefined ? await getFeedViewer(babyId) : viewerArg
  if (!viewer) throw await actionError('unauthorized')

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('post_comments')
    .select('id, post_id, user_id, circle_ids, posts!inner (baby_id, posts_circles (circle_id))')
    .eq('id', commentId)
    .eq('posts.baby_id', babyId)
    .maybeSingle()

  if (error) contextLogger.error(error, "Error checking comment visibility")
  if (error || !data) throw await actionError('unauthorized')

  const post = Array.isArray(data.posts) ? data.posts[0] : data.posts
  if (!post || post.baby_id !== babyId) throw await actionError('unauthorized')

  const postVisible = canSee(viewer, post.posts_circles.map((pc) => pc.circle_id))
  const commentVisible = viewer.isAdmin
    || data.user_id === viewer.userId
    || sharesCircleThroughTree(data.circle_ids as string[], viewer.circleIds, await getCircleParents(babyId))
  if (!postVisible || !commentVisible) throw await actionError('unauthorized')

  const comment: VisibleComment = { id: data.id, post_id: data.post_id, user_id: data.user_id, circle_ids: data.circle_ids }
  return { viewer, comment }
}

export async function assertPollVisible(pollId: string, babyId: string, viewerArg?: FeedViewer | null) {
  const contextLogger = logger.child({ function: 'assertPollVisible', pollId, babyId })
  const viewer = viewerArg === undefined ? await getFeedViewer(babyId) : viewerArg
  if (!viewer) throw await actionError('unauthorized')

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('polls')
    .select('id, post_id, posts!inner (baby_id, posts_circles (circle_id))')
    .eq('id', pollId)
    .eq('posts.baby_id', babyId)
    .maybeSingle()

  if (error) contextLogger.error(error, "Error checking poll visibility")
  if (error || !data) throw await actionError('unauthorized')

  const post = Array.isArray(data.posts) ? data.posts[0] : data.posts
  if (!post || post.baby_id !== babyId) throw await actionError('unauthorized')
  if (!canSee(viewer, post.posts_circles.map((pc) => pc.circle_id))) throw await actionError('unauthorized')

  return { viewer, poll: { id: data.id, post_id: data.post_id } }
}

export async function assertOptionInPoll(optionId: string, pollId: string) {
  const contextLogger = logger.child({ function: 'assertOptionInPoll', optionId, pollId })
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('poll_options')
    .select('id')
    .eq('id', optionId)
    .eq('poll_id', pollId)
    .maybeSingle()

  if (error) contextLogger.error(error, "Error checking poll option")
  if (error || !data) throw await actionError('unauthorized')
}

export async function assertHighlightInBaby(highlightId: string, babyId: string) {
  const contextLogger = logger.child({ function: 'assertHighlightInBaby', highlightId, babyId })
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('story_highlights')
    .select('id')
    .eq('id', highlightId)
    .eq('baby_id', babyId)
    .maybeSingle()

  if (error) contextLogger.error(error, "Error checking highlight")
  if (error || !data) throw await actionError('unauthorized')
}

export async function assertCirclesInBaby(circleIds: string[], babyId: string) {
  await assertCirclesInBabyWith(await createClient(), circleIds, babyId)
}
