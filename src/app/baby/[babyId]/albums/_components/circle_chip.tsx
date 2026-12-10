import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Lock, Users } from 'lucide-react'
import { cn } from '@utils/utils'

// Compact "who can see this" chip drawn over a photo tile. Decorative: the tile button's
// aria-label carries the same information (see circleChipAria), so it is aria-hidden.
// A plain span rather than Badge: Badge variants are theme-coloured and unreadable over photos.
export function CircleChip({
  circleIds,
  circleNames,
  className,
}: {
  circleIds: string[]
  circleNames: Map<string, string>
  className?: string
}) {
  const t = useTranslations('albums')

  let content: ReactNode
  if (circleIds.length === 0) {
    content = (
      <>
        <Lock className="h-3 w-3 shrink-0" />
        <span className="truncate">{t('circleChip.adminOnly')}</span>
      </>
    )
  } else if (circleIds.length === 1) {
    content = <span className="truncate">{circleNames.get(circleIds[0]) ?? t('circleFallback')}</span>
  } else {
    content = (
      <>
        <Users className="h-3 w-3 shrink-0" />
        <span className="truncate">{t('circleChip.count', { count: circleIds.length })}</span>
      </>
    )
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute bottom-1 left-1 right-1 flex w-fit max-w-[calc(100%-0.5rem)] items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-[11px] font-medium leading-none text-white backdrop-blur-sm',
        className,
      )}
    >
      {content}
    </span>
  )
}

// Spoken equivalent of the chip, appended to the tile's aria-label.
export function useCircleChipAria(circleNames: Map<string, string>) {
  const t = useTranslations('albums')
  return (circleIds: string[]) => {
    if (circleIds.length === 0) return t('circleChip.ariaAdminOnly')
    const names = circleIds.map((id) => circleNames.get(id) ?? t('circleFallback')).join(', ')
    return circleIds.length === 1
      ? t('circleChip.aria', { names })
      : t('circleChip.ariaCount', { count: circleIds.length, names })
  }
}
