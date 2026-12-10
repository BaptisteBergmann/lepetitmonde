import { getTranslations } from 'next-intl/server'
import { getAuthUser } from '@utils/supabase/auth'
import { createAdminClient } from '@utils/supabase/admin'
import { logger } from '@/utils/logger'
import { resolveLocale } from '@/i18n/config'
import { hashShareToken, isPlausibleShareToken, shareLogId } from '@utils/share-token'
import { getMemberAccess } from '@utils/member-access'
import { acquireExportSlotWithTimeout } from '@utils/export/limits'
import { buildReadme, createExportStream } from '@utils/export/zip'
import { EXPORT_MAX_DOWNLOADS } from '@utils/export/constants'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Streams the zip of the signed-in admin's data (GDPR Art. 20). Export is admin-only: the
// baby scope needs admin of that baby, the account scope covers only administered babies.
// /api is outside the proxy matcher, so the session check here is the only one. The link
// alone is not a credential:
// it must be opened by the same signed-in user who requested it. Every failure on the token
// (unknown, someone else's, expired, used up) answers the same 404.
//
// Uses the service role (tables without RLS, service-role-only Storage). Every query in
// the collectors is scoped by baby and by the session's user id, and every media path
// comes from a row that was just collected, never from the request.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  const startedAt = Date.now()

  const { data: { user } } = await getAuthUser()
  if (!user) {
    return Response.json({ error: 'Non authentifié' }, { status: 401 })
  }

  const notFound = () => Response.json({ error: 'Introuvable' }, { status: 404 })
  if (!isPlausibleShareToken(token)) return notFound()

  const admin = createAdminClient()
  const { data: row, error } = await admin
    .from('data_exports')
    .select('id, user_id, baby_id, expires_at, download_count')
    .eq('token_hash', hashShareToken(token))
    .maybeSingle()

  const contextLogger = logger.child({
    function: 'GET',
    route: '/api/export/[token]',
    exportId: row ? shareLogId(row.id) : undefined,
    userId: user.id,
    scope: row ? (row.baby_id ? 'baby' : 'account') : undefined,
  })

  if (error) {
    contextLogger.error(error, 'Error looking up export')
    return Response.json({ error: 'Erreur' }, { status: 500 })
  }
  if (!row || row.user_id !== user.id || new Date(row.expires_at).getTime() <= Date.now() || row.download_count >= EXPORT_MAX_DOWNLOADS) {
    contextLogger.warn('Rejected export download')
    return notFound()
  }

  // Export is admin-only: a baby-scoped link for a baby the user no longer administers yields nothing at all.
  if (row.baby_id) {
    let level: Awaited<ReturnType<typeof getMemberAccess>>
    try {
      level = await getMemberAccess(admin, user.id, row.baby_id)
    } catch {
      return Response.json({ error: 'Erreur' }, { status: 500 })
    }
    if (level !== 'admin') {
      contextLogger.warn('Rejected export download: not an admin of the baby')
      return notFound()
    }
  }

  const locale = resolveLocale()
  const release = await acquireExportSlotWithTimeout()
  if (!release) {
    // Busy does not consume a download, so a retry works.
    contextLogger.warn('Export rejected: no free slot')
    const tErrors = await getTranslations({ locale, namespace: 'serverErrors' })
    return Response.json({ error: tErrors('exportBusy') }, { status: 429, headers: { 'Retry-After': '120' } })
  }

  // Compare-and-set on the current count, so two simultaneous opens can't both take the last download.
  const { data: claimed, error: claimError } = await admin
    .from('data_exports')
    .update({ download_count: row.download_count + 1, last_downloaded_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('download_count', row.download_count)
    .select('id')

  if (claimError || !claimed || claimed.length === 0) {
    release()
    if (claimError) contextLogger.error(claimError, 'Error claiming export download')
    return notFound()
  }

  let babyIds: string[]
  if (row.baby_id) {
    babyIds = [row.baby_id]
  } else {
    const { data: access, error: accessError } = await admin
      .from('baby_access')
      .select('baby_id')
      .eq('user_id', user.id)
      .eq('access_level', 'admin')
      .order('created_at', { ascending: true })
    if (accessError) {
      release()
      contextLogger.error(accessError, 'Error listing babies for export')
      return Response.json({ error: 'Erreur' }, { status: 500 })
    }
    babyIds = (access ?? []).map((a) => a.baby_id as string)
    if (babyIds.length === 0) {
      release()
      contextLogger.warn('Rejected export download: not an admin of any baby')
      return notFound()
    }
  }

  const date = new Date().toISOString().slice(0, 10)
  const rootName = `lepetitmonde-export-${date}`
  const tReadme = await getTranslations({ locale, namespace: 'export.readme' })
  const readme = buildReadme(
    (key, values) => tReadme(key as never, values as never),
    { date, account: !row.baby_id },
  )

  contextLogger.info({ babies: babyIds.length }, 'Export started')

  const stream = createExportStream({
    admin,
    user: { id: user.id, email: user.email },
    babyIds,
    includeAccount: !row.baby_id,
    readme,
    rootName,
    signal: request.signal,
    log: contextLogger,
    onFinish: (stats) => {
      release()
      contextLogger.info({ ...stats, durationMs: Date.now() - startedAt }, stats.aborted ? 'Export aborted' : 'Export finished')
      if (stats.aborted || stats.failed) return
      void admin
        .from('data_exports')
        .update({ completed_at: new Date().toISOString(), bytes: stats.bytes, file_count: stats.files })
        .eq('id', row.id)
        .then(({ error: updateError }) => {
          if (updateError) contextLogger.error(updateError, 'Error recording export completion')
        })
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${rootName}.zip"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
