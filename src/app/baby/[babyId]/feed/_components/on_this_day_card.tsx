import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import { getLocale, getTranslations } from 'next-intl/server'
import { CalendarHeart, ChevronRight, MessageSquareQuote } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { UpgradeNote } from '@/components/upgrade_note'
import { getDateFnsLocale } from '@utils/formatting'
import { cn } from '@utils/utils'
import type { OnThisDayItem, OnThisDayResult } from '@utils/on-this-day'
import { MediaTile, agoLabel, groupByAgo } from './on_this_day_parts'

// Rows shown in the feed; the rest sits behind "See all".
const CARD_ROWS = 4

export async function OnThisDayCard({ babyId, data }: { babyId: string; data: OnThisDayResult }) {
  const t = await getTranslations('onThisDay')
  const dateLocale = getDateFnsLocale(await getLocale())
  const pageHref = `/baby/${babyId}/feed/on-this-day`
  const rows = data.isFull ? data.items.slice(0, CARD_ROWS) : data.items
  const typeLabel = (kind: OnThisDayItem['kind']) =>
    kind === 'anecdote' ? t('anecdoteLabel') : kind === 'story' ? t('storyLabel') : kind === 'album' ? t('albumLabel') : null

  return (
    <section aria-labelledby="on-this-day-title" className="overflow-hidden rounded-3xl border border-landing-border bg-landing-surface p-4 text-landing-foreground shadow-sm">
      <Link href={pageHref} className="-mx-1 flex min-h-11 items-center gap-2 rounded-xl px-1">
        <CalendarHeart className="size-5 text-primary" aria-hidden="true" />
        <h2 id="on-this-day-title" className="flex-1 font-display text-lg font-semibold">{t('title')}</h2>
        <ChevronRight className="size-4 text-landing-muted" aria-hidden="true" />
      </Link>

      {groupByAgo(rows).map((group) => (
        <div key={group.key}>
          <h3 id={`otd-${group.key}`} className="mt-3 text-sm font-medium text-landing-muted">{agoLabel(t, group.ago)}</h3>
          <ul className="mt-1 flex flex-col gap-2">
            {group.items.map((item) => {
              const first = item.media[0]
              const label = typeLabel(item.kind)
              return (
                <li key={`${item.kind}-${item.id}`}>
                  <Link
                    href={item.href}
                    aria-describedby={`otd-${group.key}`}
                    className="-mx-2 flex min-h-16 items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-muted/60 active:bg-muted motion-reduce:transition-none"
                  >
                    <span className={cn('relative size-16 shrink-0 overflow-hidden rounded-2xl', item.kind === 'story' && 'ring-2 ring-primary')}>
                      {first ? (
                        <MediaTile media={first} videoLabel={t('videoSr')} className="size-16" />
                      ) : (
                        <span className="flex size-16 items-center justify-center bg-muted">
                          <MessageSquareQuote className="size-5 text-muted-foreground" aria-hidden="true" />
                        </span>
                      )}
                      {item.media.length > 1 && (
                        <span className="absolute right-1 bottom-1 rounded-full bg-black/60 px-1.5 text-[11px] text-white">
                          <span aria-hidden="true">+{item.media.length - 1}</span>
                          <span className="sr-only">{t('moreMedia', { count: item.media.length - 1 })}</span>
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      {item.text && <span className="line-clamp-2 text-sm font-medium break-words">{item.text}</span>}
                      <span className="flex flex-wrap gap-x-1 text-xs text-landing-muted">
                        {label && <span>{label} ·</span>}
                        <span>{format(parseISO(item.date), 'd MMM yyyy', { locale: dateLocale })}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}

      {data.isFull && data.items.length > CARD_ROWS && (
        <Link href={pageHref} className={cn(buttonVariants({ variant: 'ghost' }), 'mt-2 h-11 w-full justify-center text-primary')}>
          {t('seeAllCount', { count: data.items.length })}
        </Link>
      )}

      {!data.isFull && (
        <div className="mt-3 space-y-3">
          {data.hiddenCount > 0 && <p className="text-sm text-landing-muted">{t('moreItems', { count: data.hiddenCount })}</p>}
          <UpgradeNote title={t('upgradeTitle')} body={t('upgradeBody')} />
        </div>
      )}
    </section>
  )
}
