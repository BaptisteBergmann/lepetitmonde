// Deliberately NOT a 'use server' module: every function takes a userId and
// trusts it, so exporting them from an action file would make each one a
// publicly callable endpoint. Only import from server code that has already
// authenticated the user.
//
// Recaps: a small stored row per period (what must not change afterwards), with the
// contents computed when a page is viewed, per viewer (see recaps-content.ts).
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getTranslations } from 'next-intl/server'
import { resolveLocale } from '@/i18n/config'
import { createAdminClient } from '@utils/supabase/admin'
import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import type { Tables } from '@utils/supabase/database.types'
import { createTtlCache } from '@utils/cache/ttl-cache'
import { getRequestTimeZone } from '@utils/care-timezone'
import { todayInZone } from '@utils/care-time'
import { hasFeature } from '@utils/plan-limits'
import { notifyUsers } from '@utils/actions/notify'
import { logger } from '@utils/logger'
import { getMemberAccess, getVisibleUserIdsWith } from '@utils/member-access'
import {
  MIN_YEAR_PHOTOS,
  dueMonths,
  dueYear,
  isFresh,
  monthPeriod,
  recapPath,
  yearPeriod,
} from '@utils/recap-periods'

export type RecapRow = Tables<'baby_recaps'>

type NewRecap = {
  kind: 'month' | 'year'
  period_start: string
  period_end: string
  month_index: number | null
}

// The yearly recap of a baby born in November would be a handful of photos.
async function yearHasEnoughPhotos(supabase: SupabaseClient, babyId: string, start: string, end: string) {
  const { count, error } = await supabase
    .from('post_photos')
    .select('id, posts!inner (baby_id, taken_at)', { count: 'exact', head: true })
    .eq('posts.baby_id', babyId)
    .gte('posts.taken_at', start)
    .lt('posts.taken_at', end)
  if (error) throw error
  return (count ?? 0) >= MIN_YEAR_PHOTOS
}

// Circles of the posts that carry a photo in the period, so only the people who will see
// at least one photo get the notification. Null when the period has no photo post.
async function photoCircleIds(supabase: SupabaseClient, babyId: string, start: string, end: string) {
  const { data, error } = await supabase
    .from('posts')
    .select('id, posts_circles (circle_id), post_photos (id)')
    .eq('baby_id', babyId)
    .gte('taken_at', start)
    .lt('taken_at', end)
    .limit(2000)
  if (error) throw error

  const withPhotos = data.filter((post) => post.post_photos.length > 0)
  if (withPhotos.length === 0) return null
  return Array.from(new Set(withPhotos.flatMap((post) => post.posts_circles.map((pc) => pc.circle_id as string))))
}

async function notifyRecap(supabase: SupabaseClient, babyId: string, row: RecapRow, babyName: string) {
  const circleIds = await photoCircleIds(supabase, babyId, row.period_start, row.period_end)
  if (!circleIds) return

  const recipients = await getVisibleUserIdsWith(supabase, babyId, circleIds)
  const t = await getTranslations({ locale: resolveLocale(), namespace: 'pushNotifications.newRecap' })
  const title = row.kind === 'year'
    ? t('yearTitle', { name: babyName, year: Number(row.period_end.slice(0, 4)) - 1 })
    : t('title', { name: babyName, count: row.month_index ?? 0 })
  await notifyUsers(babyId, 'new_recap', { title, body: t('body'), url: recapPath(babyId, row) }, recipients)
}

// Inserts the recaps that are due and don't exist yet, as the calling admin (RLS applies).
// Best effort and silent on failure: the page that triggered it must never break.
//
// Service role, one use: setting full_access on the rows just inserted, because the column
// is not granted to `authenticated` (an admin can't unlock the paywall via PostgREST). The
// update is scoped by id AND baby_id.
//
// Notifies only for rows this call really inserted (ON CONFLICT DO NOTHING returns only
// those), so concurrent visits can't double-notify. Rows made by the first run for an
// existing baby (backfill) are silent unless due within the last 7 days.
export async function ensureDueRecaps(supabase: SupabaseClient, userId: string, babyId: string, tz: string): Promise<number> {
  const contextLogger = logger.child({ function: ensureDueRecaps.name, babyId })
  try {
    if ((await getMemberAccess(supabase, userId, babyId)) !== 'admin') return 0

    const today = todayInZone(tz)
    const [profile, existing] = await Promise.all([
      supabase.from('baby_health_profiles').select('birth_date').eq('baby_id', babyId).maybeSingle(),
      supabase.from('baby_recaps').select('kind, period_start').eq('baby_id', babyId),
    ])
    if (profile.error) throw profile.error
    if (existing.error) throw existing.error

    const birth = profile.data?.birth_date ?? null
    const have = new Set(existing.data.map((row) => `${row.kind}|${row.period_start}`))

    const wanted: NewRecap[] = dueMonths(birth, today).map((n) => {
      const { start, end } = monthPeriod(birth as string, n)
      return { kind: 'month' as const, period_start: start, period_end: end, month_index: n }
    })
    const year = dueYear(today)
    if (year !== null) {
      const { start, end } = yearPeriod(year, birth)
      // Born after the year ended is impossible here, but a birth date in the future would give start >= end.
      if (start < end) wanted.push({ kind: 'year', period_start: start, period_end: end, month_index: null })
    }

    let missing = wanted.filter((row) => !have.has(`${row.kind}|${row.period_start}`))
    if (missing.length === 0) return 0

    // Only worth a database read when the yearly row is actually missing.
    const yearRow = missing.find((row) => row.kind === 'year')
    if (yearRow && !(await yearHasEnoughPhotos(supabase, babyId, yearRow.period_start, yearRow.period_end))) {
      missing = missing.filter((row) => row !== yearRow)
    }
    if (missing.length === 0) return 0

    const { data: inserted, error } = await supabase
      .from('baby_recaps')
      .upsert(
        missing.map((row) => ({ baby_id: babyId, created_by: userId, ...row })),
        { onConflict: 'baby_id,kind,period_start', ignoreDuplicates: true },
      )
      .select('*')
    if (error) throw error
    if (inserted.length === 0) return 0

    const [monthFull, yearFull] = await Promise.all([
      hasFeature(babyId, 'recap_full'),
      hasFeature(babyId, 'recap_yearly'),
    ])
    const fullFor = (row: RecapRow) => (row.kind === 'year' ? yearFull : monthFull)
    const fullIds = inserted.filter(fullFor).map((row) => row.id)
    if (fullIds.length > 0) {
      const { error: updateError } = await createAdminClient()
        .from('baby_recaps')
        .update({ full_access: true })
        .in('id', fullIds)
        .eq('baby_id', babyId)
      if (updateError) contextLogger.error(updateError, "Error setting full access on recaps")
    }

    // Billing on: only full-plan families hear about the yearly recap (the others just see the feed card).
    const toNotify = (inserted as RecapRow[]).filter((row) => isFresh(row, today) && (row.kind !== 'year' || yearFull))
    if (toNotify.length > 0) {
      const { data: baby } = await supabase.from('babies').select('baby_surname').eq('id', babyId).maybeSingle()
      const babyName = baby?.baby_surname ?? ''
      for (const row of toNotify) {
        try {
          await notifyRecap(supabase, babyId, row, babyName)
        } catch (err) {
          contextLogger.error({ err, recapId: row.id }, "Error notifying about recap")
        }
      }
    }

    contextLogger.info({ inserted: inserted.length, notified: toNotify.length }, "Recaps generated")
    return inserted.length
  } catch (err) {
    contextLogger.error(err, "Error generating recaps")
    return 0
  }
}

// An admin opens the feed or home at most a few times an hour; the check is cheap but
// there is no reason to repeat it on every navigation.
const recentChecks = createTtlCache<number>(10 * 60_000)

// Fire-and-forget entry point for the server pages, called only after they know the
// viewer is an admin (ensureDueRecaps re-checks anyway). Never throws.
export function triggerDueRecaps(babyId: string) {
  const contextLogger = logger.child({ function: triggerDueRecaps.name, babyId })
  void (async () => {
    const { data: { user } } = await getAuthUser()
    if (!user) return
    const [supabase, tz] = await Promise.all([createClient(), getRequestTimeZone()])
    await recentChecks.get(`${babyId}:${user.id}`, () => ensureDueRecaps(supabase, user.id, babyId, tz))
  })().catch((err) => contextLogger.error(err, "Error triggering recap generation"))
}
