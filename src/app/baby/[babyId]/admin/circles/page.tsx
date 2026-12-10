import { getTranslations } from 'next-intl/server'
import { Eye, Users } from 'lucide-react'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getUsers } from '@/utils/actions/users'
import { getCircles, getAllCirclesAccess } from '@/utils/actions/circles'
import { getAlbums } from '@/utils/actions/albums'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import CreateCircle from '../_components/create_circle'
import RealtimeCirclesList from '../_components/display_circles'
import DisplayCircleAccess from '../_components/display_circle_access'
import { AdminSubpageHeader } from '../_components/admin_subpage_header'

export default async function AdminCirclesPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  // Before any data call: non-admins must not receive circle or member data.
  const level = await assertPageAccess(babyId, 'admin')
  const isAdmin = level === 'admin'
  const t = await getTranslations('admin')
  const [circles, circlesAccess, users, albums] = await Promise.all([
    getCircles(babyId),
    getAllCirclesAccess(babyId),
    getUsers(babyId),
    getAlbums(babyId),
  ])

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        <AdminSubpageHeader babyId={babyId} title={t('hub.circlesTitle')} />
        <div className="mt-4 space-y-6">
          <CreateCircle babyId={babyId} />

          <Card className="border-landing-border bg-landing-surface">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                <Users className="h-4.5 w-4.5 text-rose" />
                {t('circlesTitle')}
              </CardTitle>
              <CardDescription className="text-xs text-landing-muted">{t('circlesDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <RealtimeCirclesList
                babyId={babyId}
                initialCircles={circles}
                initialCirclesAccess={circlesAccess}
                users={users}
                isAdmin={isAdmin}
              />
            </CardContent>
          </Card>

          <Card className="border-landing-border bg-landing-surface">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                <Eye className="h-4.5 w-4.5 text-primary" />
                {t('groupAccessTitle')}
              </CardTitle>
              <CardDescription className="text-xs text-landing-muted">{t('groupAccessDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <DisplayCircleAccess babyId={babyId} circles={circles} albums={albums} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
