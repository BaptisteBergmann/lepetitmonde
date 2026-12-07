'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Lock, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import type { TrackerForecast } from '@utils/actions/care_events'
import { CARE_KIND_CONFIG, CARE_TONE_CLASSES, type CareKind } from '@utils/care-events'
import type { ForecastBasis } from '@utils/care-forecast'
import { getLocaleTag } from '@utils/formatting'
import { cn } from '@utils/utils'
import type { Locale } from '@/i18n/config'
import { ForecastMethodDialog } from './forecast_method_dialog'
import { useOffline } from './offline_runtime'

// Same pattern as Elapsed: the server `now` for the first render (no hydration mismatch), then a tick.
function useNowMs(serverNow: string): number {
  const [clientNow, setClientNow] = useState<number | null>(null)
  useEffect(() => {
    const tick = () => setClientNow(Date.now())
    tick()
    const id = setInterval(tick, 15_000)
    const onVisible = () => { if (document.visibilityState === 'visible') tick() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return Math.max(clientNow ?? 0, new Date(serverNow).getTime())
}

function Chip({ kind }: { kind: CareKind }) {
  const { icon: Icon, tone } = CARE_KIND_CONFIG[kind]
  return (
    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', CARE_TONE_CLASSES[tone])}>
      <Icon className="size-4" aria-hidden="true" />
    </span>
  )
}

function Row({ kind, label, className, children }: { kind: CareKind; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex min-h-16 items-start gap-3 p-3 pr-12', className)}>
      <Chip kind={kind} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</h3>
        {children}
      </div>
    </div>
  )
}

type Slot = Extract<TrackerForecast, { locked: false }>['nap'] | Extract<TrackerForecast, { locked: false }>['feed']

function SlotBody({
  slot,
  now,
  canOpenHealth,
  babyId,
  clock,
}: {
  slot: Slot
  now: number
  canOpenHealth: boolean
  babyId: string
  clock: Intl.DateTimeFormat
}) {
  const t = useTranslations('tracker.forecast')
  const big = 'font-display text-2xl font-semibold whitespace-nowrap'
  const small = 'text-xs text-muted-foreground'

  switch (slot.status) {
    case 'estimate': {
      const from = new Date(slot.from)
      const to = new Date(slot.to)
      const basis: ForecastBasis = slot.basis
      // Past the window start: say so in the same colour, with no overdue counter.
      const passed = now >= from.getTime()
      return (
        <>
          {passed ? (
            <p className={big}>{t('anyTime')}</p>
          ) : (
            <p className={big}>
              <span className="sr-only">{t('windowSr', { from: clock.format(from), to: clock.format(to) })}</span>
              <span aria-hidden="true">{t('window', { from: clock.format(from), to: clock.format(to) })}</span>
            </p>
          )}
          <p className={small}>{t(`basis.${basis}`)}</p>
        </>
      )
    }
    case 'sleeping':
    case 'feeding':
    case 'night':
      return (
        <>
          <p className={big.replace('whitespace-nowrap', '')}>{t(`state.${slot.status}`)}</p>
          <p className={small}>{t(`state.${slot.status}Hint`)}</p>
        </>
      )
    case 'not_enough_data':
      return (
        <>
          <p className="text-base font-semibold">{t('state.notEnoughData')}</p>
          <p className={small}>{t('state.notEnoughDataHint')}</p>
        </>
      )
    case 'no_age':
      return canOpenHealth ? (
        <>
          <p className="text-base font-semibold">{t('state.noAge')}</p>
          <Link
            href={`/baby/${babyId}/health`}
            className="inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4"
          >
            {t('state.noAgeLink')}
          </Link>
        </>
      ) : (
        <>
          <p className="text-base font-semibold">{t('state.noAgeMember')}</p>
          <p className={small}>{t('state.noAgeMemberHint')}</p>
        </>
      )
  }
}

export function ForecastCard({
  babyId,
  tz,
  forecast,
}: {
  babyId: string
  tz: string
  // Null when the server read failed.
  forecast: TrackerForecast | null
}) {
  const t = useTranslations('tracker.forecast')
  const locale = useLocale() as Locale
  const { unreachable, hasPending } = useOffline()
  const now = useNowMs(forecast && !forecast.locked ? forecast.now : new Date(0).toISOString())

  if (forecast === null) {
    return (
      <Card className="border-landing-border bg-landing-surface">
        <CardContent>
          <p className="text-sm text-muted-foreground">{t('state.unavailable')}</p>
        </CardContent>
      </Card>
    )
  }

  if (forecast.locked) {
    // Static text on purpose: there is no billing UI to link to yet (plan.locked.cta stays unused until then).
    const teaser = [
      { kind: 'sleep' as const, label: t('lockedTeaserNap') },
      { kind: 'breastfeed' as const, label: t('lockedTeaserFeed') },
    ]
    return (
      <Card className="border-landing-border bg-landing-surface py-0">
        <CardContent className="p-0">
          {teaser.map((row, index) => (
            <div key={row.kind}>
              {index > 0 && <Separator />}
              <div className="flex min-h-14 items-center gap-3 p-3">
                <Chip kind={row.kind} />
                <p className="min-w-0 flex-1 text-sm font-semibold">{row.label}</p>
                <PlanBadge />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    )
  }

  if (unreachable || hasPending) {
    return (
      <Card className="border-landing-border bg-landing-surface">
        <CardContent>
          <div role="status" className="flex items-start gap-3">
            <RefreshCw className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-base font-semibold">{t('state.pendingSync')}</p>
              <p className="text-xs text-muted-foreground">{t('state.pendingSyncHint')}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  const clock = new Intl.DateTimeFormat(getLocaleTag(locale), { hour: '2-digit', minute: '2-digit', timeZone: tz })
  const shared = { now, canOpenHealth: forecast.canOpenHealth, babyId, clock }
  return (
    <section aria-label={t('title')}>
    <Card className="relative border-landing-border bg-landing-surface py-0">
      <div className="absolute top-0 right-0">
        <ForecastMethodDialog />
      </div>
      <CardContent className="p-0 md:grid md:grid-cols-2">
        <Row kind="sleep" label={t('nextNap')}>
          <SlotBody slot={forecast.nap} {...shared} />
        </Row>
        <Separator className="md:hidden" />
        <Row kind="breastfeed" label={t('nextFeed')} className="md:border-l md:border-landing-border">
          <SlotBody slot={forecast.feed} {...shared} />
        </Row>
      </CardContent>
    </Card>
    </section>
  )
}

function PlanBadge() {
  const t = useTranslations('plan.locked')
  return (
    <Badge variant="secondary">
      <Lock aria-hidden="true" />
      {t('badge')}
    </Badge>
  )
}
