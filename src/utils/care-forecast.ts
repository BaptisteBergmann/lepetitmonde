// Next nap / next feed estimates. Pure and client-safe, no I/O: the server read in
// care-forecast-core.ts feeds it the last few days of entries.
//
// The answer is always a WINDOW, never one minute, and an estimate of "when is it
// likely", not advice. It blends the baby's own recent rhythm with the reference
// values of their age band (care-norms.ts), trusting the baby's data more as it
// accumulates. See .claude/plans/sleep-window.md for the reasoning.
import { FEED_KINDS, type CareKind } from '@utils/care-events'
import { entryZone, zoneParts } from '@utils/care-time'
import { DAY_START_HOUR, MAX_FEED_GAP_MS, NIGHT_START_HOUR } from '@utils/care-analytics'
import { bandForAge, midpoint } from '@utils/care-norms'

// Narrow rows: no notes, no author (same idea as CareAnalyticsRow).
export type ForecastRow = {
  kind: CareKind
  started_at: string
  ended_at: string | null
  ongoing: boolean
  time_zone: string
}

// How the window was built, so the UI can say "from the last few days" vs "from age".
export type ForecastBasis = 'personal' | 'blended' | 'age'

export type ForecastEstimate = { status: 'estimate'; from: string; to: string; basis: ForecastBasis }
export type NapForecast = ForecastEstimate | { status: 'sleeping' | 'night' | 'not_enough_data' | 'no_age' }
export type FeedForecast = ForecastEstimate | { status: 'feeding' | 'not_enough_data' | 'no_age' }

export type ForecastInput = {
  rows: readonly ForecastRow[]
  now: Date
  // Where the parent is: decides "is it night now". Past rows are classified in their own zone.
  viewerTz: string
  // Corrected for a premature baby, null without a birth date.
  ageDays: number | null
}

const MIN = 60_000
const HOUR = 60 * MIN
const LOOKBACK_MS = 72 * HOUR
// Entries older than this say nothing about "what comes next".
const ANCHOR_MAX_AGE_MS = 24 * HOUR
// A breastfeed followed by a top-up bottle is one feed.
const FEED_MERGE_MS = 30 * MIN
// Samples needed before the baby's own numbers can be used on their own or per period.
const MIN_SAMPLES = 3
// Samples at which the baby's data fully replaces the age reference.
const FULL_TRUST_SAMPLES = 6
const NAP_HALF_WIDTH_MS = 10 * MIN
const FEED_HALF_WIDTH_MS = 15 * MIN
const AGE_ONLY_EXTRA_MS = 5 * MIN
// A wake window above this almost surely hides a forgotten log.
const MAX_WAKE_MS = 8 * HOUR
const MIN_WAKE_MS = 10 * MIN

function isDaytime(date: Date, tz: string): boolean {
  const { hour } = zoneParts(date, tz)
  return hour >= DAY_START_HOUR && hour < NIGHT_START_HOUR
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// Weight of the baby's own data: 0 with no samples, 1 from FULL_TRUST_SAMPLES on.
export function personalWeight(samples: number): number {
  return Math.min(1, Math.max(0, samples) / FULL_TRUST_SAMPLES)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

type Target = { ms: number; basis: ForecastBasis } | 'no_age' | 'not_enough_data'

// Shared blend. `reference` is the age band's typical value (null when the band has none),
// `bounds` the sanity clamp around it. Without a reference only the baby's own data counts,
// and only from MIN_SAMPLES.
function blendTarget(
  samples: readonly number[],
  reference: number | null,
  bounds: readonly [number, number] | null,
  hasAge: boolean,
): Target {
  const personal = median(samples)
  if (reference === null || bounds === null) {
    if (personal === null || samples.length < MIN_SAMPLES) return hasAge ? 'not_enough_data' : 'no_age'
    return { ms: personal, basis: 'personal' }
  }
  const w = personal === null ? 0 : personalWeight(samples.length)
  const target = w * (personal ?? 0) + (1 - w) * reference
  const basis: ForecastBasis = w === 0 ? 'age' : w >= 1 ? 'personal' : 'blended'
  return { ms: clamp(target, bounds[0], bounds[1]), basis }
}

function estimate(anchor: number, target: { ms: number; basis: ForecastBasis }, halfWidth: number): ForecastEstimate {
  const half = target.basis === 'age' ? halfWidth + AGE_ONLY_EXTRA_MS : halfWidth
  return {
    status: 'estimate',
    from: new Date(anchor + target.ms - half).toISOString(),
    to: new Date(anchor + target.ms + half).toISOString(),
    basis: target.basis,
  }
}

type Sleep = { start: number; end: number; zone: string }

function endedSleeps(rows: readonly ForecastRow[], now: Date): Sleep[] {
  const since = now.getTime() - LOOKBACK_MS
  const out: Sleep[] = []
  for (const row of rows) {
    if (row.kind !== 'sleep' || row.ongoing || !row.ended_at) continue
    const end = Date.parse(row.ended_at)
    const start = Date.parse(row.started_at)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end < since) continue
    out.push({ start, end, zone: entryZone(row) })
  }
  return out.sort((a, b) => a.start - b.start)
}

export function forecastNextNap(input: ForecastInput): NapForecast {
  const { rows, now, viewerTz, ageDays } = input
  if (rows.some((row) => row.kind === 'sleep' && row.ongoing)) return { status: 'sleeping' }
  if (!isDaytime(now, viewerTz)) return { status: 'night' }

  const sleeps = endedSleeps(rows, now)
  const last = sleeps.length ? sleeps.reduce((a, b) => (b.end > a.end ? b : a)) : null
  if (!last || now.getTime() - last.end > ANCHOR_MAX_AGE_MS) return { status: 'not_enough_data' }

  const band = bandForAge(ageDays)
  const wake = band?.wakeMinutes ?? null

  // Awake time before each sleep that started in daytime, measured from the sleep before it.
  const samples: number[] = []
  for (let i = 1; i < sleeps.length; i++) {
    const gap = sleeps[i].start - sleeps[i - 1].end
    if (gap < MIN_WAKE_MS || gap > MAX_WAKE_MS) continue
    if (!isDaytime(new Date(sleeps[i].start), sleeps[i].zone)) continue
    if (wake && (gap < 0.5 * wake[0] * MIN || gap > 2 * wake[1] * MIN)) continue
    samples.push(gap)
  }

  const target = blendTarget(
    samples,
    wake ? midpoint(wake) * MIN : null,
    wake ? [wake[0] * MIN * 0.75, wake[1] * MIN * 1.25] : null,
    ageDays !== null,
  )
  if (target === 'no_age' || target === 'not_enough_data') return { status: target }
  return estimate(last.end, target, NAP_HALF_WIDTH_MS)
}

type Feed = { start: number; zone: string }

// Feeds (breast + bottle) with starts within FEED_MERGE_MS of the previous one folded into one.
export function mergeFeeds(rows: readonly ForecastRow[], now: Date): Feed[] {
  const since = now.getTime() - LOOKBACK_MS
  const starts: Feed[] = []
  for (const row of rows) {
    if (row.ongoing || !(FEED_KINDS as readonly string[]).includes(row.kind)) continue
    const start = Date.parse(row.started_at)
    if (!Number.isFinite(start) || start < since) continue
    starts.push({ start, zone: entryZone(row) })
  }
  starts.sort((a, b) => a.start - b.start)

  const merged: Feed[] = []
  let previousRaw = -Infinity
  for (const feed of starts) {
    if (feed.start - previousRaw > FEED_MERGE_MS) merged.push(feed)
    previousRaw = feed.start
  }
  return merged
}

export function forecastNextFeed(input: ForecastInput): FeedForecast {
  const { rows, now, ageDays } = input
  if (rows.some((row) => row.kind === 'breastfeed' && row.ongoing)) return { status: 'feeding' }

  const feeds = mergeFeeds(rows, now)
  const last = feeds.length ? feeds[feeds.length - 1] : null
  if (!last || now.getTime() - last.start > ANCHOR_MAX_AGE_MS) return { status: 'not_enough_data' }

  // Start-to-start intervals, split by the period the earlier feed fell in (its own zone).
  const day: number[] = []
  const night: number[] = []
  for (let i = 1; i < feeds.length; i++) {
    const gap = feeds[i].start - feeds[i - 1].start
    if (gap > MAX_FEED_GAP_MS) continue
    ;(isDaytime(new Date(feeds[i - 1].start), feeds[i - 1].zone) ? day : night).push(gap)
  }
  const all = [...day, ...night]
  const period = isDaytime(new Date(last.start), last.zone) ? day : night
  const samples = period.length >= MIN_SAMPLES ? period : all

  const perDay = bandForAge(ageDays)?.feedsPerDay ?? null
  const target = blendTarget(
    samples,
    perDay ? (24 * HOUR) / midpoint(perDay) : null,
    perDay ? [(24 * HOUR) / perDay[1] * 0.75, (24 * HOUR) / perDay[0] * 1.25] : null,
    ageDays !== null,
  )
  if (target === 'no_age' || target === 'not_enough_data') return { status: target }
  return estimate(last.start, target, FEED_HALF_WIDTH_MS)
}
