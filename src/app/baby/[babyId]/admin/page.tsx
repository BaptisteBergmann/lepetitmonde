import { getTranslations } from "next-intl/server";
import { sendInvite, getInvitations } from "@utils/actions/invite";
import CreateCircle from "./_components/create_circle";
import RealtimeCirclesList from "./_components/display_circles";
import { getCircles, getAllCirclesAccess } from "@utils/actions/circles";
import { getAlbums } from "@utils/actions/albums";
import DisplayCircleAccess from "./_components/display_circle_access";
import CreateInvite from "./_components/create_invite";
import SendBroadcastEmail from "./_components/send_broadcast_email";
import RealtimeUsersList from "./_components/display_users";
import InvitationsList from "./_components/display_invitations";
import { getUsers, getUserAccess } from "@/utils/actions/users";
import { getMembersDevices } from "@/utils/actions/notifications";
import { getBugReports } from "@/utils/actions/bug_reports";
import { getPageSettings, assertPageAccess } from "@/utils/actions/page_settings";
import DisplayBugReports from "./_components/display_bug_reports";
import DisplayPageSettings from "./_components/display_page_settings";
import AffiliateSettings from "./_components/affiliate_settings";
import { getAffiliateSettings } from "@/utils/affiliate-settings";
import { createClient } from "@/utils/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Users, UserPlus, Mail, ShieldCheck, Bug, LayoutGrid, Eye, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default async function InviteForm({
  params,
}: {
  params: Promise<{ babyId: string }>
}) {
  const { babyId } = await params;
  // Before any data call: non-members and viewers must not receive member or circle data.
  await assertPageAccess(babyId, 'admin');
  const t = await getTranslations('admin');
  const access = await getUserAccess(babyId);
  const isAdmin = !Array.isArray(access) && access?.access_level === "admin";
  const users = await getUsers(babyId);
  const circles = await getCircles(babyId);
  const circlesAccess = await getAllCirclesAccess(babyId);
  const devicesByUser = isAdmin ? await getMembersDevices(babyId) : {};
  const bugReports = isAdmin ? await getBugReports(babyId) : [];
  const albums = isAdmin ? await getAlbums(babyId) : [];
  // Plain objects only — this is passed into DisplayPageSettings, a Client
  // Component, and ResolvedPage's `icon` (a function reference) can't cross
  // that boundary. See the note on NavPage in _header/types.ts.
  // Only read for admins: the card is hidden when the server flag is off.
  const affiliate = isAdmin ? await getAffiliateSettings(await createClient(), babyId) : null;
  const manageablePages = isAdmin
    ? (await getPageSettings(babyId))
      .filter((page) => page.manageable)
      .map((page) => ({ id: page.id, name: page.name, enabled: page.enabled, role: page.role }))
    : [];

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-16 space-y-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left Column: Forms and Invites (5 cols) */}
          <div className="space-y-6 lg:col-span-5">
            {isAdmin && (
              <>
                {/* Form: Invite by Email */}
                <Card className="border-landing-border bg-landing-surface">
                  <CardHeader className="pb-3">
                    <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                      <UserPlus className="h-4.5 w-4.5 text-primary" />
                      {t('inviteByEmailTitle')}
                    </CardTitle>
                    <CardDescription className="text-xs text-landing-muted">
                      {t('inviteByEmailDescription')}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form action={sendInvite} className="space-y-3.5">
                      <input type="hidden" name="babyId" value={babyId} />
                      <div className="flex flex-col gap-1.5">
                        <Input
                          name="email"
                          type="email"
                          autoComplete="off"
                          placeholder={t('invitePlaceholder')}
                          required
                          className="w-full bg-input/40"
                        />
                      </div>
                      <Button type="submit" className="w-full rounded-2xl cursor-pointer gap-2">
                        <Mail className="h-4 w-4" />
                        <span>{t('sendInvite')}</span>
                      </Button>
                    </form>
                  </CardContent>
                </Card>

                {/* Card: Shareable Link */}
                <CreateInvite babyId={babyId} />

                {/* Form: Broadcast email */}
                <SendBroadcastEmail
                  babyId={babyId}
                  circles={circles}
                  circlesAccess={circlesAccess}
                  adminUserIds={users.filter((u) => u.access_level === 'admin').map((u) => u.id)}
                />

                {/* Form: Create Circle */}
                <CreateCircle babyId={babyId} />
              </>
            )}
          </div>

          {/* Right Column: Lists of Members and Circles (7 cols) */}
          <div className="space-y-6 lg:col-span-7">
            {/* Members List Card */}
            <Card className="border-landing-border bg-landing-surface">
              <CardHeader className="pb-3">
                <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                  <Users className="h-4.5 w-4.5 text-primary" />
                  {t('membersTitle')}
                </CardTitle>
                <CardDescription className="text-xs text-landing-muted">
                  {t('membersDescription')}
                </CardDescription>
              </CardHeader>
              <CardContent className="px-0 pb-2">
                <RealtimeUsersList
                  babyId={babyId}
                  initialUsers={users}
                  isAdmin={isAdmin}
                  devicesByUser={devicesByUser}
                />
              </CardContent>
            </Card>

            {/* Circles List Card */}
            <Card className="border-landing-border bg-landing-surface">
              <CardHeader className="pb-3">
                <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                  <Users className="h-4.5 w-4.5 text-rose" />
                  {t('circlesTitle')}
                </CardTitle>
                <CardDescription className="text-xs text-landing-muted">
                  {t('circlesDescription')}
                </CardDescription>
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

            {/* Group Access Card (admin only) */}
            {isAdmin && (
              <Card className="border-landing-border bg-landing-surface">
                <CardHeader className="pb-3">
                  <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                    <Eye className="h-4.5 w-4.5 text-primary" />
                    {t('groupAccessTitle')}
                  </CardTitle>
                  <CardDescription className="text-xs text-landing-muted">
                    {t('groupAccessDescription')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-2">
                  <DisplayCircleAccess babyId={babyId} circles={circles} albums={albums} />
                </CardContent>
              </Card>
            )}

            {/* Invitations List Card (admin only) */}
            {isAdmin && (
              <Card className="border-landing-border bg-landing-surface">
                <CardHeader className="pb-3">
                  <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                    <ShieldCheck className="h-4.5 w-4.5 text-primary" />
                    {t('invitationLinksTitle')}
                  </CardTitle>
                  <CardDescription className="text-xs text-landing-muted">
                    {t('invitationLinksDescription')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-2">
                  <InvitationsList babyId={babyId} invitations={await getInvitations(babyId)} />
                </CardContent>
              </Card>
            )}

            {/* Bug Reports List Card (admin only) */}
            {isAdmin && (
              <Card className="border-landing-border bg-landing-surface">
                <CardHeader className="pb-3">
                  <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                    <Bug className="h-4.5 w-4.5 text-primary" />
                    {t('bugReportsTitle')}
                  </CardTitle>
                  <CardDescription className="text-xs text-landing-muted">
                    {t('bugReportsDescription')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-2">
                  <DisplayBugReports bugReports={bugReports} babyId={babyId} />
                </CardContent>
              </Card>
            )}

            {/* Pages & accès Card (admin only) */}
            {isAdmin && (
              <Card className="border-landing-border bg-landing-surface">
                <CardHeader className="pb-3">
                  <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                    <LayoutGrid className="h-4.5 w-4.5 text-primary" />
                    {t('pagesAccessTitle')}
                  </CardTitle>
                  <CardDescription className="text-xs text-landing-muted">
                    {t('pagesAccessDescription')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-2">
                  <DisplayPageSettings babyId={babyId} pages={manageablePages} />
                </CardContent>
              </Card>
            )}

            {/* Partner links opt-out (admin only, SaaS only) */}
            {isAdmin && affiliate?.flagOn && (
              <Card className="border-landing-border bg-landing-surface">
                <CardHeader className="pb-3">
                  <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
                    <Tag className="h-4.5 w-4.5 text-primary" />
                    {t('affiliate.title')}
                  </CardTitle>
                  <CardDescription className="text-xs text-landing-muted">
                    {t('affiliate.description')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-2">
                  <AffiliateSettings babyId={babyId} enabled={affiliate.familyEnabled} />
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
