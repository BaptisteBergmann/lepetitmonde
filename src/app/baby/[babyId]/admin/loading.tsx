import { getTranslations } from 'next-intl/server'

// Mirrors the hub (title block, invite button, 5 cards at their real height) so nothing jumps.
export default async function Loading() {
  const t = await getTranslations('common')

  return (
    <div role="status" aria-live="polite" className="text-landing-foreground">
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-12 motion-safe:animate-pulse">
        <div className="h-3 w-24 rounded bg-muted/70" />
        <div className="mt-2 h-8 w-56 rounded-lg bg-muted/70" />
        <div className="mt-4 h-11 w-full rounded-xl bg-muted/70 sm:w-44" />
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[76px] rounded-2xl bg-muted/70" />
          ))}
        </div>
      </div>
    </div>
  )
}
