// Translation and formatting context for the PDF. The PDF language is chosen in the dialog,
// not by the UI locale, so this builds its own translators from the message files instead of
// reading the request's.
import 'server-only'
import { createTranslator } from 'next-intl'
import { getLocaleTag } from '@utils/formatting'
import { formatAgeDays, formatDay } from '@utils/health-format'
import { formatDuration } from '@utils/care-duration'
import { isVaccineCode } from '@utils/vaccine-schedule'

export const REPORT_LANGS = ['fr', 'en'] as const
export type ReportLang = (typeof REPORT_LANGS)[number]
export const REPORT_PAPERS = ['a4', 'letter'] as const
export type ReportPaper = (typeof REPORT_PAPERS)[number]

type Values = Record<string, string | number>

export type ReportContext = {
  lang: ReportLang
  tag: string
  paper: ReportPaper
  t: (key: string, values?: Values) => string
  day: (day: string) => string
  dateTime: (date: Date, tz: string) => { date: string; time: string }
  age: (days: number) => string
  duration: (ms: number) => string
  decimal: (value: number, digits?: number) => string
  kg: (grams: number) => string
  cm: (millimetres: number) => string
  vaccineName: (code: string, label: string | null) => string
  scheduleName: (key: string) => string
}

async function loadMessages(lang: ReportLang) {
  return (await import(`../../../messages/${lang}.json`)).default as Record<string, unknown>
}

export async function createReportContext(lang: ReportLang, paper: ReportPaper): Promise<ReportContext> {
  const messages = await loadMessages(lang)
  const tag = getLocaleTag(lang)
  const scoped = (namespace: string) => {
    const t = createTranslator({ locale: lang, messages, namespace })
    return (key: string, values?: Values) => (t as unknown as (k: string, v?: Values) => string)(key, values)
  }
  const t = scoped('report')
  const tAge = scoped('health.age')
  const tDuration = scoped('tracker.duration')
  const tNames = scoped('health.vaccines.names')
  const tSchedules = scoped('health.profile.schedules')

  const fixed = (value: number, digits: number) =>
    new Intl.NumberFormat(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)

  return {
    lang,
    tag,
    paper,
    t,
    day: (day) => formatDay(day, tag, 'medium'),
    dateTime: (date, tz) => ({
      date: new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeZone: tz }).format(date),
      time: new Intl.DateTimeFormat(tag, { timeStyle: 'short', timeZone: tz }).format(date),
    }),
    age: (days) => formatAgeDays(days, (key, values) => tAge(key, values)),
    duration: (ms) => formatDuration(ms, (key, values) => tDuration(key, values)),
    decimal: (value, digits = 1) => fixed(value, digits),
    kg: (grams) => `${fixed(grams / 1000, 2)} kg`,
    cm: (millimetres) => `${fixed(millimetres / 10, 1)} cm`,
    vaccineName: (code, label) => label || (isVaccineCode(code) ? tNames(code) : code),
    scheduleName: (key) => tSchedules(key),
  }
}
