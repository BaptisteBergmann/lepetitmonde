import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { buttonVariants } from '@/components/ui/button'
import { UpgradeNote } from '@/components/upgrade_note'
import { cn } from '@utils/utils'
import type { RecapCardData } from '@utils/actions/recaps'

// No client JS: the whole card is one link and the CTA is a styled span inside it (a
// nested link would be invalid). Only counts the viewer can already see are shown, so the
// preview is the same for every plan and never reveals growth or tracker data.
export async function RecapCard({ babyId, card }: { babyId: string; card: RecapCardData }) {
  const t = await getTranslations('recaps')
  const title = card.kind === 'year'
    ? t('yearTitle', { name: card.babyName, year: card.year ?? 0 })
    : t('monthTitle', { name: card.babyName, count: card.monthIndex ?? 0 })

  return (
    <div className="mb-4">
      <Link
        href={card.href}
        className="group block overflow-hidden rounded-3xl border border-landing-border bg-landing-surface text-landing-foreground shadow-sm transition-shadow hover:shadow-md motion-reduce:transition-none"
      >
        <div className="relative aspect-[4/3] bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={card.cover.thumbnailUrl ?? card.cover.url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent p-4 pt-12">
            <p className="font-display text-2xl font-semibold text-balance text-white">{title}</p>
          </div>
        </div>
        <div className="space-y-3 p-4">
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-landing-muted">
            <span className="font-medium text-landing-foreground">{t('photoCount', { count: card.photoCount })}</span>
            {card.firstsCount > 0 && (
              <span className="font-medium text-landing-foreground">{t('firstsCount', { count: card.firstsCount })}</span>
            )}
          </p>
          <span className={cn(buttonVariants({ variant: 'default' }), 'flex h-11 w-full')}>{t('cardCta')}</span>
        </div>
      </Link>
      {!card.isFull && <UpgradeNote className="mt-3" title={t('upgradeTitle')} body={t('upgradeBody')} />}
      <Link href={`/baby/${babyId}/recaps`} className="touch-target relative mt-1 inline-flex text-sm text-primary">
        {t('allRecaps')}
      </Link>
    </div>
  )
}
