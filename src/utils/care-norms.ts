// Age-based reference data for the sleep window / next-feed estimates and the
// "Typical ranges" section of tracker analytics. Pure data plus lookups,
// client-safe, no I/O.
//
// This is the ONE file a medical reviewer has to sign off: every number and
// every source lives here, the code that uses them has no values of its own.
// Until that review (.claude/plans/sleep-window.md step 9) every value is
// marked TO REVIEW and the ranges stay behind ENABLE_CARE_RANGES
// (src/utils/features.ts) on a public SaaS stack.
//
// The ranges are descriptive ("what is usual at this age"), never a verdict.
// Bands are written for term babies; callers pass the corrected age for a
// premature baby (src/utils/baby-age.ts).

export type NormSourceId = 'nsf2015' | 'aasm2016' | 'aap' | 'cps' | 'spf1000' | 'wakeGuides'

export type NormSource = {
  id: NormSourceId
  name: string
  publisher: string
  year: number | null
  // Null for the consumer guides: there is no single page to link.
  url: string | null
}

// TO REVIEW: names, years and URLs.
export const NORM_SOURCES: readonly NormSource[] = [
  {
    id: 'nsf2015',
    name: "National Sleep Foundation's sleep time duration recommendations",
    publisher: 'Hirshkowitz et al., Sleep Health',
    year: 2015,
    url: 'https://doi.org/10.1016/j.sleh.2014.12.010',
  },
  {
    id: 'aasm2016',
    name: 'Recommended amount of sleep for pediatric populations',
    publisher: 'Paruthi et al., American Academy of Sleep Medicine, J Clin Sleep Med',
    year: 2016,
    url: 'https://doi.org/10.5664/jcsm.5866',
  },
  {
    id: 'aap',
    name: 'How often and how much should your baby eat? / Diapers and stools',
    publisher: 'American Academy of Pediatrics, HealthyChildren.org',
    year: null,
    url: 'https://www.healthychildren.org/English/ages-stages/baby/feeding-nutrition/Pages/default.aspx',
  },
  {
    id: 'cps',
    name: 'Caring for Kids: breastfeeding and feeding your baby',
    publisher: 'Canadian Paediatric Society',
    year: null,
    url: 'https://caringforkids.cps.ca/',
  },
  {
    id: 'spf1000',
    name: 'Les 1000 premiers jours',
    publisher: 'Santé publique France',
    year: null,
    url: 'https://www.1000jours.fr/',
  },
  {
    id: 'wakeGuides',
    name: 'Common baby sleep guides (wake times by age)',
    publisher: 'Not a medical standard',
    year: null,
    url: null,
  },
]

export type Range = readonly [min: number, max: number]

export type AgeBand = {
  id: string
  // Age in days, fromDays inclusive, toDays exclusive.
  fromDays: number
  toDays: number
  // Awake time between two daytime sleeps, in minutes. Rough guide, see 'wakeGuides'.
  wakeMinutes: Range | null
  // Milk feeds (breast + bottle) per 24 h. Null once solids make the count meaningless.
  feedsPerDay: Range | null
  // Null = no published range for this age (e.g. dirty diapers after the first weeks).
  wetPerDay: Range | null
  dirtyPerDay: Range | null
  // Total sleep per 24 h, naps included.
  sleepHoursPerDay: Range | null
  sourceIds: readonly NormSourceId[]
}

// TO REVIEW: every value below.
export const AGE_BANDS: readonly AgeBand[] = [
  {
    id: 'week1',
    fromDays: 0,
    toDays: 7,
    wakeMinutes: [30, 60],
    feedsPerDay: [8, 12],
    // Wet and dirty counts climb day by day in the first week: no single range.
    wetPerDay: null,
    dirtyPerDay: null,
    sleepHoursPerDay: [14, 17],
    sourceIds: ['nsf2015', 'aap', 'wakeGuides'],
  },
  {
    id: 'weeks2to5',
    fromDays: 7,
    toDays: 42,
    wakeMinutes: [35, 75],
    feedsPerDay: [8, 12],
    wetPerDay: [6, 10],
    dirtyPerDay: [3, 8],
    sleepHoursPerDay: [14, 17],
    sourceIds: ['nsf2015', 'aap', 'cps', 'spf1000', 'wakeGuides'],
  },
  {
    id: 'weeks6to12',
    fromDays: 42,
    toDays: 90,
    wakeMinutes: [60, 100],
    feedsPerDay: [6, 10],
    wetPerDay: [6, 10],
    // Stool frequency varies widely after the first weeks.
    dirtyPerDay: null,
    sleepHoursPerDay: [14, 17],
    sourceIds: ['nsf2015', 'aap', 'cps', 'wakeGuides'],
  },
  {
    id: 'months3to5',
    fromDays: 90,
    toDays: 180,
    wakeMinutes: [75, 130],
    feedsPerDay: [5, 8],
    wetPerDay: [5, 10],
    dirtyPerDay: null,
    sleepHoursPerDay: [12, 16],
    sourceIds: ['nsf2015', 'aasm2016', 'aap', 'wakeGuides'],
  },
  {
    id: 'months6to11',
    fromDays: 180,
    toDays: 365,
    wakeMinutes: [120, 210],
    feedsPerDay: [4, 6],
    wetPerDay: [4, 8],
    dirtyPerDay: null,
    sleepHoursPerDay: [12, 16],
    sourceIds: ['nsf2015', 'aasm2016', 'aap', 'wakeGuides'],
  },
  {
    id: 'months12to23',
    fromDays: 365,
    toDays: 730,
    wakeMinutes: [180, 300],
    feedsPerDay: null,
    wetPerDay: [4, 8],
    dirtyPerDay: null,
    sleepHoursPerDay: [11, 14],
    sourceIds: ['nsf2015', 'aasm2016', 'wakeGuides'],
  },
  {
    id: 'years2to3',
    fromDays: 730,
    toDays: 1095,
    wakeMinutes: [300, 420],
    feedsPerDay: null,
    wetPerDay: null,
    dirtyPerDay: null,
    sleepHoursPerDay: [11, 14],
    sourceIds: ['nsf2015', 'aasm2016', 'wakeGuides'],
  },
]

export function bandForAge(days: number | null | undefined): AgeBand | null {
  if (typeof days !== 'number' || !Number.isFinite(days) || days < 0) return null
  return AGE_BANDS.find((band) => days >= band.fromDays && days < band.toDays) ?? null
}

export function midpoint(range: Range): number {
  return (range[0] + range[1]) / 2
}

// The sources behind a set of bands, in the order of NORM_SOURCES, without duplicates.
export function sourcesFor(bands: readonly (AgeBand | null)[]): NormSource[] {
  const ids = new Set<NormSourceId>()
  for (const band of bands) for (const id of band?.sourceIds ?? []) ids.add(id)
  return NORM_SOURCES.filter((source) => ids.has(source.id))
}

// ---------------------------------------------------------------------------
// Comparison of logged days with the ranges above
// ---------------------------------------------------------------------------

export type NormMetric = 'feeds' | 'wet' | 'dirty' | 'sleep'
export const NORM_METRICS: readonly NormMetric[] = ['feeds', 'wet', 'dirty', 'sleep']

// not_logged: nothing trustworthy to compare (day unfinished or not logged, or too few days for an
// average). It is never read as "below": a missing log is not a low count.
export type NormStatus = 'below' | 'within' | 'above' | 'no_reference' | 'not_logged'

export type MetricResult = {
  metric: NormMetric
  status: NormStatus
  // Count per day, or hours of sleep per day. Null when not_logged.
  value: number | null
  range: Range | null
}

function rangeFor(band: AgeBand | null, metric: NormMetric): Range | null {
  if (!band) return null
  switch (metric) {
    case 'feeds': return band.feedsPerDay
    case 'wet': return band.wetPerDay
    case 'dirty': return band.dirtyPerDay
    case 'sleep': return band.sleepHoursPerDay
  }
}

function judge(metric: NormMetric, value: number | null, band: AgeBand | null): MetricResult {
  const range = rangeFor(band, metric)
  if (value === null) return { metric, status: 'not_logged', value: null, range }
  if (!range) return { metric, status: 'no_reference', value, range: null }
  const status: NormStatus = value < range[0] ? 'below' : value > range[1] ? 'above' : 'within'
  return { metric, status, value, range }
}

// The slice of DayStats this needs (structural, so this file stays free of care-analytics).
export type DayForNorms = {
  day: string
  logged: boolean
  partial: boolean
  sleepMs: number
  feedCount: number
  diaperCount: number
  wetCount: number
  dirtyCount: number
}

const MS_PER_HOUR = 60 * 60 * 1000

// The value a day contributes to a metric, or null when the day isn't complete enough to judge.
function dayValue(stats: DayForNorms, metric: NormMetric): number | null {
  if (stats.partial) return null
  switch (metric) {
    case 'feeds': return stats.logged ? stats.feedCount : null
    // Rounded to the minute so 11h59m30s doesn't read as below an 12 h range edge.
    case 'sleep': return stats.logged ? Math.round((stats.sleepMs / MS_PER_HOUR) * 60) / 60 : null
    case 'wet': return stats.diaperCount > 0 ? stats.wetCount : null
    case 'dirty': return stats.diaperCount > 0 ? stats.dirtyCount : null
  }
}

// One day against the band for the baby's age on that day.
export function compareDay(stats: DayForNorms, ageDays: number | null): MetricResult[] {
  const band = bandForAge(ageDays)
  return NORM_METRICS.map((metric) => judge(metric, dayValue(stats, metric), band))
}

export type RangeMetricResult = MetricResult & {
  // Days that were compared and how many of them fell inside their own day's range.
  comparedDays: number
  withinDays: number
}

export type RangeAverages = {
  loggedDays: number
  diaperLoggedDays: number
  avgFeedCount: number | null
  avgWetCount: number | null
  avgDirtyCount: number | null
  avgSleepMs: number | null
}

// Fewer complete days than this is too little to call an average (same threshold as the
// "vs previous period" comparison in care-analytics.ts).
export const MIN_NORM_DAYS = 3

// The range average against the band at the middle of the range (bands change inside a 90-day
// range), plus how many individual days were inside their own day's band.
export function compareRange(
  days: readonly DayForNorms[],
  averages: RangeAverages,
  ageAt: (day: string) => number | null,
): RangeMetricResult[] {
  const midDay = days.length ? days[Math.floor((days.length - 1) / 2)].day : null
  const midBand = midDay ? bandForAge(ageAt(midDay)) : null
  return NORM_METRICS.map((metric) => {
    let comparedDays = 0
    let withinDays = 0
    for (const stats of days) {
      const value = dayValue(stats, metric)
      if (value === null) continue
      const result = judge(metric, value, bandForAge(ageAt(stats.day)))
      if (result.status === 'no_reference') continue
      comparedDays++
      if (result.status === 'within') withinDays++
    }
    const enough = (metric === 'wet' || metric === 'dirty' ? averages.diaperLoggedDays : averages.loggedDays) >= MIN_NORM_DAYS
    const avg =
      metric === 'feeds' ? averages.avgFeedCount
        : metric === 'wet' ? averages.avgWetCount
          : metric === 'dirty' ? averages.avgDirtyCount
            : averages.avgSleepMs === null ? null : averages.avgSleepMs / MS_PER_HOUR
    const base = judge(metric, enough ? avg : null, midBand)
    return { ...base, comparedDays, withinDays }
  })
}
