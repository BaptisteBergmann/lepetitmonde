import type { LucideIcon } from 'lucide-react'
import { CARE_KIND_CONFIG, CARE_TONE_CLASSES, type CareKind } from '@utils/care-events'
import { cn } from '@utils/utils'

// Section recognisable by icon and word, not color alone. Pass `kind` for a tracker kind (its icon
// and tone) or `icon` for a neutral section that isn't about one kind (e.g. typical ranges).
export function SectionHeading({ kind, icon, label }: { kind?: CareKind; icon?: LucideIcon; label: string }) {
  const config = kind ? CARE_KIND_CONFIG[kind] : null
  const Icon = config?.icon ?? icon
  return (
    <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      <span className={cn('flex size-7 items-center justify-center rounded-full', config ? CARE_TONE_CLASSES[config.tone] : 'bg-muted text-foreground')}>
        {Icon && <Icon className="size-4" aria-hidden="true" />}
      </span>
      {label}
    </h2>
  )
}
