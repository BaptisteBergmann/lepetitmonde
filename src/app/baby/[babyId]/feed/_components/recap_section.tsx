import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { logger } from '@utils/logger'
import { getFeedRecapCard } from '@utils/actions/recaps'
import { RecapCard } from './recap_card'

// Streams in its own Suspense boundary so the posts never wait for it. Errors are logged
// and render nothing: a missing recap card must never break the feed. Once the card's
// window is over, a quiet link keeps the recaps list reachable.
export async function RecapSection({ babyId }: { babyId: string }) {
  let data
  try {
    data = await getFeedRecapCard(babyId)
  } catch (err) {
    logger.child({ function: RecapSection.name, babyId }).error(err, "Error loading recap card")
    return null
  }
  if (!data) return null
  if (data.card) return <RecapCard babyId={babyId} card={data.card} />
  if (!data.hasRecaps) return null

  const t = await getTranslations('recaps')
  return (
    <Link href={`/baby/${babyId}/recaps`} className="touch-target relative mb-2 inline-flex text-sm text-primary">
      {t('allRecaps')}
    </Link>
  )
}
