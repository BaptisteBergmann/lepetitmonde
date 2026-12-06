// Pure period helpers for recaps. No I/O and no server-only so it can be checked
// in a scratch script (there is no test runner in the repo).
//
// Dates are plain yyyy-MM-dd strings; "today" is already resolved in the viewer's
// time zone by the caller. Periods are half-open: [start, end).
import { addMonths, format, parseISO } from 'date-fns'
import { isValidDay, shiftDay } from '@utils/care-time'

// Monthly recaps stop after this many months (the yearly one carries on).
export const MAX_RECAP_MONTHS = 24
// A recap only notifies and shows on the feed for this many days after it is due.
export const RECAP_FRESH_DAYS = 7
// Below this many photos the first calendar year of a baby isn't worth a recap.
export const MIN_YEAR_PHOTOS = 5

export type RecapPeriod = { start: string; end: string }
export type RecapRowLike = { kind: string; period_start: string; period_end: string }

function plusMonths(day: string, months: number): string {
  return format(addMonths(parseISO(day), months), 'yyyy-MM-dd')
}

// Month `n` (1..MAX) covers [birth + (n-1) months, birth + n months). date-fns clamps the
// 31st to the month's last day.
export function monthPeriod(birth: string, n: number): RecapPeriod {
  return { start: plusMonths(birth, n - 1), end: plusMonths(birth, n) }
}

// Months whose end has passed (today >= birth + n months), oldest first.
export function dueMonths(birth: string | null, today: string): number[] {
  if (!birth || !isValidDay(birth) || !isValidDay(today)) return []
  const due: number[] = []
  for (let n = 1; n <= MAX_RECAP_MONTHS; n++) {
    if (monthPeriod(birth, n).end <= today) due.push(n)
  }
  return due
}

// Calendar year `year`, starting at the birth date when the baby was born that year.
export function yearPeriod(year: number, birth: string | null): RecapPeriod {
  const jan1 = `${year}-01-01`
  const start = birth && isValidDay(birth) && birth > jan1 ? birth : jan1
  return { start, end: `${year + 1}-01-01` }
}

// Yearly recaps are created from Dec 1 and stay due through January (so a family that
// didn't open the app in December still gets last year's).
export function isYearRecapSeason(today: string): boolean {
  return /^\d{4}-(12|01)-/.test(today)
}

// The calendar year whose recap is due today, or null out of season.
export function dueYear(today: string): number | null {
  if (!isValidDay(today) || !isYearRecapSeason(today)) return null
  const year = Number(today.slice(0, 4))
  return today.slice(5, 7) === '01' ? year - 1 : year
}

// The day a recap becomes available.
export function dueDate(row: RecapRowLike): string {
  return row.kind === 'year' ? `${Number(row.period_end.slice(0, 4)) - 1}-12-01` : row.period_end
}

// Whether the recap was due recently enough to notify and to sit on the feed (monthly).
export function isFresh(row: RecapRowLike, today: string): boolean {
  const due = dueDate(row)
  return today >= due && today <= shiftDay(due, RECAP_FRESH_DAYS)
}

// Feed card: monthly for 7 days after the month birthday, yearly Dec 1 - Jan 31.
export function feedCardWindow(row: RecapRowLike, today: string): boolean {
  if (row.kind === 'year') {
    const year = Number(row.period_end.slice(0, 4)) - 1
    return today >= `${year}-12-01` && today <= `${year + 1}-01-31`
  }
  return isFresh(row, today)
}

export function recapKey(row: RecapRowLike & { month_index: number | null }): string {
  return row.kind === 'year' ? String(Number(row.period_end.slice(0, 4)) - 1) : String(row.month_index)
}

export function recapPath(babyId: string, row: RecapRowLike & { month_index: number | null }): string {
  return `/baby/${babyId}/recaps/${row.kind === 'year' ? 'y' : 'm'}/${recapKey(row)}`
}
