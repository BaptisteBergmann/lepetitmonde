'use server'

import { createClient } from '@utils/supabase/server'
import { createAdminClient } from '@utils/supabase/admin'
import { getMemberAccess } from '@utils/member-access'
import { generateShareToken, hashShareToken, shareLogId } from '@utils/share-token'
import { sendDataExportEmail } from '@utils/email'
import { EXPORT_LINK_TTL_MS, EXPORT_MAX_DOWNLOADS, EXPORT_RATE_WINDOW_MS } from '@utils/export/constants'
import { logger } from '../logger'
import { actionError } from './errors'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ExportRequestResult =
  | { status: 'ready'; url: string; expiresAt: string }
  | { status: 'rateLimited'; nextAt: string }

// Asks for a data export of the whole account (no babyId) or of one baby. Returns a link to
// /api/export/<token>; the route re-checks the session, so the link alone grants nothing.
//
// The data_exports table is service-role only, so this action uses the admin client and
// scopes every query by the session's user id by hand. At most one request per user and
// scope per rolling 24 h: a repeat inside that window while the link is still usable rotates
// its token (only the hash is stored, so rotating is the only way to show the link again);
// otherwise the answer is the time the next request is allowed.
export async function requestExport(input: { babyId?: string } = {}): Promise<ExportRequestResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw await actionError('unauthenticated')

  const babyId = input?.babyId ?? null
  if (babyId !== null && (typeof babyId !== 'string' || !UUID_RE.test(babyId))) throw await actionError('invalidInput')

  const contextLogger = logger.child({ function: requestExport.name, userId: user.id, scope: babyId ? 'baby' : 'account' })
  const admin = createAdminClient()

  // Export is admin-only: a baby export needs admin of that baby, an account export admin
  // of at least one baby (the download route then only includes the babies they administer).
  if (babyId) {
    const level = await getMemberAccess(admin, user.id, babyId)
    if (level !== 'admin') throw await actionError('unauthorized')
  } else {
    const { data: adminOf, error: adminOfError } = await admin
      .from('baby_access')
      .select('baby_id')
      .eq('user_id', user.id)
      .eq('access_level', 'admin')
      .limit(1)
    if (adminOfError) { contextLogger.error(adminOfError, 'Error checking admin access'); throw adminOfError }
    if (!adminOf?.length) throw await actionError('unauthorized')
  }

  const token = generateShareToken()
  const link = (value: string) => `/api/export/${value}`

  // Second pass only after a unique violation: a concurrent request (double click) inserted
  // the row first, so this one answers from that row (rotate its link) instead of failing.
  for (let attempt = 0; attempt < 2; attempt++) {
    const now = Date.now()
    let query = admin
      .from('data_exports')
      .select('id, created_at, expires_at, download_count')
      .eq('user_id', user.id)
      .gt('created_at', new Date(now - EXPORT_RATE_WINDOW_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
    query = babyId ? query.eq('baby_id', babyId) : query.is('baby_id', null)

    const { data: existing, error: existingError } = await query
    if (existingError) { contextLogger.error(existingError, 'Error checking previous export'); throw existingError }

    const previous = existing?.[0]
    if (previous) {
      const stillUsable = new Date(previous.expires_at).getTime() > now && previous.download_count < EXPORT_MAX_DOWNLOADS
      if (!stillUsable) {
        return { status: 'rateLimited', nextAt: new Date(new Date(previous.created_at).getTime() + EXPORT_RATE_WINDOW_MS).toISOString() }
      }

      const { error } = await admin
        .from('data_exports')
        .update({ token_hash: hashShareToken(token) })
        .eq('id', previous.id)
        .eq('user_id', user.id)
      if (error) { contextLogger.error(error, 'Error rotating export link'); throw error }

      contextLogger.info({ exportId: shareLogId(previous.id) }, 'Export link rotated')
      return { status: 'ready', url: link(token), expiresAt: previous.expires_at }
    }

    const expiresAt = new Date(now + EXPORT_LINK_TTL_MS).toISOString()
    const { data: created, error } = await admin
      .from('data_exports')
      .insert({ user_id: user.id, baby_id: babyId, token_hash: hashShareToken(token), expires_at: expiresAt })
      .select('id')
      .single()
    if (error?.code === '23505' && attempt === 0) continue
    if (error) { contextLogger.error(error, 'Error creating export'); throw error }

    contextLogger.info({ exportId: shareLogId(created.id) }, 'Export requested')

    // Best effort: a mail failure must not block the user's own download.
    if (user.email) {
      try {
        await sendDataExportEmail(user.email)
      } catch (err) {
        contextLogger.error(err, 'Error sending export notification')
      }
    }

    return { status: 'ready', url: link(token), expiresAt }
  }

  throw await actionError('unauthorized')
}
