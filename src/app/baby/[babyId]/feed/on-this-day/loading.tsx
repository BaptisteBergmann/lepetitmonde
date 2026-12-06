import { getTranslations } from 'next-intl/server'

// Nav skeleton + two cards, same shell as page.tsx.
export default async function Loading() {
  const t = await getTranslations('onThisDay')

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto max-w-2xl px-4 pt-5 pb-10 sm:px-6 sm:pt-8 sm:pb-16">
        <div role="status" aria-live="polite">
          <span className="sr-only">{t('loading')}</span>
          <div aria-hidden className="space-y-4 animate-pulse motion-reduce:animate-none">
            <div className="flex items-center justify-between gap-2">
              <div className="size-11 rounded-2xl bg-landing-border" />
              <div className="h-5 w-40 rounded-full bg-landing-border" />
              <div className="size-11 rounded-2xl bg-landing-border" />
            </div>
            {[0, 1].map((i) => (
              <div key={i} className="overflow-hidden rounded-3xl border border-landing-border bg-landing-surface">
                <div className="aspect-[4/3] bg-landing-background" />
                <div className="space-y-3 p-4">
                  <div className="h-3.5 w-3/4 rounded-full bg-landing-border" />
                  <div className="h-3 w-24 rounded-full bg-landing-border" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
