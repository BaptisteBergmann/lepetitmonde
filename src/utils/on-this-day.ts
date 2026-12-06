// Pure date helpers for "On this day". No I/O and no server-only so it can be
// checked in a scratch script (there is no test runner in the repo).
//
// Dates are plain yyyy-MM-dd strings; "today" is already resolved in the
// viewer's time zone by the caller.
import { isValidDay, shiftDay } from '@utils/care-time'

export type Ago = { months: number; years: number }
export type CandidateDate = { date: string; ago: Ago }

// Hard cap on how far back we look, whatever the baby's oldest post says.
export const MAX_YEARS_BACK = 20
// Monthly matches only exist while the baby is under a year old.
const MONTHLY_MAX = 11

function parts(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return { y, m, d }
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function isLastDayOfMonth(day: string) {
  const { y, m, d } = parts(day)
  return d === daysInMonth(y, m)
}

// Same calendar day `months` later, or null when that month is too short
// (Jan 31 + 1 month). Only used to compare against "today", so null is fine.
function addMonths(day: string, months: number): string | null {
  const { y, m, d } = parts(day)
  const index = y * 12 + (m - 1) + months
  const ty = Math.floor(index / 12)
  const tm = (index % 12) + 1
  if (d > daysInMonth(ty, tm)) return null
  return `${ty}-${pad(tm)}-${pad(d)}`
}

// Monthly matches stay on while the baby is under one year old. `anchor` is the
// birth date, or the oldest post date when the birth date is unknown.
export function monthlyApplies(today: string, anchor: string): boolean {
  if (!isValidDay(anchor)) return false
  const firstBirthday = addMonths(anchor, 12) ?? shiftDay(anchor, 366)
  return today < firstBirthday
}

// Days of a past month/year that count as "the same day as today". On the last
// day of a month it also covers the later days that month doesn't have (Feb 28
// matches the 29th, 30th and 31st), otherwise items from the 31st would never
// come back. Days a target month doesn't have are dropped.
function matchingDays(today: string, y: number, m: number): string[] {
  const { d } = parts(today)
  const last = daysInMonth(y, m)
  const to = isLastDayOfMonth(today) ? last : Math.min(d, last)
  const days: string[] = []
  for (let day = d; day <= to; day++) days.push(`${y}-${pad(m)}-${pad(day)}`)
  return days
}

// Past dates that share today's day, newest first, never today itself.
// `earliest` is the oldest date worth looking at (the baby's oldest post).
export function candidateDates(
  today: string,
  { monthly, earliest }: { monthly: boolean; earliest: string | null },
): CandidateDate[] {
  if (!isValidDay(today) || !earliest || !isValidDay(earliest)) return []

  const { y, m } = parts(today)
  const out: CandidateDate[] = []
  const push = (days: string[], ago: Ago) => {
    for (const date of days) {
      if (date < today && date >= earliest) out.push({ date, ago })
    }
  }

  if (monthly) {
    for (let n = 1; n <= MONTHLY_MAX; n++) {
      const index = y * 12 + (m - 1) - n
      push(matchingDays(today, Math.floor(index / 12), (index % 12) + 1), { months: n, years: 0 })
    }
  }

  for (let n = 1; n <= MAX_YEARS_BACK; n++) {
    push(matchingDays(today, y - n, m), { months: 0, years: n })
  }

  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

// The Free subset: up to `limit` items, one per distinct date first so they
// span as many past dates as possible, then topped up in order. The original
// order is kept in the result.
export function pickFreeSubset<T extends { date: string }>(items: T[], limit: number): T[] {
  const chosen = new Set<number>()
  const seen = new Set<string>()
  items.forEach((item, index) => {
    if (chosen.size < limit && !seen.has(item.date)) {
      seen.add(item.date)
      chosen.add(index)
    }
  })
  items.forEach((_, index) => {
    if (chosen.size < limit) chosen.add(index)
  })
  return items.filter((_, index) => chosen.has(index))
}

export type OnThisDayMedia = { url: string; thumbnailUrl: string | null; mimeType: string }

// `album` = photos uploaded straight to an album whose EXIF capture date
// matched; one item per album and day rather than one per photo.
export type OnThisDayItem = {
  kind: 'post' | 'anecdote' | 'story' | 'album'
  id: string
  date: string
  ago: Ago
  text: string | null
  media: OnThisDayMedia[]
  href: string
}

export type OnThisDayResult = {
  // The day being shown (today unless a Pro viewer browsed to another one).
  day: string
  today: string
  isFull: boolean
  items: OnThisDayItem[]
  // Items the Free plan doesn't show.
  hiddenCount: number
}

export const FREE_ITEM_LIMIT = 3
