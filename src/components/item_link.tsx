import { ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'

// A plain <a> rather than next/link on purpose: next/link prefetches, and a
// prefetched /go link would count as a click. The visible domain and the
// "affiliate link" label are what keep the redirect from being cloaked.
export default function ItemLink({ href, domain, isAffiliate }: { href: string; domain: string; isAffiliate: boolean }) {
  const t = useTranslations('inventory')

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-primary underline underline-offset-2"
      >
        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{t('openLink')}</span>
        <span className="font-normal text-landing-muted">· {domain}</span>
        <span className="sr-only">{t('opensInNewTab')}</span>
      </a>
      {isAffiliate && (
        <Badge variant="outline" className="border-landing-border text-xs text-landing-muted">
          {t('affiliateLabel')}
        </Badge>
      )}
    </div>
  )
}
