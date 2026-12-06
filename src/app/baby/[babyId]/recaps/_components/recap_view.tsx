import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowDown, ArrowUp, Check, ChevronLeft, Minus, MessageSquareQuote, Sparkles } from 'lucide-react'
import { UpgradeNote } from '@/components/upgrade_note'
import { CARE_KIND_CONFIG, CARE_TONE_CLASSES, type CareKind } from '@utils/care-events'
import { getDateFnsLocale, getLocaleTag } from '@utils/formatting'
import { formatCm, formatKg } from '@utils/health-format'
import type { RecapView } from '@utils/actions/recaps'
import type { RecapMetric } from '@utils/recaps-content'
import { cn } from '@utils/utils'
import { RecapPhotoGrid } from './recap_photo_grid'
import { RecapAdminActions } from './recap_admin_actions'

type Tile = { id: string; kind: CareKind | null; label: string; value: string; change?: { direction: 'up' | 'down' | 'same'; text: string; sr: string } }

function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <dl className="grid grid-cols-2 gap-2">
      {tiles.map((tile, i) => {
        const config = tile.kind ? CARE_KIND_CONFIG[tile.kind] : null
        const Icon = config?.icon
        const ChangeIcon = tile.change?.direction === 'up' ? ArrowUp : tile.change?.direction === 'down' ? ArrowDown : Minus
        return (
          <div
            key={tile.id}
            className={cn(
              'flex flex-col gap-1 rounded-2xl border border-landing-border bg-landing-surface p-3',
              tiles.length % 2 === 1 && i === tiles.length - 1 && 'col-span-2',
            )}
          >
            <dt className="flex items-center gap-2 text-xs text-muted-foreground">
              {config && Icon && (
                <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full', CARE_TONE_CLASSES[config.tone])}>
                  <Icon className="size-3.5" aria-hidden="true" />
                </span>
              )}
              <span>{tile.label}</span>
            </dt>
            <dd className="font-display text-xl font-semibold">{tile.value}</dd>
            {tile.change && (
              // Direction is information, not judgement: neutral colour, arrow plus words.
              <dd className="flex items-center gap-1 text-xs text-foreground">
                <ChangeIcon className="size-3.5" aria-hidden="true" />
                <span aria-hidden="true">{tile.change.text}</span>
                <span className="sr-only">{tile.change.sr}</span>
              </dd>
            )}
          </div>
        )
      })}
    </dl>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-3xl border border-landing-border bg-landing-surface p-4">
      <h2 id={id} className="mb-3 font-display text-xl font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export async function RecapPageView({ babyId, recap }: { babyId: string; recap: RecapView }) {
  const t = await getTranslations('recaps')
  const tMilestones = await getTranslations('milestones')
  const locale = await getLocale()
  const dateLocale = getDateFnsLocale(locale)
  const localeTag = getLocaleTag(locale)
  const { content } = recap

  const title = recap.kind === 'year'
    ? t('yearTitle', { name: recap.babyName, year: recap.year ?? 0 })
    : t('monthTitle', { name: recap.babyName, count: recap.monthIndex ?? 0 })
  const shortDate = (day: string) => format(parseISO(day), 'd MMM yyyy', { locale: dateLocale })
  const photoAlt = (photo: { caption: string | null; date: string }) =>
    photo.caption?.trim() || t('photoAlt', { name: recap.babyName, date: shortDate(photo.date) })

  const gridPhotos = content.photos.map((photo) => ({
    id: photo.id,
    url: photo.url,
    thumbnailUrl: photo.thumbnailUrl,
    mime_type: photo.mimeType,
    alt: photoAlt(photo),
  }))

  const signed = (delta: number, fmt: (abs: number) => string) => `${delta > 0 ? "+" : "−"}${fmt(Math.abs(delta))}`
  const metricTile = (id: string, label: string, metric: RecapMetric | null, fmt: (n: number) => string): Tile | null => {
    if (!metric) return null
    const change = metric.delta === null ? undefined : metric.delta === 0
      ? { direction: 'same' as const, text: t('growth.same'), sr: t('growth.same') }
      : {
        direction: metric.delta > 0 ? ('up' as const) : ('down' as const),
        text: signed(metric.delta, fmt),
        sr: t('growth.change', { delta: signed(metric.delta, fmt) }),
      }
    return { id, kind: null, label, value: fmt(metric.value), change }
  }
  const growthTiles = content.growth
    ? [
      metricTile('weight', t('growth.weight'), content.growth.weightG, (n) => formatKg(n, localeTag)),
      metricTile('length', t('growth.length'), content.growth.lengthMm, (n) => formatCm(n, localeTag)),
      metricTile('head', t('growth.head'), content.growth.headMm, (n) => formatCm(n, localeTag)),
    ].filter((tile): tile is Tile => tile !== null)
    : []

  const number = new Intl.NumberFormat(localeTag, { maximumFractionDigits: 1 })
  const trackerTiles: Tile[] = []
  if (content.tracker) {
    const tr = content.tracker
    const hours = Math.floor(tr.sleepMinutes / 60)
    const minutes = String(tr.sleepMinutes % 60).padStart(2, '0')
    trackerTiles.push({ id: 'feeds', kind: 'breastfeed', label: t('tracker.feeds'), value: number.format(tr.feeds) })
    if (tr.bottleMl !== null) trackerTiles.push({ id: 'bottle', kind: 'bottle', label: t('tracker.bottleMl'), value: t('tracker.bottleValue', { value: number.format(tr.bottleMl) }) })
    trackerTiles.push({ id: 'sleep', kind: 'sleep', label: t('tracker.sleepPerDay'), value: t('tracker.sleepValue', { hours, minutes }) })
    trackerTiles.push({ id: 'diapers', kind: 'diaper', label: t('tracker.diapers'), value: t('tracker.diapersValue', { wet: number.format(tr.wet), dirty: number.format(tr.dirty) }) })
  }

  const sectionNames = [t('sections.photos'), t('sections.firsts'), t('sections.growth'), t('sections.tracker')]

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-5 pb-10 sm:px-6 sm:pt-8 sm:pb-16 md:max-w-3xl">
        <Link href={`/baby/${babyId}/recaps`} className="touch-target relative inline-flex items-center gap-1 text-sm text-primary">
          <ChevronLeft className="size-4" aria-hidden="true" />
          {t('allRecaps')}
        </Link>

        <header className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-balance">{title}</h1>
          <p className="text-sm text-landing-muted">
            {t('periodRange', { start: shortDate(recap.periodStart), end: shortDate(recap.periodLastDay) })}
          </p>
        </header>

        {recap.isAdmin && recap.isFull && (
          <RecapAdminActions
            babyId={babyId}
            recapId={recap.id}
            pickerPhotos={content.pickerPhotos.map((photo) => ({ id: photo.id, thumbnailUrl: photo.thumbnailUrl ?? photo.url, alt: photoAlt(photo) }))}
            selectedIds={content.photos.filter((photo) => photo.postId).map((photo) => photo.id)}
            max={recap.photoLimit}
            hasPins={recap.hasPins}
            sharePhotoIds={recap.shareAlbumPhotoIds}
            shareLabel={title}
          />
        )}

        {!recap.isFull ? (
          // Free plan (billing on only): the preview, then what the full recap adds.
          <>
            {content.cover && (
              <div className="aspect-[4/3] overflow-hidden rounded-3xl bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={content.cover.thumbnailUrl ?? content.cover.url} alt={photoAlt(content.cover)} decoding="async" className="size-full object-cover" />
              </div>
            )}
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
              <span>{t('photoCount', { count: content.photoCount })}</span>
              {content.firsts.length > 0 && <span>{t('firstsCount', { count: content.firsts.length })}</span>}
            </p>
            <Section id="recap-included" title={t('includedInPro')}>
              <ul className="space-y-2 text-sm text-landing-muted">
                {sectionNames.map((name) => (
                  <li key={name} className="flex items-center gap-2">
                    <Check className="size-4 shrink-0" aria-hidden="true" />
                    {name}
                  </li>
                ))}
              </ul>
            </Section>
            <UpgradeNote title={t('upgradeTitle')} body={t('upgradeBody')} />
          </>
        ) : (
          <>
            {content.months && (
              <Section id="recap-months" title={t('sections.months')}>
                <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {content.months.map(({ month, cover }) => {
                    const name = format(parseISO(`${month}-01`), 'LLLL', { locale: dateLocale })
                    return (
                      <li key={month} className="relative aspect-square overflow-hidden rounded-2xl bg-muted">
                        {cover ? (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={cover.thumbnailUrl ?? cover.url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2 pt-6 pb-1.5 text-xs text-white capitalize">{name}</span>
                          </>
                        ) : (
                          <span className="flex size-full items-end p-2 text-xs text-landing-muted capitalize">{name}</span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </Section>
            )}

            {gridPhotos.length > 0 && (
              <Section id="recap-photos" title={t('sections.photos')}>
                <RecapPhotoGrid photos={gridPhotos} lightboxAlt={t('sections.photos')} />
              </Section>
            )}

            {content.firsts.length > 0 && (
              <Section id="recap-firsts" title={t('sections.firsts')}>
                <ul className="divide-y divide-landing-border">
                  {content.firsts.map((first) => {
                    const body = (
                      <>
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent">
                          {first.kind === 'milestone'
                            ? <Sparkles className="size-4" aria-hidden="true" />
                            : <MessageSquareQuote className="size-4" aria-hidden="true" />}
                        </span>
                        <span className="min-w-0 flex-1 text-sm font-medium break-words">
                          {first.kind === 'milestone'
                            ? tMilestones(first.milestoneType)
                            : <span className="line-clamp-3">{first.text}</span>}
                        </span>
                        <span className="shrink-0 text-xs text-landing-muted">{format(parseISO(first.date), 'd MMM', { locale: dateLocale })}</span>
                      </>
                    )
                    return (
                      <li key={`${first.kind}-${first.id}`}>
                        {first.kind === 'anecdote' ? (
                          <Link href={`/baby/${babyId}/anecdotes`} className="flex min-h-11 items-center gap-3 py-2">{body}</Link>
                        ) : (
                          <div className="flex min-h-11 items-center gap-3 py-2">{body}</div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </Section>
            )}

            {growthTiles.length > 0 && (
              <Section id="recap-growth" title={t('sections.growth')}>
                <Tiles tiles={growthTiles} />
              </Section>
            )}

            {trackerTiles.length > 0 && content.tracker && (
              <Section id="recap-tracker" title={t('sections.tracker')}>
                <Tiles tiles={trackerTiles} />
                <p className="mt-2 text-xs text-landing-muted">{t('tracker.basedOn', { count: content.tracker.days })}</p>
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
