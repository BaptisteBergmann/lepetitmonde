import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Clock } from "lucide-react";
import { getUserAccess } from "@/utils/actions/users";
import { assertPageAccess } from "@/utils/actions/page_settings";
import { getCircles, getCircleMemberCounts, getUserCircleIds } from "@/utils/actions/circles";
import { getPosts, getPostById } from "@/utils/actions/posts";
import { getActiveStories } from "@/utils/actions/stories";
import { getHighlights } from "@/utils/actions/story_highlights";
import { getAuthUser } from "@/utils/supabase/auth";
import { logger } from "@/utils/logger";
import { withTiming } from "@/utils/timing";
import FeedView from "./feed_view";
import FeedSkeleton from "./_components/feed_skeleton";
import { OnThisDaySection } from "./_components/on_this_day_section";
import { RecapSection } from "./_components/recap_section";
import { isEditor } from "@/utils/roles";
import { triggerDueRecaps } from "@/utils/recaps-core";

const PAGE_SIZE = 10;

export default async function FeedPage({
  params,
  searchParams,
}: {
  params: Promise<{ babyId: string }>
  searchParams: Promise<{ postId?: string; storyId?: string }>
}) {
  const { babyId } = await params;
  const { postId, storyId } = await searchParams;
  const contextLogger = logger.child({ function: FeedPage.name, babyId })
  const t = await getTranslations('feed')
  const tCommon = await getTranslations('common')

  await assertPageAccess(babyId, 'feed')

  const access = await getUserAccess(babyId)
  if (Array.isArray(access)) {
    contextLogger.warn("User without baby access attempted to view feed")
    return null
  }
  const isAdmin = access.access_level === "admin"
  // Admin or contributor: sees the composers. Contributors only manage their own items.
  const canPost = isEditor(access.access_level)
  const isContributor = access.access_level === "contributor"
  // Recaps have no scheduler: the first admin visit after a month birthday creates them.
  // Fire-and-forget, only after the membership check (same idea as pruneExpiredStories).
  if (isAdmin) triggerDueRecaps(babyId)

  return (
    <div className="overflow-hidden text-landing-foreground">
      <div className="relative mx-auto max-w-2xl px-4 pt-5 pb-10 sm:px-6 sm:pt-8 sm:pb-16 space-y-8">
        {/* sr-only: the story tray is this page's visual header. */}
        <h1 className="sr-only">{t('title')}</h1>
        <Suspense
          fallback={<FeedSkeleton label={tCommon('loading')} />}
        >
          <FeedContent babyId={babyId} isAdmin={isAdmin} canPost={canPost} isContributor={isContributor} highlightPostId={postId} highlightStoryId={storyId} />
        </Suspense>
      </div>
    </div>
  );
}

async function FeedContent({ babyId, isAdmin, canPost, isContributor, highlightPostId, highlightStoryId }: { babyId: string; isAdmin: boolean; canPost: boolean; isContributor: boolean; highlightPostId?: string; highlightStoryId?: string }) {
  const contextLogger = logger.child({ function: FeedContent.name, babyId })
  const { data: { user } } = await getAuthUser()
  if (!user) return null

  // A contributor can only share with their own effective circles (see assertContributorCircles).
  let postableCircleIds: string[] | null = null
  if (!isAdmin) {
    const circleIds = await getUserCircleIds(babyId, user.id)
    if (circleIds.length === 0) {
      return <PendingCircleAccessNotice />
    }
    if (isContributor) postableCircleIds = circleIds
  }

  const { result: [circles, circleMemberCounts, posts, highlights, stories, targetPost], durationMs } = await withTiming(() => Promise.all([
    getCircles(babyId),
    getCircleMemberCounts(babyId),
    getPosts(babyId, { limit: PAGE_SIZE }),
    getHighlights(babyId),
    getActiveStories(babyId),
    highlightPostId ? getPostById(highlightPostId, babyId) : Promise.resolve(null),
  ]))

  // If the deep-linked post isn't already on the first page, prepend it so
  // it's in the DOM to scroll to — but keep `hasMore` derived from the
  // original page size, not the prepended length (see feed_view.tsx).
  const initialHasMore = posts.length === PAGE_SIZE
  const initialPosts = targetPost && !posts.some((post) => post.id === targetPost.id)
    ? [targetPost, ...posts]
    : posts

  contextLogger.info({ durationMs, postCount: initialPosts.length, highlightPostId }, "Feed content loaded")

  return (
    <FeedView
      babyId={babyId}
      isAdmin={isAdmin}
      canPost={canPost}
      postableCircleIds={postableCircleIds}
      currentUserId={user.id}
      circles={circles}
      circleMemberCounts={circleMemberCounts}
      initialPosts={initialPosts}
      pageSize={PAGE_SIZE}
      initialHasMore={initialHasMore}
      initialHighlights={highlights}
      initialStories={stories}
      highlightPostId={targetPost ? targetPost.id : undefined}
      highlightStoryId={highlightStoryId}
      aboveFeed={
        <>
          <Suspense fallback={null}>
            <RecapSection babyId={babyId} />
          </Suspense>
          <Suspense fallback={null}>
            <OnThisDaySection babyId={babyId} />
          </Suspense>
        </>
      }
    />
  )
}

async function PendingCircleAccessNotice() {
  const t = await getTranslations('feed')
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Clock className="h-5 w-5" />
      </span>
      <p className="max-w-xs text-sm text-landing-muted">
        {t('pendingAccess')}
      </p>
    </div>
  )
}
