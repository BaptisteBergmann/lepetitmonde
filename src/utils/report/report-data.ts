// Assembles everything the pediatrician PDF shows into one plain object. Server-only and
// read through the caller's cookie client (RLS applies): the report never sees more than the
// requester can already read in the app. Deliberately left out: care-event notes, member
// names and emails (the narrow tracker rows carry neither), and the requester's identity.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { logger } from '@utils/logger'
import { assertHealthAccessForUser, getHealthDataCore, type HealthProfile } from '@utils/health-core'
import { assertTrackerAccessForUser, getTrackerRangeCore } from '@utils/care-core'
import { listEventsCore } from '@utils/events-core'
import { computeTrackerAnalytics, hasEntries, type DayStats, type RangeSummary } from '@utils/care-analytics'
import { isoWeekStart, weekBucket, type Bucket } from '@utils/care-analytics-chart'
import { shiftDay, todayInZone } from '@utils/care-time'
import { ageInDays, ageInMonths, evaluateMeasurement, type GrowthIndicator, type GrowthSex } from '@utils/growth-who'
import { buildGrowthChart, defaultWindow, type ChartBuild, type ChartMeasurement } from '@utils/growth-chart'
import { computeVaccineStatus, type VaccineSlotStatus } from '@utils/vaccine-status'
import { babyAgeDays, isPreterm } from '@utils/baby-age'

export const REPORT_MAX_SPAN_DAYS = 366
// The weekly tracker table only appears for longer periods.
export const WEEKLY_TABLE_MIN_DAYS = 14
// Upcoming vaccines beyond this horizon collapse into an "and N later" line.
const UPCOMING_HORIZON_MONTHS = 12
const DAY_MS = 86_400_000

export function reportSpanDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1
}

export type ReportMeasurement = {
  id: string
  date: string
  ageDays: number | null
  weightG: number | null
  lengthMm: number | null
  headMm: number | null
  // Percentile labels ("P55"), null without birth date and sex or outside the WHO range.
  weightP: string | null
  lengthP: string | null
  headP: string | null
  note: string | null
  // The last measurement before the period, shown for comparison.
  previous: boolean
}

export type ReportChart = { indicator: GrowthIndicator; chart: ChartBuild }

export type ReportGivenVaccine = {
  id: string
  code: string
  label: string | null
  dose: number | null
  date: string
  note: string | null
}

export type ReportUpcomingVaccine = {
  code: string
  dose: number
  status: VaccineSlotStatus
  dueFrom: string
  dueBy: string
}

export type ReportWeek = {
  weekStart: string
  bucket: Bucket
  // Days of the week with any entry; under 7 the row is marked partial.
  entryDays: number
}

export type ReportTracker = {
  summary: RangeSummary
  // Per-day averages over the same complete logged days as summary.avgFeedCount.
  avgBreastfeedCount: number | null
  avgBottleCount: number | null
  // Episodes over the whole period, by severity (episodes without one are not split).
  refluxSeverity: { small: number; medium: number; large: number }
  hasData: boolean
  weeks: ReportWeek[] | null
}

export type ReportData = {
  babyName: string
  from: string
  to: string
  today: string
  generatedAt: Date
  tz: string
  profile: HealthProfile
  ageDays: number | null
  // Only set for a preterm baby under 24 months.
  correctedAgeDays: number | null
  measurements: ReportMeasurement[]
  charts: ReportChart[]
  canEvaluate: boolean
  givenVaccines: ReportGivenVaccine[]
  upcomingVaccines: ReportUpcomingVaccine[]
  upcomingLater: number
  overdueCount: number
  // Null: the requester has no tracker access, the section is left out.
  tracker: ReportTracker | null
}

const metric = {
  weight: (m: { weight_g: number | null }) => (m.weight_g === null ? null : m.weight_g / 1000),
  length: (m: { length_mm: number | null }) => (m.length_mm === null ? null : m.length_mm / 10),
  head: (m: { head_circumference_mm: number | null }) => (m.head_circumference_mm === null ? null : m.head_circumference_mm / 10),
}

async function hasTrackerAccess(supabase: SupabaseClient, userId: string, babyId: string): Promise<boolean> {
  try {
    await assertTrackerAccessForUser(supabase, userId, babyId)
    return true
  } catch {
    return false
  }
}

async function loadBabyName(supabase: SupabaseClient, babyId: string): Promise<string> {
  const { data } = await supabase.from('babies').select('baby_surname').eq('id', babyId).maybeSingle()
  return data?.baby_surname ?? ''
}

export async function loadReportData(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  { from, to, tz }: { from: string; to: string; tz: string },
): Promise<ReportData> {
  const contextLogger = logger.child({ function: loadReportData.name, babyId })
  const now = new Date()
  const today = todayInZone(tz, now)

  // One access check for profile, measurements and vaccinations; the tracker is optional.
  const [health, babyName, trackerAllowed] = await Promise.all([
    getHealthDataCore(supabase, userId, babyId, tz),
    loadBabyName(supabase, babyId),
    hasTrackerAccess(supabase, userId, babyId),
  ])
  const { profile } = health
  const birthDate = profile.birth_date
  const sex: GrowthSex | null = profile.sex
  const canEvaluate = !!birthDate && !!sex

  // --- Growth -------------------------------------------------------------
  const ascending = [...health.measurements].sort((a, b) => a.measured_on.localeCompare(b.measured_on) || a.created_at.localeCompare(b.created_at))
  const inPeriod = ascending.filter((m) => m.measured_on >= from && m.measured_on <= to)
  const before = ascending.filter((m) => m.measured_on < from)
  const previous = before.length ? before[before.length - 1] : null

  const evaluate = (indicator: GrowthIndicator, date: string, value: number | null) =>
    canEvaluate && value !== null ? (evaluateMeasurement(indicator, sex, birthDate, date, value)?.label ?? null) : null
  const toReportMeasurement = (m: (typeof ascending)[number], isPrevious: boolean): ReportMeasurement => ({
    id: m.id,
    date: m.measured_on,
    ageDays: birthDate ? ageInDays(birthDate, m.measured_on) : null,
    weightG: m.weight_g,
    lengthMm: m.length_mm,
    headMm: m.head_circumference_mm,
    weightP: evaluate('weight', m.measured_on, metric.weight(m)),
    lengthP: evaluate('length', m.measured_on, metric.length(m)),
    headP: evaluate('head', m.measured_on, metric.head(m)),
    note: m.note,
    previous: isPrevious,
  })
  const measurements = [...(previous ? [toReportMeasurement(previous, true)] : []), ...inPeriod.map((m) => toReportMeasurement(m, false))]

  // Charts show the whole history (like the app), on the window that fits the baby's age.
  const charts: ReportChart[] = []
  if (canEvaluate) {
    const windowMonths = defaultWindow(Math.max(0, ageInMonths(birthDate, to)))
    for (const indicator of ['weight', 'length', 'head'] as const) {
      // Up to the end of the period only: a past report must not show later points.
      const series: ChartMeasurement[] = ascending.filter((m) => m.measured_on <= to).flatMap((m) => {
        const value = metric[indicator](m)
        return value === null ? [] : [{ id: m.id, date: m.measured_on, value }]
      })
      const chart = buildGrowthChart({ indicator, sex, birthDate, measurements: series, windowMonths })
      if (chart.points.length > 0) charts.push({ indicator, chart })
    }
  }

  // --- Vaccines -----------------------------------------------------------
  const givenVaccines: ReportGivenVaccine[] = [...health.vaccinations]
    .sort((a, b) => a.given_on.localeCompare(b.given_on) || a.created_at.localeCompare(b.created_at))
    .map((v) => ({ id: v.id, code: v.vaccine_code, label: v.vaccine_label, dose: v.dose_number, date: v.given_on, note: v.note }))

  const upcomingVaccines: ReportUpcomingVaccine[] = []
  let upcomingLater = 0
  let overdueCount = 0
  if (birthDate) {
    const schedule = computeVaccineStatus(profile.vaccine_schedule, birthDate, today, health.vaccinations)
    const horizon = shiftDay(today, Math.round(UPCOMING_HORIZON_MONTHS * 30.4375))
    const pending = schedule.slots
      .filter((s) => s.status && s.status !== 'given' && !s.slot.optional && s.dueFrom && s.dueBy)
      .map((s) => ({ code: s.slot.vaccineCode, dose: s.slot.dose, status: s.status!, dueFrom: s.dueFrom!, dueBy: s.dueBy! }))
    overdueCount = pending.filter((p) => p.status === 'overdue').length
    const kept = pending.filter((p) => p.status === 'overdue' || p.status === 'missed' || p.dueFrom <= horizon)
    upcomingLater = pending.length - kept.length
    kept.sort((a, b) => {
      const rank = (p: typeof a) => (p.status === 'overdue' ? 0 : 1)
      return rank(a) - rank(b) || a.dueFrom.localeCompare(b.dueFrom)
    })
    upcomingVaccines.push(...kept)
  }

  // --- Tracker ------------------------------------------------------------
  let tracker: ReportTracker | null = null
  if (trackerAllowed) {
    const rows = await getTrackerRangeCore(supabase, userId, babyId, from, to)
    const analytics = computeTrackerAnalytics(rows, { from, to, prevFrom: null, tz, now })
    let weeks: ReportWeek[] | null = null
    if (analytics.days.length > WEEKLY_TABLE_MIN_DAYS) {
      const groups = new Map<string, DayStats[]>()
      for (const day of analytics.days) {
        const key = isoWeekStart(day.day)
        const group = groups.get(key)
        if (group) group.push(day)
        else groups.set(key, [day])
      }
      weeks = [...groups].map(([weekStart, group]) => ({
        weekStart,
        bucket: weekBucket(weekStart, group),
        entryDays: group.filter(hasEntries).length,
      }))
    }
    const complete = analytics.days.filter((d) => d.logged && !d.partial)
    const mean = (pick: (d: DayStats) => number) => (complete.length ? complete.reduce((a, d) => a + pick(d), 0) / complete.length : null)
    tracker = {
      summary: analytics.summary,
      avgBreastfeedCount: mean((d) => d.breastfeedCount),
      avgBottleCount: mean((d) => d.bottleCount),
      refluxSeverity: {
        small: analytics.days.reduce((a, d) => a + d.refluxSmall, 0),
        medium: analytics.days.reduce((a, d) => a + d.refluxMedium, 0),
        large: analytics.days.reduce((a, d) => a + d.refluxLarge, 0),
      },
      hasData: analytics.days.some(hasEntries),
      weeks,
    }
  }

  // Counts only: never values, names or the birth date.
  contextLogger.debug({ measurements: measurements.length, vaccines: givenVaccines.length, tracker: !!tracker }, 'Report data loaded')

  const ageDays = birthDate ? Math.max(0, ageInDays(birthDate, today)) : null
  const corrected = babyAgeDays(birthDate, profile.gestational_age_weeks, today)
  return {
    babyName,
    from,
    to,
    today,
    generatedAt: now,
    tz,
    profile,
    ageDays,
    correctedAgeDays: isPreterm(profile.gestational_age_weeks) && ageDays !== null && corrected !== null && corrected !== ageDays ? corrected : null,
    measurements,
    charts,
    canEvaluate,
    givenVaccines,
    upcomingVaccines,
    upcomingLater,
    overdueCount,
    tracker,
  }
}

export type ReportDefaultReason = 'visit' | 'measurement' | 'last30'

export type ReportDefaults = {
  from: string
  to: string
  maxSpanDays: number
  // Birth date: nothing to report before it. Null when unknown.
  minFrom: string | null
  hasTrackerAccess: boolean
  hasBirthDate: boolean
  hasSex: boolean
  reason: ReportDefaultReason
  // The day behind `reason` (visit or measurement date); null for last30.
  reasonDate: string | null
}

// Period the dialog opens on: since the last past `medical` calendar event the viewer can
// see, else since the last growth measurement, else the last 30 days. Clamped to the birth
// date and to REPORT_MAX_SPAN_DAYS.
export async function computeReportDefaults(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  tz: string,
): Promise<ReportDefaults> {
  await assertHealthAccessForUser(supabase, userId, babyId, { write: 'profile' })
  const today = todayInZone(tz)
  const yesterday = shiftDay(today, -1)
  const oldest = shiftDay(today, -(REPORT_MAX_SPAN_DAYS - 1))

  const [health, trackerAllowed] = await Promise.all([
    getHealthDataCore(supabase, userId, babyId, tz),
    hasTrackerAccess(supabase, userId, babyId),
  ])
  const birthDate = health.profile.birth_date

  let reason: ReportDefaultReason = 'last30'
  let reasonDate: string | null = null

  try {
    // Skipped silently when the viewer has no calendar access.
    const events = await listEventsCore(supabase, userId, babyId, { from: oldest, to: yesterday })
    const visit = events.filter((e) => e.kind === 'medical').map((e) => e.event_date).sort().pop()
    if (visit) { reason = 'visit'; reasonDate = visit }
  } catch {
    // no calendar access
  }

  if (!reasonDate) {
    const latest = health.measurements.map((m) => m.measured_on).filter((day) => day <= yesterday).sort().pop()
    if (latest) { reason = 'measurement'; reasonDate = latest }
  }

  let from = reasonDate ?? shiftDay(today, -29)
  if (birthDate && from < birthDate) from = birthDate
  if (from < oldest) from = oldest
  if (from > today) from = today

  return {
    from,
    to: today,
    maxSpanDays: REPORT_MAX_SPAN_DAYS,
    minFrom: birthDate,
    hasTrackerAccess: trackerAllowed,
    hasBirthDate: !!birthDate,
    hasSex: !!health.profile.sex,
    reason,
    reasonDate,
  }
}
