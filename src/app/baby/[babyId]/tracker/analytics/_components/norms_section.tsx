import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { ArrowDown, ArrowUp, BookOpen, Check, ExternalLink, HeartHandshake, Lock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { CARE_KIND_CONFIG, CARE_TONE_CLASSES, type CareKind } from '@utils/care-events'
import { hasEntries, type DayStats, type RangeSummary } from '@utils/care-analytics'
import { bandForAge, compareDay, compareRange, sourcesFor, type MetricResult, type NormMetric, type RangeMetricResult } from '@utils/care-norms'
import { isPreterm } from '@utils/baby-age'
import { shiftDay } from '@utils/care-time'
import { formatAgeDays } from '@utils/health-format'
import type { BabyAge } from '@utils/care-forecast-core'
import { cn } from '@utils/utils'
import type { Formatters } from './analytics_format'
import { NormRangeBar } from './norm_range_bar'
import { SectionHeading } from './section_heading'

const METRIC_KIND: Record<NormMetric, CareKind> = { feeds: 'breastfeed', wet: 'diaper', dirty: 'diaper', sleep: 'sleep' }
const RESULT_ICON = { within: Check, below: ArrowDown, above: ArrowUp } as const

type Props = {
  babyId: string
  // Pro: the range average. Free: yesterday only, and nothing of the range is computed.
  full: boolean
  today: string
  days: DayStats[]
  summary: RangeSummary
  age: BabyAge
  canOpenHealth: boolean
  fmt: Formatters
}

export async function NormsSection({ babyId, full, today, days, summary, age, canOpenHealth, fmt }: Props) {
  const t = await getTranslations('tracker.analytics.norms')
  const tHealth = await getTranslations('health')
  const tNorms = await getTranslations('tracker.norms')
  const tPlan = await getTranslations('plan.locked')
  const ageText = (ageDays: number) => formatAgeDays(ageDays, (key, values) => tHealth(`age.${key}`, values))

  const heading = <SectionHeading icon={BookOpen} label={t('title')} />

  if (!age.hasBirthDate) {
    return (
      <section className="space-y-3">
        {heading}
        <p className="text-sm text-muted-foreground">{t('noBirthDate')}</p>
        {canOpenHealth ? (
          <Link href={`/baby/${babyId}/health`} className="inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4">
            {t('addBirthDate')}
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">{t('askAdmin')}</p>
        )}
      </section>
    )
  }

  const yesterday = shiftDay(today, -1)
  const yesterdayStats = days.find((d) => d.day === yesterday)
  // Which day's age the intro and the row labels refer to.
  const refDay = full ? days[Math.floor((days.length - 1) / 2)]?.day : yesterday
  const refAge = refDay ? age.ageDaysOn(refDay) : null

  let results: (MetricResult | RangeMetricResult)[] = []
  let emptyKey: 'yesterdayIncomplete' | null = null
  if (full) {
    results = compareRange(days, age.ageDaysOn)
  } else if (refAge === null) {
    // Yesterday is before the birth date: nothing to compare.
  } else if (!yesterdayStats || yesterdayStats.partial || !yesterdayStats.logged) {
    emptyKey = 'yesterdayIncomplete'
  } else {
    results = compareDay(yesterdayStats, refAge)
  }

  const shown = results.filter((r) => r.status !== 'not_logged' && r.status !== 'no_reference')
  const hasJudged = shown.length > 0
  const anyOff = results.some((r) => r.status === 'below' || r.status === 'above')
  const band = bandForAge(refAge)
  // Past the last band (3 years) there is nothing to compare with.
  const noBand = refAge !== null && !band
  const sources = sourcesFor(full ? days.map((d) => bandForAge(age.ageDaysOn(d.day))) : [band]).filter((source) => source.url !== null)
  const incompleteDays = full ? days.filter((d) => !d.partial && hasEntries(d) && !d.logged).length : 0

  const dayLabel = yesterday ? t('freeDayOnly', { date: `${fmt.weekday(yesterday)} ${fmt.shortDate(yesterday)}` }) : ''
  // Exact (or corrected) age only for members with Health access; the others get the age band.
  const ageLabel = refAge === null ? '' : canOpenHealth || !band ? ageText(refAge) : t(`band.${band.id}`)
  const intro = refAge === null
    ? null
    : full
      ? t('introRange', { days: summary.totalDays, age: ageLabel })
      : t('introDay', { date: dayLabel, age: ageLabel })

  const rowLabel = (metric: NormMetric) => t(`metric.${metric}`)
  const formatValue = (metric: NormMetric, value: number) => (metric === 'sleep' ? fmt.duration(value * 3_600_000) : fmt.count(value))
  const formatRange = (metric: NormMetric, range: readonly [number, number]) =>
    metric === 'sleep' ? t('rangeHours', { min: range[0], max: range[1] }) : t('range', { min: range[0], max: range[1] })

  return (
    <section className="space-y-3">
      {heading}
      {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
      {/* Corrected age reveals prematurity, so only members who can see Health get the explanation. */}
      {canOpenHealth && isPreterm(age.gestationalAgeWeeks) && (
        <p className="text-sm text-muted-foreground">{t('correctedAge', { weeks: age.gestationalAgeWeeks })}</p>
      )}

      {noBand && <p className="text-sm text-muted-foreground">{t('result.noReference')}</p>}

      {emptyKey && <p className="text-sm text-muted-foreground">{t(emptyKey)}</p>}

      {!noBand && results.length > 0 && !hasJudged && <p className="text-sm text-muted-foreground">{t('allUnavailable')}</p>}

      {hasJudged && !noBand && (
        <Card className="border-landing-border bg-landing-surface py-0">
          <CardContent className="p-0 md:grid md:grid-cols-2">
            {results.map((result, index) => {
              const kind = METRIC_KIND[result.metric]
              const config = CARE_KIND_CONFIG[kind]
              const Icon = config.icon
              const judged = result.status === 'below' || result.status === 'within' || result.status === 'above'
              const ResultIcon = judged ? RESULT_ICON[result.status as keyof typeof RESULT_ICON] : null
              const range = 'comparedDays' in result ? result : null
              return (
                <div key={result.metric} className={cn(index > 0 && 'border-t border-landing-border md:border-t-0', index > 1 && 'md:border-t', index % 2 === 1 && 'md:border-l')}>
                  <div className="space-y-2 p-3">
                    <div className="flex items-center gap-2">
                      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', CARE_TONE_CLASSES[config.tone])}>
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <h3 className="text-sm font-semibold">{rowLabel(result.metric)}</h3>
                    </div>
                    {judged && result.value !== null && result.range ? (
                      <>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                          <p className="font-display text-xl font-semibold">{formatValue(result.metric, result.value)}</p>
                          <p className="text-xs text-muted-foreground">{formatRange(result.metric, result.range)}</p>
                        </div>
                        <NormRangeBar value={result.value} range={result.range} />
                        <p className="flex items-center gap-1.5 text-sm text-foreground">
                          {ResultIcon && <ResultIcon className="size-4 shrink-0" aria-hidden="true" />}
                          {t(`result.${result.status as 'within' | 'below' | 'above'}`)}
                        </p>
                        {range && range.comparedDays > 0 && (
                          <p className="text-xs text-muted-foreground">{t('daysWithin', { within: range.withinDays, total: range.comparedDays })}</p>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {result.status === 'no_reference'
                          ? t('result.noReference')
                          : full ? t('result.notEnoughDays') : t('result.notLogged')}
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      {anyOff && (
        <p className="flex items-start gap-2 rounded-2xl bg-muted p-3 text-sm">
          <HeartHandshake className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t('disclaimer')}
        </p>
      )}

      {hasJudged && sources.length > 0 && (
        <details className="group text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium text-muted-foreground">{t('sources')}</summary>
          <ul>
            {sources.map((source) => (
              <li key={source.id}>
                <a
                  href={source.url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-between gap-2 underline-offset-4 hover:underline"
                >
                  <span>
                    {source.publisher}{source.year ? `, ${source.year}` : ''}
                    <span className="sr-only"> {tNorms('opensNewTab')}</span>
                  </span>
                  <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}

      {incompleteDays > 0 && <p className="text-xs text-muted-foreground">{t('incompleteDays', { count: incompleteDays })}</p>}

      {!full && (
        <>
          <div className="flex items-start gap-3 rounded-2xl border border-landing-border bg-landing-surface p-3">
            <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{t('lockedRange', { days: summary.totalDays })}</p>
              <p className="text-xs text-muted-foreground">{t('lockedRangeHint')}</p>
            </div>
            <Badge variant="secondary">{tPlan('badge')}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">{t('todayNote')}</p>
        </>
      )}
    </section>
  )
}
