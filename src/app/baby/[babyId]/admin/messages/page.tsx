import { getTranslations } from 'next-intl/server'
import { Bug } from 'lucide-react'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getUsers } from '@/utils/actions/users'
import { getCircles, getAllCirclesAccess } from '@/utils/actions/circles'
import { getBugReports } from '@/utils/actions/bug_reports'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import DisplayBugReports from '../_components/display_bug_reports'
import SendBroadcastEmail from '../_components/send_broadcast_email'
import { AdminSubpageHeader } from '../_components/admin_subpage_header'

export default async function AdminMessagesPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  // Before any data call: non-admins must not receive reports, circles or member data.
  await assertPageAccess(babyId, 'admin')
  const t = await getTranslations('admin')
  const [circles, circlesAccess, users, bugReports] = await Promise.all([
    getCircles(babyId),
    getAllCirclesAccess(babyId),
    getUsers(babyId),
    getBugReports(babyId),
  ])

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        <AdminSubpageHeader babyId={babyId} title={t('hub.messagesTitle')} />
        <div className="mt-4 space-y-6">
          {/* Reports first: the hub card advertises new reports, and the broadcast form is tall and rare. */}
          <Card className="border-landing-border bg-landing-surface">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                <Bug className="h-4.5 w-4.5 text-primary" />
                {t('bugReportsTitle')}
              </CardTitle>
              <CardDescription className="text-xs text-landing-muted">{t('bugReportsDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <DisplayBugReports bugReports={bugReports} babyId={babyId} />
            </CardContent>
          </Card>

          <SendBroadcastEmail
            babyId={babyId}
            circles={circles}
            circlesAccess={circlesAccess}
            adminUserIds={users.filter((u) => u.access_level === 'admin').map((u) => u.id)}
          />
        </div>
      </div>
    </div>
  )
}
