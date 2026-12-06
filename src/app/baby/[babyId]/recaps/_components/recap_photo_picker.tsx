'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, Loader2, Pencil } from 'lucide-react'
import { Modal } from '@/components/modal'
import { Button } from '@/components/ui/button'
import { useOnline } from '@/components/use_online'
import { setRecapPhotos } from '@utils/actions/recaps'
import { cn } from '@utils/utils'

export type PickerPhoto = { id: string; thumbnailUrl: string; alt: string }

export function RecapPhotoPicker({
  babyId,
  recapId,
  photos,
  initialSelected,
  max,
  hasPins,
}: {
  babyId: string
  recapId: string
  photos: PickerPhoto[]
  initialSelected: string[]
  max: number
  hasPins: boolean
}) {
  const t = useTranslations('recaps')
  const router = useRouter()
  const online = useOnline()
  const counterId = useId()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string[]>(initialSelected)
  const [pending, startTransition] = useTransition()

  const changed = selected.length !== initialSelected.length || selected.some((id) => !initialSelected.includes(id))
  const canSave = online && !pending && selected.length > 0 && changed

  const toggle = (id: string) =>
    setSelected((current) => current.includes(id) ? current.filter((x) => x !== id) : current.length >= max ? current : [...current, id])

  const save = (ids: string[]) => {
    startTransition(async () => {
      try {
        await setRecapPhotos(babyId, recapId, ids)
        toast.success(t('photosSaved'))
        setOpen(false)
        router.refresh()
      } catch (err) {
        // The dialog stays open with the selection intact.
        toast.error(err instanceof Error && err.message ? err.message : t('photosSaveError'))
      }
    })
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-11 cursor-pointer gap-2 rounded-2xl"
        disabled={!online}
        onClick={() => { setSelected(initialSelected); setOpen(true) }}
      >
        <Pencil className="size-4" aria-hidden="true" />
        {t('editPhotos')}
      </Button>

      {open && (
        <Modal onClose={() => setOpen(false)} dismissible={!pending} title={t('editPhotos')}>
          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            <p className="text-sm text-landing-muted">{t('editPhotosHint', { max })}</p>
            <ul className="grid grid-cols-3 gap-1.5">
              {photos.map((photo) => {
                const isSelected = selected.includes(photo.id)
                return (
                  <li key={photo.id} className="aspect-square">
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={photo.alt}
                      onClick={() => toggle(photo.id)}
                      className={cn(
                        'relative size-full cursor-pointer overflow-hidden rounded-xl bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isSelected && 'ring-2 ring-primary',
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.thumbnailUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                      {isSelected && (
                        <span className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          <Check className="size-3.5" aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-landing-border bg-landing-background px-5 py-3.5">
            <p id={counterId} aria-live="polite" className="text-sm text-landing-muted">
              {t('selectedCount', { count: selected.length, max })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {hasPins && (
                <Button type="button" variant="ghost" className="h-11 cursor-pointer rounded-2xl sm:h-9" disabled={!online || pending} onClick={() => save([])}>
                  {t('resetPhotos')}
                </Button>
              )}
              <Button
                type="button"
                className="h-11 cursor-pointer gap-2 rounded-2xl sm:h-9"
                disabled={!canSave}
                aria-busy={pending}
                aria-describedby={counterId}
                onClick={() => save(selected)}
              >
                {pending && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {t('savePhotos')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
