// Deliberately NOT a 'use server' module: every function takes a userId and
// trusts it. Only import from server code that has already authenticated the user.
//
// Server side of the sleep window / typical ranges: access and plan checks, the
// narrow reads, then the pure code in care-forecast.ts / care-norms.ts.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from './logger'
import { assertTrackerAccessForUser } from './care-core'
import { assertHealthAccessForUser } from './health-core'
import { babyAgeDays } from './baby-age'
import { todayInZone } from './care-time'
import { forecastNextFeed, forecastNextNap, type FeedForecast, type ForecastRow, type NapForecast } from './care-forecast'
import { hasFeature } from './plan-limits'

// Free plan: nothing is computed and no time is sent, so there is nothing to blur client-side.
export type TrackerForecast =
  | { locked: true }
  | {
      locked: false
      // Server clock at computation time, the first-render reference for the client ticker.
      now: string
      nap: NapForecast
      feed: FeedForecast
      // Whether the viewer may open the Health page (to add a missing birth date).
      canOpenHealth: boolean
    }

// Entries last at most 24 h, so 72 h of history plus that look-back covers the algorithm's window.
const READ_WINDOW_MS = 96 * 60 * 60 * 1000
const ROW_LIMIT = 500

// Health access as a boolean, for showing a link only. A failed check hides the link.
export async function canOpenHealthForUser(supabase: SupabaseClient, userId: string, babyId: string): Promise<boolean> {
  try {
    await assertHealthAccessForUser(supabase, userId, babyId)
    return true
  } catch (err) {
    logger.child({ function: canOpenHealthForUser.name, babyId }).debug({ err: err instanceof Error ? err.message : 'unknown' }, 'No health access')
    return false
  }
}

export type BabyAge = {
  hasBirthDate: boolean
  // Null when born at term or not set.
  gestationalAgeWeeks: number | null
  // Age in days on a yyyy-MM-dd day, corrected when premature. Null without a birth date or before it.
  ageDaysOn: (day: string) => number | null
}

// Age of the baby for a member with TRACKER access. The tracker page level is enough here
// (a deliberate, approved exposure of the age band to members without Health access), but
// the birth date itself never leaves this function: callers get a lookup, not the date.
// The result is for server code; do not serialize it to the client, since gestational
// age is only meant for members with Health access.
export async function getBabyAgeForTrackerCore(supabase: SupabaseClient, userId: string, babyId: string): Promise<BabyAge> {
  const contextLogger = logger.child({ function: getBabyAgeForTrackerCore.name, babyId })
  await assertTrackerAccessForUser(supabase, userId, babyId)

  const { data, error } = await supabase
    .from('baby_health_profiles')
    .select('birth_date, gestational_age_weeks')
    .eq('baby_id', babyId)
    .maybeSingle()
  if (error) { contextLogger.error({ code: error.code, message: error.message }, 'Error fetching baby age'); throw error }

  const birthDate = data?.birth_date ?? null
  const gestationalAgeWeeks = data?.gestational_age_weeks ?? null
  return {
    hasBirthDate: birthDate !== null,
    gestationalAgeWeeks,
    ageDaysOn: (day) => babyAgeDays(birthDate, gestationalAgeWeeks, day),
  }
}

export async function getTrackerForecastCore(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  tz: string,
): Promise<TrackerForecast> {
  const contextLogger = logger.child({ function: getTrackerForecastCore.name, babyId })
  await assertTrackerAccessForUser(supabase, userId, babyId)
  if (!(await hasFeature(babyId, 'sleep_prediction'))) return { locked: true }

  const now = new Date()
  const since = new Date(now.getTime() - READ_WINDOW_MS).toISOString()
  const [rowsRes, age, canOpenHealth] = await Promise.all([
    // Newest first so the row cap can only drop the oldest entries.
    supabase
      .from('care_events')
      .select('kind, started_at, ended_at, ongoing, time_zone')
      .eq('baby_id', babyId)
      .in('kind', ['sleep', 'breastfeed', 'bottle'])
      .gte('started_at', since)
      .order('started_at', { ascending: false })
      .limit(ROW_LIMIT),
    getBabyAgeForTrackerCore(supabase, userId, babyId),
    canOpenHealthForUser(supabase, userId, babyId),
  ])
  if (rowsRes.error) { contextLogger.error(rowsRes.error, 'Error fetching forecast rows'); throw rowsRes.error }

  const rows = rowsRes.data as ForecastRow[]
  if (rows.length >= ROW_LIMIT) contextLogger.warn({ limit: ROW_LIMIT }, 'Forecast row limit reached')

  const input = { rows, now, viewerTz: tz, ageDays: age.ageDaysOn(todayInZone(tz, now)) }
  const nap = forecastNextNap(input)
  const feed = forecastNextFeed(input)
  contextLogger.debug({ nap: nap.status, napBasis: 'basis' in nap ? nap.basis : null, feed: feed.status, feedBasis: 'basis' in feed ? feed.basis : null }, 'Forecast computed')
  return { locked: false, now: now.toISOString(), nap, feed, canOpenHealth }
}

export type NormsContext = {
  age: BabyAge
  // Pro: the comparison covers the selected range. Free: yesterday only.
  full: boolean
  canOpenHealth: boolean
}

// Everything the "Typical ranges" section needs beyond the analytics rows. The plan check comes
// after the tracker access check, and the range comparison is only computed when `full`.
export async function getNormsContextCore(supabase: SupabaseClient, userId: string, babyId: string): Promise<NormsContext> {
  await assertTrackerAccessForUser(supabase, userId, babyId)
  const [age, full, canOpenHealth] = await Promise.all([
    getBabyAgeForTrackerCore(supabase, userId, babyId),
    hasFeature(babyId, 'tracker_norms_history'),
    canOpenHealthForUser(supabase, userId, babyId),
  ])
  return { age, full, canOpenHealth }
}
