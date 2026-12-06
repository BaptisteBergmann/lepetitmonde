import Link from 'next/link'
import { Sparkles } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@utils/utils'

// Shared "there is more on a paid plan" teaser (On this day, recaps...). An
// invitation, not a lock: nothing the family owns is hidden behind it. Show at
// most one per page, never in a modal.
//
// There is no pricing page yet: without `href` the button is not rendered at
// all (never a dead button), only the text. Pass `cta` and `href` together.
export function UpgradeNote({
  title,
  body,
  cta,
  href,
  className,
}: {
  title: string
  body: string
  cta?: string
  href?: string
  className?: string
}) {
  return (
    <div className={cn('flex items-start gap-3 rounded-2xl border border-landing-border bg-muted/60 px-3 py-2.5', className)}>
      <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1 text-sm text-landing-muted">
        <p className="font-medium text-landing-foreground">{title}</p>
        <p>{body}</p>
        {cta && href && (
          <Link href={href} className={cn(buttonVariants({ variant: 'outline' }), 'mt-1 h-11 sm:h-9')}>
            {cta}
          </Link>
        )}
      </div>
    </div>
  )
}
