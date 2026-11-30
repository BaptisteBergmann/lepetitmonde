import { fr, enUS } from 'date-fns/locale'
import type { Locale as DateFnsLocale } from 'date-fns'
import type { Locale } from '@/i18n/config'

const dateFnsLocales: Record<Locale, DateFnsLocale> = { fr, en: enUS }

// Takes the current locale explicitly (from useLocale()/getLocale()) rather
// than reading DEFAULT_LOCALE itself — this module is imported by Client
// Components, and a raw process.env read here would get inlined as
// `undefined` in the browser bundle instead of the real runtime value.
export function getDateFnsLocale(locale: Locale): DateFnsLocale {
  return dateFnsLocales[locale]
}

const localeTags: Record<Locale, string> = { fr: 'fr-FR', en: 'en-US' }

// BCP-47 tag for Intl.* calls (Date#toLocaleDateString, Number#toLocaleString, etc.)
export function getLocaleTag(locale: Locale): string {
  return localeTags[locale]
}

export function formatCurrency(amount: number, locale: Locale, currency = 'EUR'): string {
  return new Intl.NumberFormat(getLocaleTag(locale), { style: 'currency', currency }).format(amount)
}

// The family lives in Montréal (America/Toronto is its canonical IANA zone). Server-rendered times use this zone (the
// container runs in UTC) and so does the first client render, so hydration
// always matches; useDisplayTimeZone then switches to the browser's zone.
export const FAMILY_TIME_ZONE = 'America/Toronto'

function yearIn(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(date)
}

export function formatDateAtTimeParts(iso: string, locale: Locale, timeZone: string): { date: string; time: string } {
  const value = new Date(iso)
  const tag = getLocaleTag(locale)
  const sameYear = yearIn(value, timeZone) === yearIn(new Date(), timeZone)
  return {
    date: new Intl.DateTimeFormat(tag, {
      timeZone,
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    }).format(value),
    time: new Intl.DateTimeFormat(tag, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(value),
  }
}

function offsetPart(date: Date, timeZone: string, locale: string, style: 'shortOffset' | 'longOffset'): string {
  const parts = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: style }).formatToParts(date)
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? ''
}

// Hint for an entry logged in `zone` and viewed from `viewerTz`. Null when the UTC offsets at
// `at` are equal (Paris and Brussels show nothing) or when a zone is unknown. `city` is the
// untranslated place name; `label` adds the offset, for aria, title and the edit note.
export function zoneHint(zone: string, viewerTz: string, at: Date, locale: Locale): { city: string; label: string } | null {
  try {
    // longOffset is locale-independent in en-US ("GMT+02:00"), so it compares reliably.
    if (offsetPart(at, zone, 'en-US', 'longOffset') === offsetPart(at, viewerTz, 'en-US', 'longOffset')) return null
    const city = (zone.split('/').pop() ?? zone).replace(/_/g, ' ')
    return { city, label: `${city} (${offsetPart(at, zone, getLocaleTag(locale), 'shortOffset')})` }
  } catch {
    return null
  }
}
