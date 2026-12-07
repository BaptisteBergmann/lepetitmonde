import { isEditor } from "@/utils/roles";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Loader2, Clock } from "lucide-react";
import { getUserAccess } from "@/utils/actions/users";
import { assertPageAccess } from "@/utils/actions/page_settings";
import { getCircles, getUserCircleIds } from "@/utils/actions/circles";
import { getAnecdotes } from "@/utils/actions/anecdotes";
import { getAuthUser } from "@/utils/supabase/auth";
import { logger } from "@/utils/logger";
import AnecdotesView from "./_components/anecdotes_view";

const PAGE_SIZE = 20;

export default async function AnecdotesPage({
  params,
}: {
  params: Promise<{ babyId: string }>
}) {
  const { babyId } = await params;
  const contextLogger = logger.child({ function: AnecdotesPage.name, babyId })
  const t = await getTranslations('anecdotes')

  await assertPageAccess(babyId, 'anecdotes')

  const access = await getUserAccess(babyId)
  if (Array.isArray(access)) {
    contextLogger.warn("User without baby access attempted to view anecdotes")
    return null
  }
  const isAdmin = access.access_level === "admin"
  const canPost = isEditor(access.access_level)
  const isContributor = access.access_level === "contributor"

  return (
    <div className="overflow-hidden text-landing-foreground">
      <div className="relative mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-16 space-y-8">
        <Suspense
          fallback={
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-landing-muted">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm">{t('loading')}</p>
            </div>
          }
        >
          <AnecdotesContent babyId={babyId} isAdmin={isAdmin} canPost={canPost} isContributor={isContributor} />
        </Suspense>
      </div>
    </div>
  );
}

async function AnecdotesContent({ babyId, isAdmin, canPost, isContributor }: { babyId: string; isAdmin: boolean; canPost: boolean; isContributor: boolean }) {
  const contextLogger = logger.child({ function: AnecdotesContent.name, babyId })
  const { data: { user } } = await getAuthUser()
  if (!user) return null

  // A contributor can only share with their own effective circles.
  let postableCircleIds: string[] | null = null
  if (!isAdmin) {
    const circleIds = await getUserCircleIds(babyId, user.id)
    if (circleIds.length === 0) {
      return <PendingCircleAccessNotice />
    }
    if (isContributor) postableCircleIds = circleIds
  }

  const [circles, anecdotes] = await Promise.all([
    getCircles(babyId),
    getAnecdotes(babyId, { limit: PAGE_SIZE }),
  ])
  contextLogger.info({ anecdoteCount: anecdotes.length }, "Anecdotes content loaded")

  return (
    <AnecdotesView
      babyId={babyId}
      isAdmin={isAdmin}
      canPost={canPost}
      postableCircleIds={postableCircleIds}
      currentUserId={user.id}
      circles={circles}
      initialAnecdotes={anecdotes}
      pageSize={PAGE_SIZE}
    />
  )
}

async function PendingCircleAccessNotice() {
  const t = await getTranslations('anecdotes')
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
