import { getTranslations } from 'next-intl/server'

// One skeleton for all five admin sub-routes, matching the sub-page container and header.
export async function AdminSubpageSkeleton() {
  const t = await getTranslations('common')

  return (
    <div role="status" aria-live="polite" className="text-landing-foreground">
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12 motion-safe:animate-pulse">
        <div className="h-5 w-36 rounded bg-muted/70" />
        <div className="mt-3 h-8 w-48 rounded-lg bg-muted/70" />
        <div className="mt-4 space-y-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-36 rounded-2xl bg-muted/70" />
          ))}
        </div>
      </div>
    </div>
  )
}
