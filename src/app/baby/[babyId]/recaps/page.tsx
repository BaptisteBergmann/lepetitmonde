import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import { getLocale, getTranslations } from 'next-intl/server'
import { BookHeart, ChevronLeft, Info } from 'lucide-react'
import { redirect } from 'next/navigation'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { listRecaps } from '@/utils/actions/recaps'
import { getDateFnsLocale } from '@utils/formatting'

export default async function RecapsPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  const feedHref = `/baby/${babyId}/feed`

  await assertPageAccess(babyId, 'feed')

  const data = await listRecaps(babyId)
  // Not a member with feed access: the feed shows its own notice.
  if (!data) redirect(feedHref)

  const t = await getTranslations('recaps')
  const dateLocale = getDateFnsLocale(await getLocale())
  const shortDate = (day: string) => format(parseISO(day), 'd MMM yyyy', { locale: dateLocale })

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-5 pb-10 sm:px-6 sm:pt-8 sm:pb-16">
        <Link href={feedHref} className="touch-target relative inline-flex items-center gap-1 text-sm text-primary">
          <ChevronLeft className="size-4" aria-hidden="true" />
          {t('backToFeed')}
        </Link>
        <h1 className="font-display text-3xl font-semibold">{t('listTitle')}</h1>

        {data.needsBirthDate && (
          <Link
            href={`/baby/${babyId}/health`}
            className="flex items-start gap-3 rounded-2xl border border-landing-border bg-muted/60 px-3 py-2.5 text-sm text-landing-muted"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {t('needsBirthDate', { name: data.babyName })}{' '}
              <span className="font-medium text-primary">{t('needsBirthDateLink')}</span>
            </span>
          </Link>
        )}

        {data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <BookHeart className="size-10 text-landing-camel" aria-hidden="true" />
            <p className="font-display text-lg">{t('listEmpty', { name: data.babyName })}</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {data.items.map((item) => (
              <li key={item.id}>
                <Link
                  href={item.href}
                  className="flex min-h-20 gap-3 rounded-3xl border border-landing-border bg-landing-surface p-3 transition-shadow hover:shadow-sm motion-reduce:transition-none"
                >
                  <span className="size-16 shrink-0 overflow-hidden rounded-2xl bg-muted">
                    {item.cover && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.cover.thumbnailUrl ?? item.cover.url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 self-center">
                    <span className="block font-display text-base font-semibold text-balance">
                      {item.kind === 'year'
                        ? t('yearTitle', { name: data.babyName, year: item.year ?? 0 })
                        : t('monthTitle', { name: data.babyName, count: item.monthIndex ?? 0 })}
                    </span>
                    <span className="block text-sm text-landing-muted">
                      {t('periodRange', { start: shortDate(item.periodStart), end: shortDate(item.periodLastDay) })}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
