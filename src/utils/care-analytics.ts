import { CARE_ANALYTICS_MAX_DAYS, FEED_KINDS } from '@utils/care-events'
import {
  anyZoneDayWindow,
  entryZone,
  overlapMs,
  parseZonedDateTime,
  shiftDay,
  todayInZone,
  zonedDayBounds,
  zonedDayBoundsCached,
  type DayBounds,
  type TimedEvent,
} from '@utils/care-time'

// Pure, client-safe aggregation of care events into per-day and per-range
// stats for the Suivi analytics page. No server imports, plain JSON out.
//
// Counting rules (they must match the Suivi day page, see computeDayTotals):
// - A "day" is the local calendar day in each entry's own zone (23/25h on DST days), so a
//   Paris night stays a Paris night when the family travels. "Today" is the viewer's.
//   Durations and feed gaps stay real elapsed time (UTC instants).
// - Feeds and bottles count on the day they STARTED.
// - Sleep is clamped to each day (overlapMs), so a 22:00-06:00 sleep adds to
//   two days, exactly like the Suivi summary tile. A running timer counts up
//   to `now`; an entry with no end counts for 0.
// - Day sleep = the part of a day's sleep inside [07:00, 19:00); night sleep
//   is the rest of that same calendar day, so day + night = sleepMs.
// - A nap is a sleep that STARTS inside [07:00, 19:00).
// - The longest stretch of a day is the full (unclamped) length of the longest
//   sleep that started on it: 21:00-05:00 is one 8h stretch on the start day.
// - Feed intervals are start-to-start gaps between consecutive feeds (any
//   kind) across the whole span, attributed to the day of the later feed.
//   Gaps over MAX_FEED_GAP_MS are dropped (probably forgotten entries).
// - Diapers count on the day they started on. A "both" counts once in wet and
//   once in dirty, and once in the total. A diaper never marks a day as logged
//   for sleep and feeds (that would make it a zero day in their averages); diaper
//   averages use their own pool of days with at least one diaper.
// - Pumping and reflux follow the same rule as diapers: they count on the day they started,
//   never mark a day as logged for sleep and feeds, and pumping is never a feed (the parent's
//   expressed milk, not the baby's intake).
// - A day with no entry started on it is "not logged", not zero: it is left
//   out of every average. Today is partial and left out of averages too.

export const DAY_START_HOUR = 7
export const NIGHT_START_HOUR = 19
export const MAX_FEED_GAP_MS = 8 * 60 * 60 * 1000
export const MIN_COMPARISON_DAYS = 3
export const TIMELINE_MAX_DAYS = 31

export const ANALYTICS_RANGES = ['7d', '30d', '90d', 'all'] as const
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number]

const RANGE_DAYS: Record<Exclude<AnalyticsRange, 'all'>, number> = { '7d': 7, '30d': 30, '90d': 90 }

export function parseRangeParam(value: string | string[] | undefined): AnalyticsRange {
  return typeof value === 'string' && (ANALYTICS_RANGES as readonly string[]).includes(value) ? (value as AnalyticsRange) : '7d'
}

export type RangeBounds = {
  from: string
  to: string
  // Previous period of equal length, for the trend. Null for "all".
  prevFrom: string | null
  prevTo: string | null
}

// `firstDay` is the local day of the first entry ever (null when none).
export function rangeBounds(range: AnalyticsRange, today: string, firstDay: string | null): RangeBounds {
  if (range === 'all') {
    const earliest = shiftDay(today, -(CARE_ANALYTICS_MAX_DAYS - 1))
    const first = firstDay && firstDay > earliest ? firstDay : firstDay ? earliest : today
    return { from: first > today ? today : first, to: today, prevFrom: null, prevTo: null }
  }
  const days = RANGE_DAYS[range]
  const from = shiftDay(today, -(days - 1))
  return { from, to: today, prevFrom: shiftDay(from, -days), prevTo: shiftDay(from, -1) }
}

export type AnalyticsRow = TimedEvent & {
  breast_side: 'left' | 'right' | 'both' | null
  amount_ml: number | null
  pee: boolean | null
  poop: boolean | null
  reflux_severity: 'small' | 'medium' | 'large' | null
}

export type DayStats = {
  day: string
  // Something started on this day. False means "not logged", never zero.
  logged: boolean
  // Today: still running, left out of averages.
  partial: boolean
  sleepMs: number
  daySleepMs: number
  nightSleepMs: number
  napCount: number
  longestStretchMs: number
  feedCount: number
  breastfeedCount: number
  bottleCount: number
  bottleMl: number
  bottleWithAmount: number
  // Diapers started on this day (separate from `logged`, which is about sleep and feeds).
  diaperCount: number
  wetCount: number
  dirtyCount: number
  // Pumping sessions and reflux episodes started on this day (same "not part of logged" rule as diapers).
  pumpCount: number
  pumpMl: number
  pumpWithAmount: number
  refluxCount: number
  // Reflux split by severity; episodes without one only show in refluxCount.
  refluxSmall: number
  refluxMedium: number
  refluxLarge: number
  medianIntervalMs: number | null
  longestIntervalMs: number | null
  // The kept start-to-start gaps behind the two values above, so weekly buckets can take a real median.
  intervalsMs: number[]
}

export type RangeSummary = {
  totalDays: number
  // Complete days with entries: the ones the averages are taken over.
  loggedDays: number
  // Complete days with any entry, diapers included: what the "averages over N days" note counts.
  entryDays: number
  avgSleepMs: number | null
  avgDaySleepMs: number | null
  avgNightSleepMs: number | null
  avgNapCount: number | null
  avgLongestStretchMs: number | null
  avgFeedCount: number | null
  avgBottleMl: number | null
  medianIntervalMs: number | null
  longestIntervalMs: number | null
  intervalCount: number
  hasSleep: boolean
  hasBreastfeed: boolean
  hasBottle: boolean
  hasDiaper: boolean
  // Complete days with at least one diaper: the days the diaper averages are taken over.
  diaperLoggedDays: number
  avgWetCount: number | null
  avgDirtyCount: number | null
  hasPumping: boolean
  // Complete days with at least one pumping session: the days the pumping averages are taken over.
  avgPumpCount: number | null
  avgPumpMl: number | null
  hasReflux: boolean
  avgRefluxCount: number | null
  feedTotal: number
  sides: { left: number; both: number; right: number }
  avgBreastfeedMs: number | null
  bottleTotal: number
  bottleWithAmount: number
  bottleMlTotal: number
  avgMlPerBottle: number | null
}

export type TimelineSleep = { startMin: number; endMin: number; ongoing: boolean; continuesBefore: boolean; continuesAfter: boolean }
export type TimelineDiaper = { startMin: number }
export type TimelinePump = { startMin: number }
export type TimelineReflux = { startMin: number }
export type TimelineFeed = { kind: 'breastfeed' | 'bottle'; startMin: number; endMin: number | null }

export type TimelineDay = {
  day: string
  logged: boolean
  partial: boolean
  // Elapsed minutes in the local day (1380/1440/1500 on DST days) and where
  // 07:00 and 19:00 fall, so the shading stays right on a DST day.
  dayMin: number
  dayWindowStartMin: number
  dayWindowEndMin: number
  sleeps: TimelineSleep[]
  feeds: TimelineFeed[]
  diapers: TimelineDiaper[]
  pumps: TimelinePump[]
  refluxes: TimelineReflux[]
  sleepMs: number
  feedCount: number
  bottleCount: number
  diaperCount: number
  pumpCount: number
  refluxCount: number
}

export type TrackerAnalytics = {
  from: string
  to: string
  today: string
  days: DayStats[]
  summary: RangeSummary
  // Null when there is no previous period or it has too few logged days.
  previousSummary: RangeSummary | null
  // Same, for the diaper tile: needs enough previous days with a diaper, whatever else was logged.
  previousDiaperSummary: RangeSummary | null
  // Newest first, at most TIMELINE_MAX_DAYS.
  timeline: TimelineDay[]
}

export type ComputeOptions = {
  from: string
  to: string
  prevFrom: string | null
  tz: string
  now: Date
}

const FEED_SET = new Set<string>(FEED_KINDS)

// Any entry started on the day, whatever the kind: what makes a day worth showing.
export function hasEntries(s: DayStats): boolean {
  return s.logged || s.diaperCount > 0 || s.pumpCount > 0 || s.refluxCount > 0
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function average(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}

function eventEndMs(e: TimedEvent, now: Date): number | null {
  if (e.ongoing) return now.getTime()
  return e.ended_at ? new Date(e.ended_at).getTime() : null
}

export function computeTrackerAnalytics(rows: AnalyticsRow[], opts: ComputeOptions): TrackerAnalytics {
  const { from, to, prevFrom, tz, now } = opts
  const today = todayInZone(tz, now)
  const spanFrom = prevFrom ?? from

  // Every day of the span (previous period + current). Each entry is judged against these
  // days in its own zone; only the history timeline's row geometry uses the viewer's zone
  // (`dayBounds`), so a row keeps one shape whatever zone its entries came from.
  const dayKeys: string[] = []
  for (let d = spanFrom; d <= to; d = shiftDay(d, 1)) dayKeys.push(d)
  const dayIndex = new Map(dayKeys.map((day, i) => [day, i]))
  const dayStarts = [...dayKeys, shiftDay(to, 1)].map((day) => zonedDayBounds(day, tz).start)
  const dayBounds = dayKeys.map((_, i) => ({ start: dayStarts[i], end: dayStarts[i + 1] }))
  // Per-(day, zone) caches: one entry is looked up many times, and the zones are few.
  const boundsCache = new Map<string, DayBounds>()
  const windowsCache = new Map<string, DayBounds>()
  const ownBounds = (day: string, zone: string) => zonedDayBoundsCached(day, zone, boundsCache)
  const ownWindow = (day: string, zone: string): DayBounds => {
    const key = `${day}|${zone}`
    let w = windowsCache.get(key)
    if (!w) {
      w = {
        start: parseZonedDateTime(`${day}T${String(DAY_START_HOUR).padStart(2, '0')}:00`, zone),
        end: parseZonedDateTime(`${day}T${String(NIGHT_START_HOUR).padStart(2, '0')}:00`, zone),
      }
      windowsCache.set(key, w)
    }
    return w
  }

  const stats: DayStats[] = dayKeys.map((day) => ({
    day,
    logged: false,
    partial: day === today,
    sleepMs: 0,
    daySleepMs: 0,
    nightSleepMs: 0,
    napCount: 0,
    longestStretchMs: 0,
    feedCount: 0,
    breastfeedCount: 0,
    bottleCount: 0,
    bottleMl: 0,
    bottleWithAmount: 0,
    diaperCount: 0,
    wetCount: 0,
    dirtyCount: 0,
    pumpCount: 0,
    pumpMl: 0,
    pumpWithAmount: 0,
    refluxCount: 0,
    refluxSmall: 0,
    refluxMedium: 0,
    refluxLarge: 0,
    medianIntervalMs: null,
    longestIntervalMs: null,
    intervalsMs: [],
  }))
  const windows = dayKeys.map((day) => ({
    start: parseZonedDateTime(`${day}T${String(DAY_START_HOUR).padStart(2, '0')}:00`, tz),
    end: parseZonedDateTime(`${day}T${String(NIGHT_START_HOUR).padStart(2, '0')}:00`, tz),
  }))

  const sorted = [...rows].sort((a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime())
  const gapsByDay: number[][] = dayKeys.map(() => [])
  const sidesByDay = dayKeys.map(() => ({ left: 0, both: 0, right: 0 }))
  const breastMsByDay = dayKeys.map(() => ({ ms: 0, n: 0 }))
  let prevFeedMs: number | null = null

  for (const e of sorted) {
    const startMs = new Date(e.started_at).getTime()
    const zone = entryZone(e)
    const startDay = todayInZone(zone, new Date(startMs))
    // Started after the span (the fetch window is wider than any one zone's days): nothing to count.
    if (startDay > to) continue
    const startIdx = dayIndex.get(startDay) ?? -1
    const startsInSpan = startIdx >= 0

    if (e.kind === 'sleep') {
      const end = eventEndMs(e, now)
      // Walk every day the sleep touches in its own zone, including span days it reaches
      // when it began in the look-back before the span.
      for (let i = Math.max(startIdx, 0); i < dayKeys.length; i++) {
        if (ownBounds(dayKeys[i], zone).start.getTime() >= (end ?? startMs + 1)) break
        const s = stats[i]
        const total = overlapMs(e, ownBounds(dayKeys[i], zone), now)
        if (total === 0) continue
        const inDay = overlapMs(e, ownWindow(dayKeys[i], zone), now)
        s.sleepMs += total
        s.daySleepMs += inDay
        s.nightSleepMs += total - inDay
      }
      if (startsInSpan) {
        const s = stats[startIdx]
        s.logged = true
        s.longestStretchMs = Math.max(s.longestStretchMs, end === null ? 0 : Math.max(0, end - startMs))
        const w = ownWindow(dayKeys[startIdx], zone)
        if (startMs >= w.start.getTime() && startMs < w.end.getTime()) s.napCount++
      }
      continue
    }

    if (!startsInSpan) continue
    // Before `s.logged = true`: a diaper-only day must not read as a zero sleep or feed day.
    if (e.kind === 'diaper') {
      const d = stats[startIdx]
      d.diaperCount++
      if (e.pee) d.wetCount++
      if (e.poop) d.dirtyCount++
      continue
    }
    // Same: pumping and reflux are not sleep or feeds, so they can't make a zero day.
    if (e.kind === 'pumping') {
      const d = stats[startIdx]
      d.pumpCount++
      if (e.amount_ml != null) { d.pumpWithAmount++; d.pumpMl += e.amount_ml }
      continue
    }
    if (e.kind === 'reflux') {
      const d = stats[startIdx]
      d.refluxCount++
      if (e.reflux_severity === 'small') d.refluxSmall++
      else if (e.reflux_severity === 'medium') d.refluxMedium++
      else if (e.reflux_severity === 'large') d.refluxLarge++
      continue
    }
    const s = stats[startIdx]
    s.logged = true
    if (!FEED_SET.has(e.kind)) continue

    s.feedCount++
    if (prevFeedMs !== null && startMs - prevFeedMs <= MAX_FEED_GAP_MS) gapsByDay[startIdx].push(startMs - prevFeedMs)
    prevFeedMs = startMs

    if (e.kind === 'bottle') {
      s.bottleCount++
      if (e.amount_ml != null) { s.bottleWithAmount++; s.bottleMl += e.amount_ml }
    } else {
      s.breastfeedCount++
      if (e.breast_side) sidesByDay[startIdx][e.breast_side]++
      const end = eventEndMs(e, now)
      if (end !== null && !e.ongoing) { breastMsByDay[startIdx].ms += Math.max(0, end - startMs); breastMsByDay[startIdx].n++ }
    }
  }

  stats.forEach((s, i) => {
    s.intervalsMs = gapsByDay[i]
    s.medianIntervalMs = median(gapsByDay[i])
    s.longestIntervalMs = gapsByDay[i].length ? Math.max(...gapsByDay[i]) : null
  })

  const summarize = (fromIdx: number, toIdx: number): RangeSummary => {
    const slice = stats.slice(fromIdx, toIdx + 1)
    const complete = slice.filter((s) => s.logged && !s.partial)
    const diaperDays = slice.filter((s) => s.diaperCount > 0 && !s.partial)
    const pumpDays = slice.filter((s) => s.pumpCount > 0 && !s.partial)
    const refluxDays = slice.filter((s) => s.refluxCount > 0 && !s.partial)
    const gaps = gapsByDay.slice(fromIdx, toIdx + 1).flat()
    // Totals cover every day shown (today included): they describe what was
    // logged; only the per-day averages skip today.
    const sides = sidesByDay.slice(fromIdx, toIdx + 1).reduce(
      (acc, d) => ({ left: acc.left + d.left, both: acc.both + d.both, right: acc.right + d.right }),
      { left: 0, both: 0, right: 0 },
    )
    const breast = breastMsByDay.slice(fromIdx, toIdx + 1).reduce((acc, d) => ({ ms: acc.ms + d.ms, n: acc.n + d.n }), { ms: 0, n: 0 })
    const bottleTotal = slice.reduce((a, s) => a + s.bottleCount, 0)
    const bottleWithAmount = slice.reduce((a, s) => a + s.bottleWithAmount, 0)
    const bottleMlTotal = slice.reduce((a, s) => a + s.bottleMl, 0)
    return {
      totalDays: slice.length,
      loggedDays: complete.length,
      entryDays: slice.filter((s) => hasEntries(s) && !s.partial).length,
      avgSleepMs: average(complete.map((s) => s.sleepMs)),
      avgDaySleepMs: average(complete.map((s) => s.daySleepMs)),
      avgNightSleepMs: average(complete.map((s) => s.nightSleepMs)),
      avgNapCount: average(complete.map((s) => s.napCount)),
      avgLongestStretchMs: average(complete.map((s) => s.longestStretchMs)),
      avgFeedCount: average(complete.map((s) => s.feedCount)),
      avgBottleMl: average(complete.map((s) => s.bottleMl)),
      medianIntervalMs: median(gaps),
      longestIntervalMs: gaps.length ? Math.max(...gaps) : null,
      intervalCount: gaps.length,
      hasSleep: slice.some((s) => s.sleepMs > 0),
      hasBreastfeed: slice.some((s) => s.breastfeedCount > 0),
      hasBottle: slice.some((s) => s.bottleCount > 0),
      hasDiaper: slice.some((s) => s.diaperCount > 0),
      diaperLoggedDays: diaperDays.length,
      avgWetCount: average(diaperDays.map((s) => s.wetCount)),
      avgDirtyCount: average(diaperDays.map((s) => s.dirtyCount)),
      hasPumping: slice.some((s) => s.pumpCount > 0),
      avgPumpCount: average(pumpDays.map((s) => s.pumpCount)),
      avgPumpMl: average(pumpDays.map((s) => s.pumpMl)),
      hasReflux: slice.some((s) => s.refluxCount > 0),
      avgRefluxCount: average(refluxDays.map((s) => s.refluxCount)),
      feedTotal: slice.reduce((a, s) => a + s.feedCount, 0),
      sides,
      avgBreastfeedMs: breast.n ? breast.ms / breast.n : null,
      bottleTotal,
      bottleWithAmount,
      bottleMlTotal,
      avgMlPerBottle: bottleWithAmount ? bottleMlTotal / bottleWithAmount : null,
    }
  }

  const curStart = dayKeys.indexOf(from)
  const curEnd = dayKeys.length - 1
  const summary = summarize(curStart, curEnd)
  let previousSummary: RangeSummary | null = null
  let previousDiaperSummary: RangeSummary | null = null
  if (prevFrom && curStart > 0) {
    const prev = summarize(0, curStart - 1)
    if (prev.loggedDays >= MIN_COMPARISON_DAYS) previousSummary = prev
    if (prev.diaperLoggedDays >= MIN_COMPARISON_DAYS) previousDiaperSummary = prev
  }

  // Timeline: newest first, capped.
  const timeline: TimelineDay[] = []
  for (let i = curEnd; i >= curStart && timeline.length < TIMELINE_MAX_DAYS; i--) {
    const b = dayBounds[i]
    const dayMin = Math.round((b.end.getTime() - b.start.getTime()) / 60_000)
    // Rows are sorted by real start, so nothing from here on can belong to this day in any zone.
    const guardEnd = anyZoneDayWindow(dayKeys[i]).end.getTime()
    const sleeps: TimelineSleep[] = []
    const feeds: TimelineFeed[] = []
    const diapers: TimelineDiaper[] = []
    const pumps: TimelinePump[] = []
    const refluxes: TimelineReflux[] = []
    for (const e of sorted) {
      const startMs = new Date(e.started_at).getTime()
      if (startMs >= guardEnd) break
      // The entry's own day and minutes since its own midnight, clamped to the row's length.
      const own = ownBounds(dayKeys[i], entryZone(e))
      const oStart = own.start.getTime()
      const oEnd = own.end.getTime()
      const toMin = (ms: number) => Math.min(dayMin, Math.max(0, Math.round((ms - oStart) / 60_000)))
      const end = eventEndMs(e, now)
      if (e.kind === 'sleep') {
        if (end === null || end <= oStart || startMs >= oEnd) continue
        sleeps.push({
          startMin: toMin(Math.max(startMs, oStart)),
          endMin: toMin(Math.min(end, oEnd)),
          ongoing: e.ongoing,
          continuesBefore: startMs < oStart,
          continuesAfter: end > oEnd,
        })
      } else if (startMs >= oStart && startMs < oEnd && e.kind === 'diaper') {
        diapers.push({ startMin: toMin(startMs) })
      } else if (startMs >= oStart && startMs < oEnd && e.kind === 'pumping') {
        pumps.push({ startMin: toMin(startMs) })
      } else if (startMs >= oStart && startMs < oEnd && e.kind === 'reflux') {
        refluxes.push({ startMin: toMin(startMs) })
      } else if (startMs >= oStart && startMs < oEnd && (e.kind === 'breastfeed' || e.kind === 'bottle')) {
        feeds.push({ kind: e.kind, startMin: toMin(startMs), endMin: e.kind === 'breastfeed' && end !== null ? toMin(Math.min(end, oEnd)) : null })
      }
    }
    const s = stats[i]
    timeline.push({
      day: s.day,
      // A diaper-, pumping- or reflux-only day still has something to show in the history.
      logged: hasEntries(s),
      partial: s.partial,
      dayMin,
      dayWindowStartMin: Math.round((windows[i].start.getTime() - b.start.getTime()) / 60_000),
      dayWindowEndMin: Math.round((windows[i].end.getTime() - b.start.getTime()) / 60_000),
      sleeps,
      feeds,
      diapers,
      pumps,
      refluxes,
      sleepMs: s.sleepMs,
      feedCount: s.feedCount,
      bottleCount: s.bottleCount,
      diaperCount: s.diaperCount,
      pumpCount: s.pumpCount,
      refluxCount: s.refluxCount,
    })
  }

  return { from, to, today, days: stats.slice(curStart), summary, previousSummary, previousDiaperSummary, timeline }
}
