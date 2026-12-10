import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { CircleDot, Images, Mail, MessageSquare, SlidersHorizontal, UserPlus, Users } from 'lucide-react'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getAdminHubSummary } from '@/utils/admin-summary'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/utils/utils'
import { AdminHubCard } from './_components/admin_hub_card'

export default async function AdminHubPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  // Before any data call: non-admins must not receive counts.
  await assertPageAccess(babyId, 'admin')
  const t = await getTranslations('admin')
  const summary = await getAdminHubSummary(babyId)
  const base = `/baby/${babyId}/admin`

  const count = (key: string, n: number | null) => (n === null ? null : t(key, { count: n }))

  // The one card that asks for action goes first while items wait, and keeps its normal place
  // (after Messages) otherwise.
  const photosFirst = (summary.pendingPhotos ?? 0) > 0
  const photosCard = (
    <li>
      <AdminHubCard
        href={`${base}/photos`}
        icon={<Images className="size-5" />}
        title={t('hub.photosTitle')}
        summary={count('hub.photosSummary', summary.pendingPhotos)}
        badge={summary.pendingPhotos}
      />
    </li>
  )

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-widest text-primary">{t('eyebrow')}</p>
        <h1 className="font-display text-2xl font-semibold sm:text-3xl">{t('title')}</h1>
        <p className="mt-1 hidden text-sm text-landing-muted sm:block">{t('subtitle')}</p>

        <Link
          href={`${base}/invitations`}
          className={cn(buttonVariants(), 'mt-4 min-h-11 w-full sm:w-auto')}
        >
          <UserPlus className="size-4" aria-hidden />
          {t('hub.inviteButton')}
        </Link>

        <nav aria-label={t('hub.label')}>
          <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {photosFirst && photosCard}
            <li>
              <AdminHubCard
                href={`${base}/members`}
                icon={<Users className="size-5" />}
                title={t('hub.membersTitle')}
                summary={count('hub.membersSummary', summary.members)}
              />
            </li>
            <li>
              <AdminHubCard
                href={`${base}/circles`}
                icon={<CircleDot className="size-5" />}
                title={t('hub.circlesTitle')}
                summary={count('hub.circlesSummary', summary.circles)}
              />
            </li>
            <li>
              <AdminHubCard
                href={`${base}/invitations`}
                icon={<Mail className="size-5" />}
                title={t('hub.invitationsTitle')}
                summary={count('hub.invitationsSummary', summary.pendingInvitations)}
                badge={summary.pendingInvitations}
              />
            </li>
            <li>
              <AdminHubCard
                href={`${base}/messages`}
                icon={<MessageSquare className="size-5" />}
                title={t('hub.messagesTitle')}
                summary={count('hub.messagesSummary', summary.newBugReports)}
                badge={summary.newBugReports}
              />
            </li>
            {!photosFirst && photosCard}
            <li>
              <AdminHubCard
                href={`${base}/pages`}
                icon={<SlidersHorizontal className="size-5" />}
                title={t('hub.pagesTitle')}
                summary={
                  summary.pagesEnabled === null || summary.pagesTotal === null
                    ? null
                    : t('hub.pagesSummary', { enabled: summary.pagesEnabled, total: summary.pagesTotal })
                }
              />
            </li>
          </ul>
        </nav>
      </div>
    </div>
  )
}
