import { getTranslations } from 'next-intl/server'
import { ShieldCheck, UserPlus } from 'lucide-react'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getInvitations } from '@/utils/actions/invite'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import InviteByEmailForm from '../_components/invite_by_email_form'
import CreateInvite from '../_components/create_invite'
import InvitationsList from '../_components/display_invitations'
import { AdminSubpageHeader } from '../_components/admin_subpage_header'

export default async function AdminInvitationsPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  // Before any data call: non-admins must not receive invitation data.
  await assertPageAccess(babyId, 'admin')
  const t = await getTranslations('admin')
  const invitations = await getInvitations(babyId)

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        <AdminSubpageHeader babyId={babyId} title={t('hub.invitationsTitle')} />
        <div className="mt-4 space-y-6">
          <Card className="border-landing-border bg-landing-surface">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                <UserPlus className="h-4.5 w-4.5 text-primary" />
                {t('inviteByEmailTitle')}
              </CardTitle>
              <CardDescription className="text-xs text-landing-muted">{t('inviteByEmailDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
              <InviteByEmailForm babyId={babyId} />
            </CardContent>
          </Card>

          <CreateInvite babyId={babyId} />

          <Card className="border-landing-border bg-landing-surface">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                <ShieldCheck className="h-4.5 w-4.5 text-primary" />
                {t('invitationLinksTitle')}
              </CardTitle>
              <CardDescription className="text-xs text-landing-muted">{t('invitationLinksDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <InvitationsList babyId={babyId} invitations={invitations} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
