import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { ChevronLeft } from 'lucide-react'

// Shared header of the admin sub-pages: back link to the hub, then the area title as the page h1.
export async function AdminSubpageHeader({ babyId, title }: { babyId: string; title: string }) {
  const t = await getTranslations('admin')

  return (
    <header>
      <Link
        href={`/baby/${babyId}/admin`}
        className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ChevronLeft className="size-4" aria-hidden />
        {t('back')}
      </Link>
      <h1 className="font-display text-2xl font-semibold sm:text-3xl">{title}</h1>
    </header>
  )
}
