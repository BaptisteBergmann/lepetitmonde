import { logger } from '@utils/logger'
import { getOnThisDay } from '@utils/actions/on_this_day'
import { OnThisDayCard } from './on_this_day_card'

// Streams in its own Suspense boundary so the posts never wait for it. A
// missing memory card must never break the feed: errors are logged and render
// nothing, and so does a day with no memories (no empty card).
export async function OnThisDaySection({ babyId }: { babyId: string }) {
  let data
  try {
    data = await getOnThisDay(babyId)
  } catch (err) {
    logger.child({ function: OnThisDaySection.name, babyId }).error(err, "Error loading On this day card")
    return null
  }
  if (!data || data.items.length === 0) return null
  return <OnThisDayCard babyId={babyId} data={data} />
}
