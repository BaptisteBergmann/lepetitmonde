'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useOnline } from '@/components/use_online'
import ShareModal from '../../albums/_components/share_modal'
import { RecapPhotoPicker, type PickerPhoto } from './recap_photo_picker'

// Admin-only controls, rendered only for a full recap. The share dialog is the album one
// (same expiry choices, caps and access log), told that only photos leave the app.
export function RecapAdminActions({
  babyId,
  recapId,
  pickerPhotos,
  selectedIds,
  max,
  hasPins,
  sharePhotoIds,
  shareLabel,
}: {
  babyId: string
  recapId: string
  pickerPhotos: PickerPhoto[]
  selectedIds: string[]
  max: number
  hasPins: boolean
  sharePhotoIds: string[]
  shareLabel: string
}) {
  const t = useTranslations('recaps')
  const online = useOnline()
  const [sharing, setSharing] = useState(false)

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {pickerPhotos.length > 0 && (
          <RecapPhotoPicker
            babyId={babyId}
            recapId={recapId}
            photos={pickerPhotos}
            initialSelected={selectedIds}
            max={max}
            hasPins={hasPins}
          />
        )}
        {sharePhotoIds.length > 0 && (
          <Button type="button" variant="outline" className="h-11 cursor-pointer gap-2 rounded-2xl" disabled={!online} onClick={() => setSharing(true)}>
            <Share2 className="size-4" aria-hidden="true" />
            {t('share')}
          </Button>
        )}
      </div>
      {!online && <p role="status" className="text-sm text-muted-foreground">{t('offline')}</p>}

      {sharing && (
        <ShareModal
          babyId={babyId}
          target={{ kind: 'photos', photoIds: sharePhotoIds }}
          onClose={() => setSharing(false)}
          description={t('shareOnlyPhotos')}
          defaultLabel={shareLabel}
        />
      )}
    </div>
  )
}
