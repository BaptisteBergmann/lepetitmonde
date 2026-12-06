'use client'

import { useState } from 'react'
import PhotoLightbox, { type LightboxPhoto } from '@/components/photo_lightbox'
import { cn } from '@utils/utils'

export type GridPhoto = LightboxPhoto & { alt: string }

// Only the grid is a client island (the lightbox needs state); the rest of the recap page
// stays server-rendered. First photo spans both columns like a hero.
export function RecapPhotoGrid({ photos, lightboxAlt }: { photos: GridPhoto[]; lightboxAlt: string }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)

  return (
    <>
      <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {photos.map((photo, index) => (
          <li key={photo.id} className={cn(index === 0 && 'col-span-2', index === 0 ? 'aspect-[4/3]' : 'aspect-square')}>
            <button
              type="button"
              onClick={() => setOpenIndex(index)}
              className="relative size-full cursor-pointer overflow-hidden rounded-2xl bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={index === 0 ? photo.url ?? undefined : photo.thumbnailUrl ?? photo.url ?? undefined}
                alt={photo.alt}
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
      {openIndex !== null && (
        <PhotoLightbox photos={photos} initialIndex={openIndex} alt={lightboxAlt} onClose={() => setOpenIndex(null)} />
      )}
    </>
  )
}
