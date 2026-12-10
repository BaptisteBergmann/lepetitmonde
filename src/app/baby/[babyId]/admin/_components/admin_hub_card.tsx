import type { ReactNode } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'

type AdminHubCardProps = {
  href: string
  icon: ReactNode
  title: string
  // null: the count failed; the card still links, just without a summary line.
  summary: string | null
  // Needs-attention count; hidden at 0. aria-hidden since the summary already says it in words.
  badge?: number | null
}

export function AdminHubCard({ href, icon, title, summary, badge }: AdminHubCardProps) {
  return (
    <Link
      href={href}
      className="flex min-h-[76px] items-center gap-3.5 rounded-2xl border border-landing-border bg-landing-surface p-4 motion-safe:transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-landing-background"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="font-display text-base font-semibold text-landing-foreground">{title}</span>
          {badge ? (
            <span aria-hidden className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
              {badge}
            </span>
          ) : null}
        </span>
        {summary && <span className="block text-sm text-landing-muted">{summary}</span>}
      </span>
      <ChevronRight className="size-5 shrink-0 text-landing-muted" aria-hidden />
    </Link>
  )
}
