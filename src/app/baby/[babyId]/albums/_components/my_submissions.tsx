'use client'

import { useId, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ChevronDown, Clock, Film, Play, Trash2 } from 'lucide-react'
import PhotoLightbox from '@/components/photo_lightbox'
import { useConfirm } from '@/components/confirm_provider'
import { deleteMySubmission, type SubmissionItem } from '@utils/actions/photo_submissions'
import { logger } from '@/utils/logger'

const EXPANDED_BY_DEFAULT_MAX = 6

// The sender's own pending items. They disappear once an admin has approved or rejected them.
export default function MySubmissions({ babyId, items }: { babyId: string; items: SubmissionItem[] }) {
  const t = useTranslations('albums.mySubmissions')
  const confirm = useConfirm()
  const router = useRouter()
  const panelId = useId()
  const [expanded, setExpanded] = useState(items.length <= EXPANDED_BY_DEFAULT_MAX)
  // Removed optimistically, put back when the delete fails.
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set())
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  const visible = useMemo(() => items.filter((item) => !removedIds.has(item.id)), [items, removedIds])
  const lightboxPhotos = useMemo(
    () => visible.map((item) => ({ id: item.id, url: item.url, thumbnailUrl: item.thumbnailUrl, mime_type: item.mimeType })),
    [visible],
  )

  if (visible.length === 0) return null

  const handleDelete = async (item: SubmissionItem) => {
    if (!(await confirm({ title: t('deleteConfirm') }))) return
    setRemovedIds((prev) => new Set(prev).add(item.id))
    try {
      await deleteMySubmission(babyId, item.id)
      router.refresh()
    } catch (err) {
      logger.child({ function: 'MySubmissions.handleDelete' }).error(err, 'deleteMySubmission failed')
      setRemovedIds((prev) => {
        const next = new Set(prev)
        next.delete(item.id)
        return next
      })
      toast.error(t('deleteError'))
    }
  }

  return (
    <section className="rounded-2xl border border-landing-border bg-landing-surface">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-2xl px-4 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Clock className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-landing-foreground">{t('title', { count: visible.length })}</span>
          <span className="block text-xs text-landing-muted">{t('hint')}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-landing-muted motion-safe:transition-transform ${expanded ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      <div id={panelId} hidden={!expanded}>
        <div className="grid grid-cols-3 gap-1.5 p-3 sm:grid-cols-4">
          {visible.map((item, index) => {
            const isVideo = item.mimeType.startsWith('video/')
            const poster = item.thumbnailUrl ?? (isVideo ? null : item.url)
            return (
              <div key={item.id} className="relative aspect-square overflow-hidden rounded-xl bg-landing-background">
                <button
                  type="button"
                  onClick={() => setLightboxIndex(index)}
                  aria-label={t('openItem', { n: index + 1, total: visible.length })}
                  className="absolute inset-0 cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  {poster ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={poster} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover contain-paint" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
                      <Film className="h-6 w-6" aria-hidden="true" />
                    </span>
                  )}
                  {isVideo && (
                    <span className="absolute bottom-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white">
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span className="sr-only">{t('video')}</span>
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(item)}
                  title={isVideo ? t('deleteVideo') : t('delete')}
                  aria-label={isVideo ? t('deleteVideo') : t('delete')}
                  className="touch-target absolute right-1 top-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-black/55 text-white outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={lightboxPhotos}
          initialIndex={Math.min(lightboxIndex, lightboxPhotos.length - 1)}
          alt={t('lightboxAlt')}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </section>
  )
}
