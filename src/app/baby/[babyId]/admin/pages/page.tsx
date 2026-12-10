import { getTranslations } from 'next-intl/server'
import { LayoutGrid, Tag } from 'lucide-react'
import { assertPageAccess, getPageSettings } from '@/utils/actions/page_settings'
import { getAffiliateSettings } from '@/utils/affiliate-settings'
import { createClient } from '@/utils/supabase/server'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import DisplayPageSettings from '../_components/display_page_settings'
import AffiliateSettings from '../_components/affiliate_settings'
import { AdminSubpageHeader } from '../_components/admin_subpage_header'

export default async function AdminPagesPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  // Before any data call: non-admins must not read or change page settings.
  await assertPageAccess(babyId, 'admin')
  const t = await getTranslations('admin')
  const [pageSettings, affiliate] = await Promise.all([
    getPageSettings(babyId),
    createClient().then((supabase) => getAffiliateSettings(supabase, babyId)),
  ])
  // Plain objects only: this goes into DisplayPageSettings, a Client Component, and
  // ResolvedPage's `icon` (a function reference) can't cross that boundary.
  const manageablePages = pageSettings
    .filter((page) => page.manageable)
    .map((page) => ({ id: page.id, name: page.name, enabled: page.enabled, role: page.role }))

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        <AdminSubpageHeader babyId={babyId} title={t('hub.pagesTitle')} />
        <div className="mt-4 space-y-6">
          <Card className="border-landing-border bg-landing-surface">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                <LayoutGrid className="h-4.5 w-4.5 text-primary" />
                {t('pagesAccessTitle')}
              </CardTitle>
              <CardDescription className="text-xs text-landing-muted">{t('pagesAccessDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <DisplayPageSettings babyId={babyId} pages={manageablePages} />
            </CardContent>
          </Card>

          {affiliate?.flagOn && (
            <Card className="border-landing-border bg-landing-surface">
              <CardHeader className="pb-3">
                <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                  <Tag className="h-4.5 w-4.5 text-primary" />
                  {t('affiliate.title')}
                </CardTitle>
                <CardDescription className="text-xs text-landing-muted">{t('affiliate.description')}</CardDescription>
              </CardHeader>
              <CardContent className="px-0 pb-2">
                <AffiliateSettings babyId={babyId} enabled={affiliate.familyEnabled} />
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
