// Pure, client-safe age helpers shared by the sleep window, the typical ranges
// and (later) the pediatrician PDF. No I/O.
import { ageInDays } from '@utils/growth-who'

// Bands and guides are written for term babies, so a premature baby is placed
// on the band for how old they would be had they been born at term. Standard
// practice stops correcting at 24 months.
export const FULL_TERM_WEEKS = 37
const TERM_WEEKS = 40
const CORRECTION_MAX_DAYS = 730

export function isPreterm(gestationalAgeWeeks: number | null | undefined): gestationalAgeWeeks is number {
  return typeof gestationalAgeWeeks === 'number' && gestationalAgeWeeks < FULL_TERM_WEEKS
}

export function correctedAgeDays(ageDays: number, gestationalAgeWeeks: number | null | undefined): number {
  if (!isPreterm(gestationalAgeWeeks) || ageDays >= CORRECTION_MAX_DAYS) return ageDays
  return Math.max(0, ageDays - (TERM_WEEKS - gestationalAgeWeeks) * 7)
}

// Age in days on `day` (yyyy-MM-dd), corrected when preterm. Null without a birth date or
// before it: callers treat that as "no age".
export function babyAgeDays(
  birthDate: string | null,
  gestationalAgeWeeks: number | null | undefined,
  day: string,
): number | null {
  if (!birthDate) return null
  const days = ageInDays(birthDate, day)
  if (days < 0) return null
  return correctedAgeDays(days, gestationalAgeWeeks)
}
