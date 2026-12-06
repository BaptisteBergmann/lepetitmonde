import { notFound } from 'next/navigation'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getRecap } from '@/utils/actions/recaps'
import { RecapPageView } from '@/app/baby/[babyId]/recaps/_components/recap_view'

export default async function MonthRecapPage({ params }: { params: Promise<{ babyId: string; month: string }> }) {
  const { babyId, month } = await params

  await assertPageAccess(babyId, 'feed')

  const recap = await getRecap(babyId, 'month', month)
  if (!recap) notFound()

  return <RecapPageView babyId={babyId} recap={recap} />
}
