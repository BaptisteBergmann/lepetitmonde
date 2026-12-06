import { Info } from 'lucide-react'
import { useTranslations } from 'next-intl'

// Rendered only when the page actually shows an affiliate link, so families
// without Amazon links (or who opted out) never see it.
export default function AffiliateDisclosure() {
  const t = useTranslations('inventory')

  return (
    <div className="mt-6 flex gap-2 text-xs text-landing-muted">
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="space-y-1">
        <p>{t('affiliateExplainer')}</p>
        <p>{t('amazonDisclosure')}</p>
      </div>
    </div>
  )
}
