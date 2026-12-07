'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { logger } from '@/utils/logger'
import { Tables } from '@utils/supabase/database.types'
import { PostWithDetails, getPosts } from '@utils/actions/posts'
import { StoryGroup } from '@utils/actions/stories'
import { HighlightWithStories } from '@utils/actions/story_highlights'
import { Button } from '@/components/ui/button'
import { BookOpen, Loader2, Plus } from 'lucide-react'
import PostCard from './_components/post_card'
import CreatePostModal from './_components/create_post_modal'
import StoryTray from './_components/story_tray'

type Circle = Tables<'circles'>

export default function FeedView({
  babyId,
  isAdmin,
  canPost,
  postableCircleIds,
  currentUserId,
  circles,
  circleMemberCounts,
  initialPosts,
  pageSize,
  initialHasMore,
  initialHighlights,
  initialStories,
  highlightPostId,
  highlightStoryId,
  aboveFeed,
}: {
  babyId: string
  isAdmin: boolean
  // Admin or contributor: sees the composers; contributors manage only their own items.
  canPost: boolean
  // Contributors may only share with these circles; null = no restriction (admins).
  postableCircleIds: string[] | null
  currentUserId: string | null
  circles: Circle[]
  circleMemberCounts: Record<string, number>
  initialPosts: PostWithDetails[]
  pageSize: number
  initialHasMore: boolean
  initialHighlights: HighlightWithStories[]
  initialStories: StoryGroup[]
  highlightPostId?: string
  highlightStoryId?: string
  // Server-rendered block (On this day) streamed in under the story tray.
  aboveFeed?: ReactNode
}) {
  const t = useTranslations('feed')
  const [posts, setPosts] = useState<PostWithDetails[]>(initialPosts)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [createOpen, setCreateOpen] = useState(false)
  const [highlightedId, setHighlightedId] = useState(highlightPostId)
  const scrolledRef = useRef(false)
  const composerCircles = postableCircleIds ? circles.filter((circle) => postableCircleIds.includes(circle.id)) : circles
  const requireCircle = postableCircleIds !== null

  // Scroll to and briefly highlight the post a notification deep-linked to.
  // Guarded to run at most once, so a later `loadMore` re-render (which also
  // changes `posts`) doesn't re-trigger the scroll.
  useEffect(() => {
    if (!highlightPostId || scrolledRef.current) return
    const el = document.getElementById(`post-${highlightPostId}`)
    if (!el) return
    scrolledRef.current = true
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' })
    const timeout = setTimeout(() => setHighlightedId(undefined), 3000)
    return () => clearTimeout(timeout)
  }, [highlightPostId, posts])

  // Re-sync when the server hands us new props, e.g. after a pull-to-refresh
  // triggers `router.refresh()`. Since this component stays mounted across
  // that refresh, `useState(initialPosts)`'s initial value alone would never
  // pick up the new data. Adjusted during render (not an effect) to avoid an
  // extra render pass — see https://react.dev/learn/you-might-not-need-an-effect.
  const [prevInitialPosts, setPrevInitialPosts] = useState(initialPosts)
  if (initialPosts !== prevInitialPosts) {
    setPrevInitialPosts(initialPosts)
    setPosts(initialPosts)
    setHasMore(initialHasMore)
  }

  const loadMore = async () => {
    if (posts.length === 0) return
    setLoadingMore(true)
    try {
      const last = posts[posts.length - 1]
      const before = { takenAt: last.taken_at, createdAt: last.created_at }
      const next = await getPosts(babyId, { limit: pageSize, before })
      setPosts((prev) => [...prev, ...next])
      setHasMore(next.length === pageSize)
    } catch (err) {
      // hasMore stays as-is so the button itself is the retry.
      logger.child({ function: 'FeedView.loadMore', babyId }).error(err, 'Error loading older posts')
      toast.error(t('loadMoreError'))
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="relative space-y-4">
      <StoryTray
        babyId={babyId}
        isAdmin={isAdmin}
        canPost={canPost}
        currentUserId={currentUserId}
        circles={composerCircles}
        requireCircle={requireCircle}
        initialHighlights={initialHighlights}
        initialStories={initialStories}
        highlightStoryId={highlightStoryId}
      />

      {aboveFeed}

      {canPost && (
        <div className="flex justify-end">
          <Button className="gap-2 rounded-2xl cursor-pointer" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>{t('newPost')}</span>
          </Button>
        </div>
      )}

      {posts.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden>
            <BookOpen className="h-5 w-5" />
          </span>
          <h2 className="font-display text-lg font-semibold text-landing-foreground">{t('empty')}</h2>
          {canPost ? (
            <Button className="mt-1 gap-2 rounded-2xl cursor-pointer" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('emptyAdminCta')}
            </Button>
          ) : (
            <p className="max-w-xs text-sm text-landing-muted">{t('emptyMemberHint')}</p>
          )}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {posts.map((post) => (
          <PostCard
            key={post.id}
            babyId={babyId}
            post={post}
            circles={circles}
            circleMemberCounts={circleMemberCounts}
            isAdmin={isAdmin}
            canPost={canPost}
            editableCircles={composerCircles}
            requireCircle={requireCircle}
            currentUserId={currentUserId}
            highlighted={post.id === highlightedId}
          />
        ))}
      </div>

      {hasMore && (
        <div className="flex justify-center pt-2">
          <Button
            variant="outline"
            className="gap-2 rounded-2xl cursor-pointer"
            onClick={loadMore}
            disabled={loadingMore}
          >
            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{t('loadMore')}</span>
          </Button>
        </div>
      )}

      {!hasMore && posts.length > 0 && (
        <div className="flex items-center gap-3 pt-2 text-xs text-landing-muted">
          <span className="h-px flex-1 bg-landing-border" aria-hidden />
          <p>{t('endOfFeed')}</p>
          <span className="h-px flex-1 bg-landing-border" aria-hidden />
        </div>
      )}

      {createOpen && (
        <CreatePostModal
          babyId={babyId}
          circles={composerCircles}
          requireCircle={requireCircle}
          circleMemberCounts={circleMemberCounts}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  )
}
