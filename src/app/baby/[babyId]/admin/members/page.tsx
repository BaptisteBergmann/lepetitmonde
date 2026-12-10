import { getTranslations } from 'next-intl/server'
import { Users } from 'lucide-react'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getUsers } from '@/utils/actions/users'
import { getMembersDevices } from '@/utils/actions/notifications'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import RealtimeUsersList from '../_components/display_users'
import { AdminSubpageHeader } from '../_components/admin_subpage_header'

export default async function AdminMembersPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  // Before any data call: non-admins must not receive member data.
  const level = await assertPageAccess(babyId, 'admin')
  const isAdmin = level === 'admin'
  const t = await getTranslations('admin')
  const [users, devicesByUser] = await Promise.all([getUsers(babyId), getMembersDevices(babyId)])

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        <AdminSubpageHeader babyId={babyId} title={t('hub.membersTitle')} />
        <div className="mt-4 space-y-6">
          <Card className="border-landing-border bg-landing-surface">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                <Users className="h-4.5 w-4.5 text-primary" />
                {t('membersTitle')}
              </CardTitle>
              <CardDescription className="text-xs text-landing-muted">{t('membersDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <RealtimeUsersList babyId={babyId} initialUsers={users} isAdmin={isAdmin} devicesByUser={devicesByUser} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
