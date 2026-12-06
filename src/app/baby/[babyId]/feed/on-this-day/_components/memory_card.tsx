import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import { getLocale, getTranslations } from 'next-intl/server'
import { MessageSquareQuote } from 'lucide-react'
import { getDateFnsLocale } from '@utils/formatting'
import { cn } from '@utils/utils'
import type { OnThisDayItem } from '@utils/on-this-day'
import { MediaTile } from '../../_components/on_this_day_parts'

// One memory on the full page: the whole card links to the item.
export async function MemoryCard({ item }: { item: OnThisDayItem }) {
  const t = await getTranslations('onThisDay')
  const dateLocale = getDateFnsLocale(await getLocale())
  const label = item.kind === 'anecdote' ? t('anecdoteLabel')
    : item.kind === 'story' ? t('storyLabel')
    : item.kind === 'album' ? t('albumLabel')
    : null
  const shown = item.media.slice(0, 3)
  const extra = item.media.length - shown.length

  return (
    <Link
      href={item.href}
      className="block overflow-hidden rounded-3xl border border-landing-border bg-landing-surface text-landing-foreground shadow-sm transition-colors hover:bg-muted/40 motion-reduce:transition-none"
    >
      {shown.length === 1 && (
        <MediaTile media={shown[0]} videoLabel={t('videoSr')} className="aspect-[4/3] w-full" />
      )}
      {shown.length >= 2 && (
        <div className={cn('grid grid-cols-2 gap-0.5', shown.length === 2 && 'aspect-[2/1]')}>
          {shown.map((media, index) => (
            <div key={index} className={cn('relative', shown.length === 3 && index === 0 && 'col-span-2 aspect-[2/1]', shown.length === 3 && index > 0 && 'aspect-square')}>
              <MediaTile media={media} videoLabel={t('videoSr')} className="size-full" />
              {extra > 0 && index === shown.length - 1 && (
                <span className="absolute right-1.5 bottom-1.5 rounded-full bg-black/60 px-2 text-xs text-white">
                  <span aria-hidden="true">+{extra}</span>
                  <span className="sr-only">{t('moreMedia', { count: extra })}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="flex items-start gap-3 p-4">
        {shown.length === 0 && <MessageSquareQuote className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        <div className="min-w-0 flex-1 space-y-1">
          {item.text && <p className="line-clamp-4 text-sm break-words">{item.text}</p>}
          <p className="flex flex-wrap gap-x-1 text-xs text-landing-muted">
            {label && <span>{label} ·</span>}
            <span>{format(parseISO(item.date), 'd MMM yyyy', { locale: dateLocale })}</span>
          </p>
        </div>
      </div>
    </Link>
  )
}
