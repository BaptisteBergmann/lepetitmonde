import { renderToBuffer } from '@react-pdf/renderer'
import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import { logger } from '@/utils/logger'
import { assertHealthAccessForUser } from '@utils/health-core'
import { getRequestTimeZone } from '@utils/care-timezone'
import { isValidDay, shiftDay, todayInZone } from '@utils/care-time'
import { hasFeature } from '@utils/plan-limits'
import { acquireRenderSlot, reportUserLimiter } from '@utils/report-limiters'
import { loadReportData, REPORT_MAX_SPAN_DAYS, reportSpanDays } from '@utils/report/report-data'
import { createReportContext, REPORT_LANGS, REPORT_PAPERS, type ReportLang, type ReportPaper } from '@utils/report/report-i18n'
import { registerReportFonts } from '@utils/report/fonts'
import { ReportDocument } from '@utils/report/report_document'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// A render that takes longer than this is answered with 503 (the slot stays taken until it ends).
const RENDER_TIMEOUT_MS = 30_000
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The route handler is the only gate (/api is not covered by the middleware): session, admin
// access to the health page, the plan, the limits and the input are all checked here before
// any health data is read. Data is read through the user's cookie client, so RLS applies, and
// the PDF is generated on demand and streamed back, never stored.
function json(body: Record<string, string>, status: number, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', ...extra } })
}

// ASCII-only slug for the plain `filename`; the real name goes in `filename*`.
function asciiSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 40)
}

function rfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

export async function GET(request: Request, { params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  const startedAt = Date.now()
  const contextLogger = logger.child({ function: 'GET', route: '/api/report/[babyId]', babyId })

  const { data: { user } } = await getAuthUser()
  if (!user) return json({ error: 'unauthenticated' }, 401)
  const log = contextLogger.child({ userId: user.id })

  if (!ID_RE.test(babyId)) return json({ error: 'forbidden' }, 403)
  const supabase = await createClient()
  try {
    // Admin level: the report compiles health and tracker data into a portable file.
    await assertHealthAccessForUser(supabase, user.id, babyId, { write: 'profile' })
  } catch {
    log.warn('Rejected report: no admin access to the health page')
    return json({ error: 'forbidden' }, 403)
  }

  if (!(await hasFeature(babyId, 'pediatrician_pdf'))) {
    log.warn('Rejected report: plan does not include it')
    return json({ error: 'pro_required' }, 402)
  }

  const tz = await getRequestTimeZone()
  const today = todayInZone(tz)
  const search = new URL(request.url).searchParams
  const from = search.get('from') ?? ''
  const to = search.get('to') ?? ''
  const lang = search.get('lang') ?? ''
  const paper = search.get('paper') ?? 'a4'
  const validRange =
    isValidDay(from) && isValidDay(to) && from <= to && to <= today && from >= shiftDay(to, -(REPORT_MAX_SPAN_DAYS - 1)) &&
    reportSpanDays(from, to) <= REPORT_MAX_SPAN_DAYS
  if (!validRange || !(REPORT_LANGS as readonly string[]).includes(lang) || !(REPORT_PAPERS as readonly string[]).includes(paper)) {
    log.warn('Rejected report: invalid parameters')
    return json({ error: 'invalid_range' }, 400)
  }

  const release = acquireRenderSlot()
  if (!release) {
    log.warn('Rejected report: too many renders in progress')
    return json({ error: 'busy' }, 503, { 'Retry-After': '5' })
  }
  // Counted only for a request that is valid and has a slot, so a rejected one doesn't use up the quota.
  if (!reportUserLimiter.hit(user.id)) {
    release()
    log.warn('Rejected report: rate limited')
    return json({ error: 'rate_limited' }, 429, { 'Retry-After': '300' })
  }

  const work = (async () => {
    const data = await loadReportData(supabase, user.id, babyId, { from, to, tz })
    registerReportFonts()
    const ctx = await createReportContext(lang as ReportLang, paper as ReportPaper)
    const buffer = await renderToBuffer(<ReportDocument data={data} ctx={ctx} />)
    return { data, buffer }
  })()
  // The slot is held until the render really settles, even when the request gave up on it:
  // a runaway render keeps using memory and CPU.
  work.then(release, release)

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const result = await Promise.race([
      work,
      new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), RENDER_TIMEOUT_MS) }),
    ])
    if (result === 'timeout') {
      log.warn({ durationMs: Date.now() - startedAt }, 'Report render timed out')
      return json({ error: 'busy' }, 503, { 'Retry-After': '30' })
    }
    const { data, buffer } = result

    const fileName = `${data.babyName || 'report'}-${from}_${to}.pdf`
    const asciiName = `${asciiSlug(data.babyName) || 'report'}-${from}_${to}.pdf`
    // Counts and sizes only: never values, names or the birth date.
    log.info(
      { periodFrom: from, periodTo: to, lang, paper, sections: { growth: data.measurements.length, vaccines: data.givenVaccines.length, tracker: !!data.tracker }, bytes: buffer.byteLength, durationMs: Date.now() - startedAt },
      'Report generated',
    )

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(buffer.byteLength),
        'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${rfc5987(fileName)}`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Robots-Tag': 'noindex',
        Vary: 'Cookie',
      },
    })
  } catch (error) {
    log.error({ err: error instanceof Error ? { name: error.name, message: error.message } : 'unknown', durationMs: Date.now() - startedAt }, 'Error generating report')
    return json({ error: 'failed' }, 500)
  } finally {
    clearTimeout(timer)
  }
}
