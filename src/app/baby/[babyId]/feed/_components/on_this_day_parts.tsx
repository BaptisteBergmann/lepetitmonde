import { Play } from 'lucide-react'
import type { OnThisDayItem, OnThisDayMedia } from '@utils/on-this-day'

// Shared by the feed card and the full page. Server-only components (no hooks).

type Translate = (key: string, values?: Record<string, number>) => string

export function agoLabel(t: Translate, ago: OnThisDayItem['ago']) {
  return ago.years > 0 ? t('yearsAgo', { count: ago.years }) : t('monthsAgo', { count: ago.months })
}

export function agoKey(ago: OnThisDayItem['ago']) {
  return `${ago.years}y${ago.months}m`
}

// Consecutive items sharing the same "ago" (the loader already sorts them).
export function groupByAgo<T extends { ago: OnThisDayItem['ago'] }>(items: T[]) {
  const groups: { key: string; ago: T['ago']; items: T[] }[] = []
  for (const item of items) {
    const key = agoKey(item.ago)
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.items.push(item)
    else groups.push({ key, ago: item.ago, items: [item] })
  }
  return groups
}

export function isVideo(media: OnThisDayMedia) {
  return media.mimeType.startsWith('video/')
}

// A thumbnail, or a neutral tile with a play icon for a video that has no
// thumbnail (never an <img> pointing at a video file).
export function MediaTile({ media, videoLabel, className }: { media: OnThisDayMedia; videoLabel: string; className?: string }) {
  if (isVideo(media) && !media.thumbnailUrl) {
    return (
      <span className={`flex items-center justify-center bg-muted ${className ?? ''}`}>
        <Play className="size-5 text-muted-foreground" aria-hidden="true" />
        <span className="sr-only">{videoLabel}</span>
      </span>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={media.thumbnailUrl ?? media.url}
      alt=""
      loading="lazy"
      decoding="async"
      className={`bg-muted object-cover ${className ?? ''}`}
    />
  )
}
