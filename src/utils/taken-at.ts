import { isValidDay, shiftDay } from '@utils/care-time'

const TAKEN_AT_RE = /^\d{4}-\d{2}-\d{2}$/

// The date comes back through the client, so it is re-validated: anything odd
// is stored as "unknown" rather than failing the upload.
export function sanitizeTakenAt(value: unknown): string | null {
  if (typeof value !== 'string' || !TAKEN_AT_RE.test(value) || !isValidDay(value)) return null
  const today = new Date().toISOString().slice(0, 10)
  return value >= '1990-01-01' && value <= shiftDay(today, 1) ? value : null
}
