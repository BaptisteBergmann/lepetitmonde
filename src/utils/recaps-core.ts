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
import { canUse } from '@utils/digest-core'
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
    .select('id, posts_circles (circle_id), post_photos (id, mime_type)')
    .eq('baby_id', babyId)
    .gte('taken_at', start)
    .lt('taken_at', end)
    .limit(2000)
  if (error) throw error

  // Videos never appear in a recap, so a post with only a video doesn't widen the audience.
  const withPhotos = data.filter((post) => post.post_photos.some((photo) => !photo.mime_type?.startsWith('video/')))
  if (withPhotos.length === 0) return null
  return Array.from(new Set(withPhotos.flatMap((post) => post.posts_circles.map((pc) => pc.circle_id as string))))
}

async function notifyRecap(supabase: SupabaseClient, babyId: string, row: RecapRow) {
  const circleIds = await photoCircleIds(supabase, babyId, row.period_start, row.period_end)
  if (!circleIds) return

  // The recap page needs the feed page, so someone without it gets no push to a 404-ish page.
  const visible = await getVisibleUserIdsWith(supabase, babyId, circleIds)
  const allowed = await Promise.all(visible.map((id) => canUse(supabase, id, babyId, 'feed')))
  const recipients = visible.filter((_, i) => allowed[i])
  // notifyUsers already prefixes the baby name for people who follow several babies.
  const t = await getTranslations({ locale: resolveLocale(), namespace: 'pushNotifications.newRecap' })
  const title = row.kind === 'year'
    ? t('yearTitle', { year: Number(row.period_end.slice(0, 4)) - 1 })
    : t('title', { count: row.month_index ?? 0 })
  await notifyUsers(babyId, 'new_recap', { title, body: t('body'), url: recapPath(babyId, row) }, recipients)
}

// Inserts the recaps that are due and don't exist yet, as the calling admin (RLS applies).
// Best effort and silent on failure: the page that triggered it must never break.
//
// Service role, two uses, both scoped by id AND baby_id: setting full_access on the rows just
// inserted (the column is not granted to `authenticated`, so an admin can't unlock the
// paywall via PostgREST), and moving the dates of a monthly recap after a birth date change.
//
// Notifies only for rows this call really inserted (a unique violation is skipped), so concurrent visits can't double-notify. Rows made by the first run for an
// existing baby (backfill) are silent unless due within the last 7 days.
export async function ensureDueRecaps(supabase: SupabaseClient, userId: string, babyId: string, tz: string): Promise<number> {
  const contextLogger = logger.child({ function: ensureDueRecaps.name, babyId })
  try {
    if ((await getMemberAccess(supabase, userId, babyId)) !== 'admin') return 0

    const today = todayInZone(tz)
    const [profile, existing] = await Promise.all([
      supabase.from('baby_health_profiles').select('birth_date').eq('baby_id', babyId).maybeSingle(),
      supabase.from('baby_recaps').select('id, kind, month_index, period_start, period_end').eq('baby_id', babyId),
    ])
    if (profile.error) throw profile.error
    if (existing.error) throw existing.error

    const birth = profile.data?.birth_date ?? null
    // A recap's identity is its month number or its year, never its dates, so a changed
    // birth date can't create a second "1 month".
    const identity = (row: { kind: string; month_index: number | null; period_end: string }) =>
      row.kind === 'year' ? `y${row.period_end}` : `m${row.month_index}`
    const have = new Set(existing.data.map(identity))

    // Birth date corrected: existing monthly rows follow the new dates, silently (no new notification).
    if (birth) {
      const drifted = existing.data.filter((row) => {
        if (row.kind !== 'month' || !row.month_index) return false
        const { start, end } = monthPeriod(birth, row.month_index)
        return start !== row.period_start || end !== row.period_end
      })
      if (drifted.length > 0) {
        // Service role: period_start/period_end are not granted to `authenticated`. Scoped by id and baby_id.
        const admin = createAdminClient()
        for (const row of drifted) {
          const { start, end } = monthPeriod(birth, row.month_index as number)
          const { error: driftError } = await admin
            .from('baby_recaps')
            .update({ period_start: start, period_end: end })
            .eq('id', row.id)
            .eq('baby_id', babyId)
          if (driftError) contextLogger.error(driftError, "Error moving recap period")
        }
      }
    }

    const wanted: NewRecap[] = dueMonths(birth, today).map((n) => {
      const { start, end } = monthPeriod(birth as string, n)
      return { kind: 'month' as const, period_start: start, period_end: end, month_index: n }
    })
    const year = dueYear(today)
    if (year !== null) {
      const { start, end } = yearPeriod(year, birth)
      if (start < end) wanted.push({ kind: 'year', period_start: start, period_end: end, month_index: null })
    }

    let missing = wanted.filter((row) => !have.has(identity(row)))
    if (missing.length === 0) return 0

    // Only worth a database read when the yearly row is actually missing.
    const yearRow = missing.find((row) => row.kind === 'year')
    if (yearRow && !(await yearHasEnoughPhotos(supabase, babyId, yearRow.period_start, yearRow.period_end))) {
      missing = missing.filter((row) => row !== yearRow)
    }
    if (missing.length === 0) return 0

    // One insert per row: the identity indexes are partial, which PostgREST can't target
    // with ON CONFLICT. A unique violation means another visit got there first: skip it,
    // so only rows really inserted here notify.
    const inserted: RecapRow[] = []
    for (const row of missing) {
      const { data, error } = await supabase
        .from('baby_recaps')
        .insert({ baby_id: babyId, created_by: userId, ...row })
        .select('*')
        .single()
      if (error) {
        if (error.code === '23505') continue
        throw error
      }
      inserted.push(data)
    }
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
      for (const row of toNotify) {
        try {
          await notifyRecap(supabase, babyId, row)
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
