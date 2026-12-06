import { getTranslations } from 'next-intl/server'

// Shared by the three loading.tsx files: title bar, photo grid and two section cards, in
// the same shell as the pages so nothing jumps when the content lands.
export async function RecapSkeleton() {
  const t = await getTranslations('recaps')

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto max-w-2xl px-4 pt-5 pb-10 sm:px-6 sm:pt-8 sm:pb-16 md:max-w-3xl">
        <div role="status" aria-live="polite">
          <span className="sr-only">{t('loading')}</span>
          <div aria-hidden className="space-y-4 animate-pulse motion-reduce:animate-none">
            <div className="h-4 w-32 rounded-full bg-landing-border" />
            <div className="h-8 w-3/4 rounded-full bg-landing-border" />
            <div className="grid grid-cols-2 gap-1.5">
              <div className="col-span-2 aspect-[4/3] rounded-2xl bg-landing-border" />
              <div className="aspect-square rounded-2xl bg-landing-border" />
              <div className="aspect-square rounded-2xl bg-landing-border" />
            </div>
            {[0, 1].map((i) => (
              <div key={i} className="space-y-3 rounded-3xl border border-landing-border bg-landing-surface p-4">
                <div className="h-5 w-40 rounded-full bg-landing-border" />
                <div className="h-3.5 w-full rounded-full bg-landing-border" />
                <div className="h-3.5 w-2/3 rounded-full bg-landing-border" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
