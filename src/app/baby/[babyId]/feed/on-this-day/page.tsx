import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import { getLocale, getTranslations } from 'next-intl/server'
import { CalendarHeart } from 'lucide-react'
import { redirect } from 'next/navigation'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getOnThisDay } from '@/utils/actions/on_this_day'
import { UpgradeNote } from '@/components/upgrade_note'
import { getDateFnsLocale } from '@utils/formatting'
import { cn } from '@utils/utils'
import { DayNav } from './_components/day_nav'
import { MemoryCard } from './_components/memory_card'
import { agoLabel, groupByAgo } from '../_components/on_this_day_parts'

export default async function OnThisDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ babyId: string }>
  searchParams: Promise<{ date?: string }>
}) {
  const { babyId } = await params
  const { date } = await searchParams
  const feedHref = `/baby/${babyId}/feed`
  const baseHref = `${feedHref}/on-this-day`

  await assertPageAccess(babyId, 'feed')

  const data = await getOnThisDay(babyId, date)
  // Not a member with circle access: the feed shows its own pending notice.
  if (!data) redirect(feedHref)
  // Browsing other days is the full plan's; the loader ignores `date` otherwise.
  if (!data.isFull && date && date !== data.today) redirect(baseHref)

  const t = await getTranslations('onThisDay')
  const dateLocale = getDateFnsLocale(await getLocale())
  const dayLabel = format(parseISO(data.day), 'EEEE d MMMM', { locale: dateLocale })
  const groups = groupByAgo(data.items)

  return (
    <div className="text-landing-foreground">
      <div className={cn('mx-auto max-w-2xl space-y-4 px-4 pt-5 pb-10 sm:px-6 sm:pt-8 sm:pb-16', data.isFull && 'md:max-w-4xl')}>
        <h1 className="sr-only">{t('pageTitle', { date: dayLabel })}</h1>
        <Link href={feedHref} className="touch-target relative inline-flex text-sm text-primary">
          {t('backToFeed')}
        </Link>

        {data.isFull ? (
          <DayNav babyId={babyId} day={data.day} today={data.today} />
        ) : (
          <h2 className="text-center font-display text-lg font-semibold">{t('today')}</h2>
        )}

        {data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <CalendarHeart className="size-10 text-landing-camel" aria-hidden="true" />
            <p className="font-display text-lg">{t('emptyDay')}</p>
            {data.day !== data.today && (
              <Link href={baseHref} className="touch-target relative text-sm text-primary">
                {t('backToToday')}
              </Link>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.key} aria-labelledby={`otd-page-${group.key}`} className="space-y-2">
              <h3 id={`otd-page-${group.key}`} className="text-sm font-medium text-landing-muted">{agoLabel(t, group.ago)}</h3>
              <ul className={cn('grid gap-4', data.isFull && 'md:grid-cols-2')}>
                {group.items.map((item) => (
                  <li key={`${item.kind}-${item.id}`}>
                    <MemoryCard item={item} />
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}

        {!data.isFull && (
          <div className="space-y-3">
            {data.hiddenCount > 0 && <p className="text-sm text-landing-muted">{t('moreItems', { count: data.hiddenCount })}</p>}
            <UpgradeNote title={t('upgradeTitle')} body={t('upgradeBody')} />
          </div>
        )}
      </div>
    </div>
  )
}
