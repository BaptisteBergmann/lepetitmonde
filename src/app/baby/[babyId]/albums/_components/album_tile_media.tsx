'use client'

import { useTranslations } from 'next-intl'
import { Film, Play } from 'lucide-react'
import { cn } from '@utils/utils'

// What a grid tile shows for an album item. A video's own URL never goes into an <img>: without
// a poster (the browser could not capture one, e.g. HEVC .mov outside Safari) a Film placeholder
// shows instead. Videos get a Play badge, with a label for screen readers.
export function AlbumTileMedia({
  url,
  thumbnailUrl,
  mimeType,
  className,
}: {
  url: string | null
  thumbnailUrl: string | null
  mimeType: string | null | undefined
  className?: string
}) {
  const t = useTranslations('albums')
  const isVideo = mimeType?.startsWith('video/') ?? false
  const src = thumbnailUrl ?? (isVideo ? null : url)

  return (
    <>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" className={cn('w-full h-full object-cover contain-paint', className)} />
      ) : isVideo ? (
        <span className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
          <Film className="h-6 w-6" aria-hidden="true" />
        </span>
      ) : null}
      {isVideo && (
        <span className="absolute bottom-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white">
          <Play className="h-3 w-3" aria-hidden="true" />
          <span className="sr-only">{t('videoLabel')}</span>
        </span>
      )}
    </>
  )
}
