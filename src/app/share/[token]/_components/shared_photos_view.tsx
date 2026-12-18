'use client'

import { Film } from 'lucide-react'
import { AlbumTileMedia } from '@/app/baby/[babyId]/albums/_components/album_tile_media'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { LightboxPhoto } from '@/components/photo_lightbox'
import PhotoLightbox from '@/components/photo_lightbox'

export default function SharedPhotosView({
  photos,
  title,
  single,
}: {
  photos: LightboxPhoto[]
  title: string
  single: boolean
}) {
  const tA11y = useTranslations('a11y')
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  return (
    <>
      {single ? (
        <div className="flex justify-center min-w-0">
          <button
            onClick={() => setLightboxIndex(0)}
            aria-label={tA11y('photoNOfM', { n: 1, total: 1 })}
            className="max-w-full cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring rounded-2xl"
          >
            {photos[0].thumbnailUrl ?? (photos[0].mime_type?.startsWith('video/') ? null : photos[0].url) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photos[0].thumbnailUrl ?? photos[0].url ?? undefined}
                alt={title}
                decoding="async"
                className="w-full max-w-full h-auto max-h-[70vh] object-contain rounded-2xl bg-landing-background"
              />
            ) : (
              // A video with no poster: a placeholder instead of its URL in an <img>.
              <span className="flex h-56 w-72 max-w-full items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <Film className="h-8 w-8" aria-hidden="true" />
              </span>
            )}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
          {photos.map((photo, index) => (
            <button
              key={photo.id}
              onClick={() => setLightboxIndex(index)}
              aria-label={tA11y('photoNOfM', { n: index + 1, total: photos.length })}
              className="relative aspect-square overflow-hidden rounded-xl bg-landing-background cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <AlbumTileMedia url={photo.url} thumbnailUrl={photo.thumbnailUrl} mimeType={photo.mime_type} />
            </button>
          ))}
        </div>
      )}

      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={photos}
          initialIndex={lightboxIndex}
          alt={title}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </>
  )
}
