// Pure photo selection for recaps. No I/O and no server-only (checkable in a scratch
// script). Deterministic: the same input always gives the same photos.
import { shiftDay } from '@utils/care-time'

export type RecapCandidate = {
  id: string
  // Photos of one post share it; an anecdote photo is its own group.
  groupId: string
  // yyyy-MM-dd
  date: string
  // reactions + 2 x comments on the post (0 for anecdote photos)
  score: number
  position: number
}

export const MONTH_PHOTO_LIMIT = 9
export const YEAR_PHOTO_LIMIT = 24
export const MAX_PHOTOS_PER_POST = 2

export function photoLimit(kind: 'month' | 'year') {
  return kind === 'year' ? YEAR_PHOTO_LIMIT : MONTH_PHOTO_LIMIT
}

// Best first; ties go to the older photo, then to id so the order is stable.
function byRank(a: RecapCandidate, b: RecapCandidate) {
  if (a.score !== b.score) return b.score - a.score
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  if (a.position !== b.position) return a.position - b.position
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function chronological(a: RecapCandidate, b: RecapCandidate) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  if (a.groupId !== b.groupId) return a.groupId < b.groupId ? -1 : 1
  return a.position - b.position
}

function dayDiff(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

// Bucket of a photo inside the period: a week for a month recap, a calendar month for
// a year recap, so every part of the period gets a photo when it has one.
export function bucketOf(kind: 'month' | 'year', periodStart: string, date: string): string {
  return kind === 'year' ? date.slice(0, 7) : String(Math.floor(Math.max(0, dayDiff(periodStart, date)) / 7))
}

// Up to `limit` photos: first the best of every week (month) or month (year), then the
// best of the rest, never more than MAX_PHOTOS_PER_POST from one post. Returned in
// chronological order.
export function pickBestPhotos(
  candidates: RecapCandidate[],
  { kind, periodStart, limit }: { kind: 'month' | 'year'; periodStart: string; limit: number },
): RecapCandidate[] {
  const ranked = [...candidates].sort(byRank)
  const chosen = new Set<string>()
  const perGroup = new Map<string, number>()
  const take = (c: RecapCandidate) => {
    if (chosen.size >= limit || chosen.has(c.id)) return
    if ((perGroup.get(c.groupId) ?? 0) >= MAX_PHOTOS_PER_POST) return
    chosen.add(c.id)
    perGroup.set(c.groupId, (perGroup.get(c.groupId) ?? 0) + 1)
  }

  const seenBuckets = new Set<string>()
  for (const c of ranked) {
    const bucket = bucketOf(kind, periodStart, c.date)
    if (seenBuckets.has(bucket)) continue
    // A bucket whose best photo is blocked by the per-post cap stays open for the next one.
    const before = chosen.size
    take(c)
    if (chosen.size > before) seenBuckets.add(bucket)
  }
  for (const c of ranked) take(c)

  return ranked.filter((c) => chosen.has(c.id)).sort(chronological)
}

// The best photo of each month of a year recap, for the "month by month" strip. `months`
// are 'yyyy-MM' keys; a month with no photo maps to null.
export function bestPerMonth(candidates: RecapCandidate[], months: string[]): Map<string, RecapCandidate | null> {
  const out = new Map<string, RecapCandidate | null>(months.map((m) => [m, null]))
  for (const c of [...candidates].sort(byRank)) {
    const key = c.date.slice(0, 7)
    if (out.has(key) && out.get(key) === null) out.set(key, c)
  }
  return out
}

// Period days as yyyy-MM-dd, for per-day tracker totals. Capped by the caller's `end`.
export function daysBetween(start: string, endExclusive: string): string[] {
  const days: string[] = []
  for (let d = start; d < endExclusive; d = shiftDay(d, 1)) days.push(d)
  return days
}
