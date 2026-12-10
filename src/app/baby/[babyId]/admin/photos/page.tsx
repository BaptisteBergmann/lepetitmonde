import { getTranslations } from 'next-intl/server'
import { assertPageAccess } from '@/utils/actions/page_settings'
import { getPendingSubmissions } from '@/utils/actions/photo_submissions'
import { getAlbumOptions } from '@/utils/actions/albums'
import { getCircles } from '@/utils/actions/circles'
import { AdminSubpageHeader } from '../_components/admin_subpage_header'
import ReviewSubmissions from '../_components/review_submissions'

export default async function AdminPhotosPage({ params }: { params: Promise<{ babyId: string }> }) {
  const { babyId } = await params
  // Before any data call: non-admins must not receive pending items or album names.
  await assertPageAccess(babyId, 'admin')
  const t = await getTranslations('admin')
  const [items, albums, circles] = await Promise.all([
    getPendingSubmissions(babyId),
    getAlbumOptions(babyId),
    getCircles(babyId),
  ])

  return (
    <div className="text-landing-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        <AdminSubpageHeader babyId={babyId} title={t('photos.title')} />
        <ReviewSubmissions babyId={babyId} items={items} albums={albums} circles={circles} />
      </div>
    </div>
  )
}
