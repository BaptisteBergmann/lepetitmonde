'use client'

import { useTranslations } from 'next-intl'
import { ExternalLink, HeartHandshake, Info } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { NORM_SOURCES } from '@utils/care-norms'

// A Dialog rather than a popover: a list of source links is too cramped for an anchored popover on a phone.
export function ForecastMethodDialog() {
  const t = useTranslations('tracker.forecast')
  const tNorms = useTranslations('tracker.norms')
  const tA11y = useTranslations('a11y')
  const linked = NORM_SOURCES.filter((source) => source.url !== null)

  return (
    <Dialog>
      <DialogTrigger
        render={<Button type="button" variant="ghost" size="icon-lg" aria-label={t('method.open')} className="shrink-0 cursor-pointer" />}
      >
        <Info className="size-4" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] gap-4">
        <DialogHeader>
          <DialogTitle>{t('method.title')}</DialogTitle>
          <DialogDescription>{t('method.body')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <p className="text-sm text-muted-foreground">{t('method.wakeWindows')}</p>
          <div className="space-y-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('sources')}</h3>
            <ul>
              {linked.map((source) => (
                <li key={source.id}>
                  <a
                    href={source.url!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 items-center justify-between gap-2 text-sm underline-offset-4 hover:underline"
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
          </div>
          <p className="flex items-start gap-2 rounded-2xl bg-muted p-3 text-sm">
            <HeartHandshake className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {t('disclaimer')}
          </p>
        </div>
        <DialogClose className={buttonVariants({ variant: 'outline', className: 'h-11 w-full cursor-pointer' })}>
          {tA11y('close')}
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
