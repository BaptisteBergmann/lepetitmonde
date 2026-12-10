'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Check, ImageOff, Loader2, Lock, Play, Trash2 } from 'lucide-react'
import { Modal } from '@/components/modal'
import { useConfirm } from '@/components/confirm_provider'
import PhotoLightbox from '@/components/photo_lightbox'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { getDateFnsLocale } from '@utils/formatting'
import { cn } from '@utils/utils'
import type { Tables } from '@utils/supabase/database.types'
import type { AlbumOption } from '@utils/actions/albums'
import { approveSubmissions, rejectSubmissions, type PendingSubmission } from '@utils/actions/photo_submissions'
import { logger } from '@/utils/logger'

const UNSORTED = '__unsorted__'
// Same cap as the server actions: bigger selections are processed in chunks.
const CHUNK_SIZE = 100

type Circle = Tables<'circles'>

type Group = { key: string; senderName: string | null; createdAt: string | null; items: PendingSubmission[] }

function chunk<T>(list: T[], size: number) {
  const chunks: T[][] = []
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size))
  return chunks
}

// Fixed bar shown while items are selected. Same offsets as the albums SelectionBar (above the
// floating bug-report button and the mobile bottom nav); z-40 = floating chrome.
function ReviewBar({ count, busy, busyLabel, onApprove, onReject }: { count: number; busy: boolean; busyLabel: string | null; onApprove: () => void; onReject: () => void }) {
  const t = useTranslations('admin.photos')
  return (
    <>
      <p className="sr-only" aria-live="polite">{t('selectedCount', { count })}</p>
      <div className="fixed inset-x-4 bottom-[calc(7rem+env(safe-area-inset-bottom))] md:bottom-20 z-40 mx-auto flex max-w-md gap-2 rounded-2xl border border-landing-border bg-background p-2 shadow-lg animate-in slide-in-from-bottom-4 fade-in motion-reduce:animate-none">
        <Button variant="outline" className="h-11 gap-2 rounded-2xl cursor-pointer text-destructive" onClick={onReject} disabled={busy}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span>{t('reject')}</span>
        </Button>
        <Button className="h-11 flex-1 gap-2 rounded-2xl cursor-pointer" onClick={onApprove} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
          <span>{busy && busyLabel ? busyLabel : t('approveSelected', { count })}</span>
        </Button>
      </div>
    </>
  )
}

export default function ReviewSubmissions({
  babyId,
  items: initialItems,
  albums,
  circles,
}: {
  babyId: string
  items: PendingSubmission[]
  albums: AlbumOption[]
  circles: Circle[]
}) {
  const t = useTranslations('admin.photos')
  const tAlbums = useTranslations('albums')
  const tCommon = useTranslations('common')
  const router = useRouter()
  const confirm = useConfirm()
  const albumSelectId = useId()
  const dateFnsLocale = getDateFnsLocale(useLocale())

  // Items leave the list as soon as the action that handled them resolves, without waiting
  // for the refresh.
  const [handledIds, setHandledIds] = useState<Set<string>>(() => new Set())
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [approveOpen, setApproveOpen] = useState(false)
  const [albumId, setAlbumId] = useState<string>(UNSORTED)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ kind: 'approve' | 'reject'; done: number; total: number } | null>(null)
  const emptyRef = useRef<HTMLParagraphElement>(null)

  const items = useMemo(() => initialItems.filter((item) => !handledIds.has(item.id)), [initialItems, handledIds])

  // One section per sender and batch, newest first; items in the order they were sent.
  const groups = useMemo(() => {
    const byKey = new Map<string, Group>()
    for (const item of items) {
      const key = `${item.submittedBy}:${item.batchId}`
      const group = byKey.get(key) ?? { key, senderName: item.senderName, createdAt: item.createdAt, items: [] }
      group.items.push(item)
      if (item.createdAt && (!group.createdAt || item.createdAt > group.createdAt)) group.createdAt = item.createdAt
      byKey.set(key, group)
    }
    const list = Array.from(byKey.values())
    for (const group of list) group.items.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
    return list.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  }, [items])

  // Same order as the grid, so a tile's index is its lightbox index.
  const flatItems = useMemo(() => groups.flatMap((group) => group.items), [groups])
  const lightboxPhotos = useMemo(
    () => flatItems.map((item) => ({ id: item.id, url: item.url, thumbnailUrl: item.thumbnailUrl, mime_type: item.mimeType })),
    [flatItems],
  )

  // Focus moves to the empty message when the last item is handled, instead of vanishing with the bar.
  const wasEmpty = useRef(items.length === 0)
  useEffect(() => {
    if (items.length === 0 && !wasEmpty.current) emptyRef.current?.focus()
    wasEmpty.current = items.length === 0
  }, [items.length])

  const toggle = (id: string) => setSelectedIds((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const toggleGroup = (group: Group) => setSelectedIds((prev) => {
    const next = new Set(prev)
    const allSelected = group.items.every((item) => next.has(item.id))
    for (const item of group.items) {
      if (allSelected) next.delete(item.id)
      else next.add(item.id)
    }
    return next
  })

  const markHandled = (ids: string[]) => {
    setHandledIds((prev) => new Set([...prev, ...ids]))
    setSelectedIds((prev) => new Set([...prev].filter((id) => !ids.includes(id))))
  }

  // Runs `run` over the selection in chunks of CHUNK_SIZE. Stops at the first failure: what was
  // handled stays handled, the rest stays selected.
  const runInChunks = async (
    kind: 'approve' | 'reject',
    run: (ids: string[]) => Promise<{ handled: number; requested: number }>,
  ) => {
    const ids = flatItems.filter((item) => selectedIds.has(item.id)).map((item) => item.id)
    let handled = 0
    let requested = 0
    setBusy(true)
    setProgress({ kind, done: 0, total: ids.length })
    try {
      for (const part of chunk(ids, CHUNK_SIZE)) {
        const result = await run(part)
        handled += result.handled
        requested += result.requested
        markHandled(part)
        setProgress({ kind, done: requested, total: ids.length })
      }
      return { handled, requested, failed: false }
    } catch (err) {
      logger.child({ function: 'ReviewSubmissions.runInChunks', kind }).error(err, 'review action failed')
      toast.error(t('actionError'))
      return { handled, requested, failed: true }
    } finally {
      setBusy(false)
      setProgress(null)
      router.refresh()
    }
  }

  const handleApprove = async () => {
    const result = await runInChunks('approve', async (ids) => {
      const { approved, requested } = await approveSubmissions(babyId, ids, albumId === UNSORTED ? null : albumId)
      return { handled: approved, requested }
    })
    if (result.handled > 0) toast.success(t('approved', { count: result.handled }))
    if (result.handled < result.requested) toast(t('alreadyHandled'))
    if (!result.failed) setApproveOpen(false)
  }

  const handleReject = async () => {
    const count = selectedIds.size
    if (!(await confirm({ title: t('rejectConfirm', { count }), confirmLabel: t('reject') }))) return
    const result = await runInChunks('reject', async (ids) => {
      const { rejected, requested } = await rejectSubmissions(babyId, ids)
      return { handled: rejected, requested }
    })
    if (result.handled > 0) toast.success(t('rejected', { count: result.handled }))
    if (result.handled < result.requested) toast(t('alreadyHandled'))
  }

  const albumItems = { [UNSORTED]: t('unsorted'), ...Object.fromEntries(albums.map((album) => [album.id, album.name])) }
  const visibleCircles = albumId === UNSORTED
    ? []
    : (albums.find((album) => album.id === albumId)?.circleIds ?? []).map((id) => circles.find((c) => c.id === id))

  const progressLabel = progress
    ? t(progress.kind === 'approve' ? 'approveProgress' : 'rejectProgress', { done: Math.min(progress.done + 1, progress.total), total: progress.total })
    : null

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ImageOff className="h-5 w-5" aria-hidden="true" />
        </span>
        <p ref={emptyRef} tabIndex={-1} className="max-w-xs text-sm text-landing-muted outline-none">{t('empty')}</p>
        <Link
          href={`/baby/${babyId}/admin`}
          className={cn(buttonVariants({ variant: 'outline' }), 'h-11 rounded-2xl')}
        >
          {t('backToHub')}
        </Link>
      </div>
    )
  }

  return (
    <div className={cn('mt-1', selectedIds.size > 0 && 'pb-28')}>
      <p className="text-sm text-landing-muted">{t('subtitle', { count: items.length })}</p>

      <div className="mt-4 space-y-6">
        {groups.map((group) => {
          const allSelected = group.items.every((item) => selectedIds.has(item.id))
          const sender = group.senderName ?? t('unknownSender')
          return (
            <section key={group.key} aria-label={sender}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate font-display text-base font-semibold">{sender}</h2>
                  <p className="text-xs text-landing-muted">
                    {t('groupMeta', {
                      count: group.items.length,
                      date: group.createdAt ? format(new Date(group.createdAt), 'PPp', { locale: dateFnsLocale }) : '',
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  disabled={busy}
                  className="min-h-11 shrink-0 cursor-pointer rounded-lg px-2 text-sm text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50"
                >
                  {allSelected ? t('deselectAll') : t('selectAll')}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {group.items.map((item, index) => {
                  const isVideo = item.mimeType.startsWith('video/')
                  const selected = selectedIds.has(item.id)
                  const poster = item.thumbnailUrl ?? (isVideo ? null : item.url)
                  const label = { n: index + 1, total: group.items.length, name: sender }
                  return (
                    <div key={item.id} className="relative aspect-square overflow-hidden rounded-xl bg-landing-background">
                      <button
                        type="button"
                        onClick={() => setLightboxIndex(flatItems.findIndex((flat) => flat.id === item.id))}
                        aria-label={t('openItem', label)}
                        className="absolute inset-0 cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                      >
                        {poster ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={poster} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover contain-paint" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
                            <Play className="h-6 w-6" aria-hidden="true" />
                          </span>
                        )}
                        {isVideo && (
                          <span className="absolute bottom-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white">
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span className="sr-only">{t('video')}</span>
                          </span>
                        )}
                      </button>
                      {/* Always visible, 44px hit area: selecting must not depend on hover or a long press. */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={selected}
                        aria-label={t('selectItem', label)}
                        onClick={() => toggle(item.id)}
                        disabled={busy}
                        className="touch-target absolute left-1 top-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'flex h-6 w-6 items-center justify-center rounded-full border-2 border-white',
                            selected ? 'bg-primary text-primary-foreground' : 'bg-black/30',
                          )}
                        >
                          {selected && <Check className="h-3.5 w-3.5" />}
                        </span>
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>

      {selectedIds.size > 0 && !approveOpen && (
        <ReviewBar
          count={selectedIds.size}
          busy={busy}
          busyLabel={progressLabel}
          onApprove={() => { setAlbumId(UNSORTED); setApproveOpen(true) }}
          onReject={handleReject}
        />
      )}

      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={lightboxPhotos}
          initialIndex={lightboxIndex}
          alt={t('lightboxAlt')}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {approveOpen && (
        <Modal
          onClose={() => setApproveOpen(false)}
          dismissible={!busy}
          title={<><Check className="h-4.5 w-4.5 text-primary" aria-hidden="true" />{t('approveTitle', { count: selectedIds.size })}</>}
        >
          <div className="space-y-4 p-5 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={albumSelectId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('albumLabel')}
              </Label>
              <Select items={albumItems} value={albumId} onValueChange={(value) => setAlbumId(value as string)} disabled={busy}>
                <SelectTrigger id={albumSelectId} className="w-full text-foreground bg-input/50">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={UNSORTED}>{t('unsorted')}</SelectItem>
                    {albums.map((album) => (
                      <SelectItem key={album.id} value={album.id}>{album.name}</SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('visibleTo')}</p>
              <div className="flex flex-wrap items-center gap-1">
                {visibleCircles.length > 0 ? (
                  visibleCircles.map((circle, index) => (
                    <Badge key={circle?.id ?? index} variant="secondary">{circle?.name ?? tAlbums('circleFallback')}</Badge>
                  ))
                ) : (
                  <Badge variant="secondary" className="gap-1">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    {tAlbums('photoInfoForm.circlesNone')}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-landing-border bg-landing-background flex justify-end gap-2 items-center px-5 py-3.5">
            <Button variant="outline" className="rounded-2xl cursor-pointer" onClick={() => setApproveOpen(false)} disabled={busy}>
              {tCommon('cancel')}
            </Button>
            <Button className="rounded-2xl cursor-pointer" onClick={handleApprove} disabled={busy || selectedIds.size === 0} aria-busy={busy}>
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{progressLabel}</span>
                </>
              ) : (
                <span>{t('approve')}</span>
              )}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
