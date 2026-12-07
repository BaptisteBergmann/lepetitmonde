'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { Check, ChevronRight, FileText, Loader2, Lock, X } from 'lucide-react'
import { ChoiceGroup } from '@/components/choice_group'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useOnline } from '@/components/use_online'
import { getReportDefaults } from '@utils/actions/report'
import type { ReportDefaults } from '@utils/report/report-data'
import { shiftDay } from '@utils/care-time'
import { getDateFnsLocale, getLocaleTag } from '@utils/formatting'
import { formatDay } from '@utils/health-format'
import { cn } from '@utils/utils'
import type { Locale } from '@/i18n/config'

const labelClass = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground'
const SLOW_AFTER_MS = 8000

type Lang = 'fr' | 'en'
type Paper = 'a4' | 'letter'
type Preset = 'default' | 'last30'
type ErrorKey = 'locked' | 'rateLimited' | 'busy' | 'invalidRange' | 'forbidden' | 'failed'

const STATUS_ERRORS: Record<number, ErrorKey> = { 400: 'invalidRange', 401: 'forbidden', 402: 'locked', 403: 'forbidden', 429: 'rateLimited', 503: 'busy' }

const toDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const toDay = (date: Date) => format(date, 'yyyy-MM-dd')
const spanDays = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000) + 1

// The real file name travels in `filename*` (UTF-8), the ASCII fallback in `filename`.
function fileNameFrom(header: string | null): string {
  const star = header?.match(/filename\*=UTF-8''([^;]+)/i)
  if (star) {
    try { return decodeURIComponent(star[1]) } catch { /* fall through */ }
  }
  return header?.match(/filename="([^"]+)"/i)?.[1] ?? 'report.pdf'
}

// Entry card on the Health page (admins only) and the dialog it opens. `locked` is the Free
// plan: same dialog, listing what the PDF holds, with no pickers and no download.
export function ReportDialog({ babyId, locked }: { babyId: string; locked: boolean }) {
  const t = useTranslations('health.report')
  const tPlan = useTranslations('plan.locked')
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-auto min-h-16 w-full justify-start gap-3 rounded-3xl border-landing-border bg-landing-surface px-4 py-3 text-left whitespace-normal md:max-w-md"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
          <FileText className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{t('open')}</span>
          <span className="block text-xs font-normal text-muted-foreground">{t('openHint')}</span>
        </span>
        {locked ? (
          <Badge variant="secondary" className="shrink-0 gap-1">
            <Lock className="size-3" aria-hidden="true" />
            {tPlan('badge')}
          </Badge>
        ) : (
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
      </Button>
      {open && <ReportDialogBody babyId={babyId} locked={locked} onClose={() => setOpen(false)} />}
    </>
  )
}

function IncludedList({ trackerIncluded }: { trackerIncluded: boolean }) {
  const t = useTranslations('health.report')
  const rows = [t('includes.profile'), t('includes.growth'), t('includes.vaccines')]
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((row) => (
        <li key={row} className="flex items-start gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          {row}
        </li>
      ))}
      {trackerIncluded ? (
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          {t('includes.tracker')}
        </li>
      ) : (
        <li className="flex items-start gap-2 text-muted-foreground">
          <X className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t('trackerNotIncluded')}
        </li>
      )}
    </ul>
  )
}

function ReportDialogBody({ babyId, locked, onClose }: { babyId: string; locked: boolean; onClose: () => void }) {
  const t = useTranslations('health.report')
  const tPlan = useTranslations('plan.locked')
  const tA11y = useTranslations('a11y')
  const locale = useLocale() as Locale
  const tag = getLocaleTag(locale)
  const online = useOnline()

  const [defaults, setDefaults] = useState<ReportDefaults | null>(null)
  const [serverLocked, setServerLocked] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [lang, setLang] = useState<Lang>(locale === 'en' ? 'en' : 'fr')
  const [paper, setPaper] = useState<Paper>('a4')
  const [downloading, setDownloading] = useState(false)
  const [slow, setSlow] = useState(false)
  const [error, setError] = useState<ErrorKey | null>(null)
  const [fromOpen, setFromOpen] = useState(false)
  const [toOpen, setToOpen] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const firstFieldRef = useRef<HTMLButtonElement>(null)

  const isLocked = locked || serverLocked

  useEffect(() => {
    if (locked) return
    let cancelled = false
    getReportDefaults(babyId)
      .then((result) => {
        if (cancelled) return
        if (result.locked) { setServerLocked(true); return }
        setDefaults(result)
        setFrom(result.from)
        setTo(result.to)
      })
      .catch(() => { if (!cancelled) setLoadFailed(true) })
    return () => { cancelled = true }
  }, [babyId, locked])

  // Leaving the dialog aborts a running request.
  useEffect(() => () => abortRef.current?.abort(), [])

  const today = defaults?.to ?? ''
  const last30From = today ? shiftDay(today, -29) : ''
  const preset: Preset | null =
    !defaults ? null
      : from === defaults.from && to === defaults.to ? 'default'
        : from === last30From && to === today ? 'last30'
          : null
  const days = from && to ? spanDays(from, to) : 0
  const hasReason = defaults && defaults.reason !== 'last30' && defaults.reasonDate

  const applyPreset = (next: Preset) => {
    if (!defaults) return
    setError(null)
    if (next === 'default') { setFrom(defaults.from); setTo(defaults.to) } else { setFrom(last30From); setTo(today) }
  }

  const pickFrom = (date: Date | undefined) => {
    if (!date) return
    setError(null)
    setFrom(toDay(date))
    setFromOpen(false)
  }
  const pickTo = (date: Date | undefined) => {
    if (!date) return
    const next = toDay(date)
    setError(null)
    setTo(next)
    // Keep the pair valid: never before the start, never more than the maximum span.
    if (from > next) setFrom(next)
    else if (defaults && spanDays(from, next) > defaults.maxSpanDays) setFrom(shiftDay(next, -(defaults.maxSpanDays - 1)))
    setToOpen(false)
  }

  const download = async () => {
    if (!defaults || downloading) return
    setError(null)
    setDownloading(true)
    setSlow(false)
    const controller = new AbortController()
    abortRef.current = controller
    const slowTimer = setTimeout(() => setSlow(true), SLOW_AFTER_MS)
    try {
      const query = new URLSearchParams({ from, to, lang, paper })
      const response = await fetch(`/api/report/${babyId}?${query}`, { signal: controller.signal, credentials: 'same-origin' })
      if (!response.ok) {
        const key = STATUS_ERRORS[response.status] ?? 'failed'
        setError(key)
        toast.error(t(`errors.${key}`))
        return
      }
      const name = fileNameFrom(response.headers.get('content-disposition'))
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      // Revoked a beat later: some browsers start the download asynchronously.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      toast.success(t('success'), { description: name })
      onClose()
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setError('failed')
      toast.error(t('errors.failed'))
    } finally {
      clearTimeout(slowTimer)
      abortRef.current = null
      setDownloading(false)
      setSlow(false)
    }
  }

  const fromDate = from ? toDate(from) : undefined
  const toDateValue = to ? toDate(to) : undefined
  const noPercentiles = defaults && (!defaults.hasBirthDate || !defaults.hasSex)

  return (
    <Dialog
      open
      onOpenChange={(next, details) => {
        if (next) return
        // While a PDF is being prepared only the Close button leaves (and aborts); Escape and
        // a tap outside are ignored so a stray tap doesn't throw the request away.
        if (downloading && details?.reason !== 'close-press') return
        abortRef.current?.abort()
        onClose()
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={isLocked ? undefined : firstFieldRef}
        className="max-h-[90dvh] max-w-lg gap-0 overflow-hidden border border-landing-border bg-landing-surface p-0 text-landing-foreground shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-landing-border px-5 py-4">
          <div className="min-w-0">
            <DialogTitle className="font-display text-lg font-semibold">{t('title')}</DialogTitle>
            <DialogDescription className="mt-0.5 text-sm">{t('description')}</DialogDescription>
          </div>
          <DialogClose
            aria-label={tA11y('close')}
            className="touch-target relative cursor-pointer rounded-lg p-1 text-landing-muted transition-colors hover:bg-landing-background hover:text-landing-foreground pointer-coarse:p-2"
          >
            <X className="size-4" aria-hidden="true" />
          </DialogClose>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {isLocked ? (
            <>
              <p className="text-sm">{t('locked.body')}</p>
              <IncludedList trackerIncluded />
              <p className="text-xs text-muted-foreground">{t('privacy')}</p>
              <div className="flex items-center gap-2 rounded-2xl bg-muted p-3 text-sm">
                <Lock className="size-4 shrink-0" aria-hidden="true" />
                {tPlan('cta')}
              </div>
            </>
          ) : (
            <>
              <section className="space-y-2" aria-labelledby="report-period">
                <h3 id="report-period" className={labelClass}>{t('period')}</h3>
                {defaults ? (
                  <div className="grid grid-cols-1 gap-2 min-[340px]:grid-cols-2">
                    <Popover open={fromOpen} onOpenChange={setFromOpen}>
                      <PopoverTrigger
                        ref={firstFieldRef}
                        disabled={downloading}
                        className="flex h-14 flex-col items-start justify-center rounded-2xl border border-border bg-background px-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50"
                      >
                        <span className="text-xs text-muted-foreground">{t('from')}</span>
                        <span className="text-sm font-medium">{formatDay(from, tag, 'medium')}</span>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-auto p-0">
                        <Calendar
                          mode="single"
                          required
                          selected={fromDate}
                          onSelect={pickFrom}
                          defaultMonth={fromDate}
                          locale={getDateFnsLocale(locale)}
                          disabled={{ before: toDate(defaults.minFrom && defaults.minFrom > shiftDay(to, -(defaults.maxSpanDays - 1)) ? defaults.minFrom : shiftDay(to, -(defaults.maxSpanDays - 1))), after: toDateValue }}
                        />
                      </PopoverContent>
                    </Popover>
                    <Popover open={toOpen} onOpenChange={setToOpen}>
                      <PopoverTrigger
                        disabled={downloading}
                        className="flex h-14 flex-col items-start justify-center rounded-2xl border border-border bg-background px-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50"
                      >
                        <span className="text-xs text-muted-foreground">{t('to')}</span>
                        <span className="text-sm font-medium">{formatDay(to, tag, 'medium')}</span>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-auto p-0">
                        <Calendar
                          mode="single"
                          required
                          selected={toDateValue}
                          onSelect={pickTo}
                          defaultMonth={toDateValue}
                          locale={getDateFnsLocale(locale)}
                          disabled={{ after: toDate(today), before: fromDate }}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                ) : loadFailed ? (
                  <p role="alert" className="rounded-2xl bg-muted p-3 text-sm">{t('errors.failed')}</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2" aria-hidden="true">
                    <div className="h-14 rounded-2xl bg-muted motion-safe:animate-pulse" />
                    <div className="h-14 rounded-2xl bg-muted motion-safe:animate-pulse" />
                  </div>
                )}
                <p aria-live="polite" className="min-h-5 text-sm">
                  {defaults ? (
                    <>
                      {t('days', { count: days })}
                      {preset === 'default' && hasReason
                        ? ` · ${t(defaults.reason === 'visit' ? 'defaultSinceVisit' : 'defaultSinceMeasurement', { date: formatDay(defaults.reasonDate!, tag, 'medium') })}`
                        : ''}
                    </>
                  ) : null}
                </p>
                {defaults ? (
                  <ChoiceGroup<Preset>
                    value={preset}
                    onValueChange={applyPreset}
                    label={t('period')}
                    disabled={downloading}
                    options={[
                      ...(hasReason
                        ? [{ value: 'default' as const, label: t(defaults.reason === 'visit' ? 'presetVisit' : 'presetMeasurement') }]
                        : []),
                      { value: 'last30' as const, label: t('defaultLast30') },
                    ]}
                  />
                ) : null}
              </section>

              <section className="space-y-2" aria-labelledby="report-language">
                <h3 id="report-language" className={labelClass}>{t('language')}</h3>
                <ChoiceGroup<Lang>
                  value={lang}
                  onValueChange={setLang}
                  label={t('language')}
                  disabled={downloading}
                  options={[{ value: 'fr', label: 'Français' }, { value: 'en', label: 'English' }]}
                />
              </section>

              <section className="space-y-2" aria-labelledby="report-paper">
                <h3 id="report-paper" className={labelClass}>{t('paper')}</h3>
                <ChoiceGroup<Paper>
                  value={paper}
                  onValueChange={setPaper}
                  label={t('paper')}
                  disabled={downloading}
                  options={[{ value: 'a4', label: 'A4' }, { value: 'letter', label: t('paperLetter') }]}
                />
              </section>

              <section className="space-y-2" aria-labelledby="report-included">
                <h3 id="report-included" className={labelClass}>{t('included')}</h3>
                <IncludedList trackerIncluded={defaults?.hasTrackerAccess ?? true} />
                <p className="text-xs text-muted-foreground">{t('privacy')}</p>
              </section>
            </>
          )}
        </div>

        <div className="space-y-2 border-t border-landing-border bg-landing-surface px-5 py-3">
          {isLocked ? (
            <Button type="button" variant="outline" className="h-12 w-full rounded-2xl" onClick={onClose}>
              {tA11y('close')}
            </Button>
          ) : (
            <>
              {noPercentiles && <p className="rounded-2xl bg-muted p-3 text-sm">{t('noPercentilesWarning')}</p>}
              {!online && <p role="status" className="rounded-2xl bg-muted p-3 text-sm">{t('offline')}</p>}
              {error && <p role="alert" className="rounded-2xl bg-muted p-3 text-sm">{t(`errors.${error}`)}</p>}
              <Button
                type="button"
                className={cn('h-14 w-full rounded-2xl text-base')}
                disabled={!defaults || !online || downloading || days < 1}
                onClick={download}
              >
                {downloading ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
                {downloading ? t('downloading') : t('download')}
              </Button>
              {downloading && slow && <p role="status" className="text-center text-xs text-muted-foreground">{t('slow')}</p>}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
