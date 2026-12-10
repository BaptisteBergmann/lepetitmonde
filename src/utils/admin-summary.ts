// Head-only counts for the admin hub cards.
//
// Deliberately NOT a 'use server' module: it must not be callable as an endpoint.
// Every call re-checks admin rights, on top of the page's own assertPageAccess.
import 'server-only'
import { createClient } from '@utils/supabase/server'
import { assertIsAdmin } from '@utils/actions/access'
import { getPageSettings } from '@utils/actions/page_settings'
import { logger } from '@utils/logger'

export type AdminHubSummary = {
  members: number | null
  circles: number | null
  pendingInvitations: number | null
  newBugReports: number | null
  pendingPhotos: number | null
  pagesEnabled: number | null
  pagesTotal: number | null
}

export async function getAdminHubSummary(babyId: string): Promise<AdminHubSummary> {
  const contextLogger = logger.child({ function: getAdminHubSummary.name, babyId })

  const supabase = await createClient()
  await assertIsAdmin(supabase, babyId)

  // A failed count degrades to "no summary line" instead of taking the hub down.
  const countOf = (label: string, result: { count: number | null; error: unknown }) => {
    if (result.error) {
      contextLogger.error({ err: result.error, label }, 'Error counting admin hub items')
      return null
    }
    return result.count
  }

  const [members, circles, invitations, bugReports, photos, pages] = await Promise.all([
    supabase.from('baby_access').select('user_id', { count: 'exact', head: true }).eq('baby_id', babyId),
    supabase.from('circles').select('id', { count: 'exact', head: true }).eq('baby_id', babyId),
    // Same "active" rule as display_invitations.tsx statusOf.
    supabase
      .from('invitations')
      .select('id', { count: 'exact', head: true })
      .eq('baby_id', babyId)
      .is('used_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString()),
    // Same (global) scope as getBugReports: the table has no baby_id.
    supabase.from('bug_reports').select('id', { count: 'exact', head: true }).eq('status', 'new'),
    // Items members sent that wait for an admin (the table only holds pending rows).
    supabase.from('photo_submissions').select('id', { count: 'exact', head: true }).eq('baby_id', babyId),
    getPageSettings(babyId).catch((error) => {
      contextLogger.error(error, 'Error reading page settings for the admin hub')
      return null
    }),
  ])

  const manageable = pages?.filter((page) => page.manageable) ?? null

  return {
    members: countOf('members', members),
    circles: countOf('circles', circles),
    pendingInvitations: countOf('invitations', invitations),
    newBugReports: countOf('bug_reports', bugReports),
    pendingPhotos: countOf('photo_submissions', photos),
    pagesEnabled: manageable ? manageable.filter((page) => page.enabled).length : null,
    pagesTotal: manageable ? manageable.length : null,
  }
}
