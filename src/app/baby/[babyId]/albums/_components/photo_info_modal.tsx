'use client'

import { Modal } from '@/components/modal'
import { useConfirm } from '@/components/confirm_provider'
import { toast } from 'sonner'
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { format } from 'date-fns'
import { getDateFnsLocale } from '@utils/formatting'
import { Tables } from '@utils/supabase/database.types'
import {
  AlbumPhotoWithUrl,
  AlbumOption,
  PhotoCircleSource,
  assignPhotoToAlbum,
  createAlbum,
  deletePhoto,
  unassignPhotoFromAlbum,
} from '@utils/actions/albums'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ALBUM_LIMITS } from '@utils/album-limits'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Badge } from '@components/ui/badge'
import { Info, FileText, Film, Loader2, Trash2, Lock, Share2, UserRound } from 'lucide-react'
import ShareModal from '@/components/share_modal'
import { logger } from '@/utils/logger'

type Circle = Tables<'circles'>

const UNSORTED = '__unsorted__'
const CIRCLES_COLLAPSED = 6

export default function PhotoInfoModal({
  babyId,
  photo,
  circleInfo,
  currentAlbumId,
  albums,
  circles,
  onClose,
}: {
  babyId: string
  photo: AlbumPhotoWithUrl
  // Effective circles of the photo as it is now, plus its own post/story circles (what applies
  // again if it goes back to "Unsorted").
  circleInfo: { circleIds: string[]; circleSource: PhotoCircleSource; sourceCircleIds: string[] }
  currentAlbumId: string | null
  albums: AlbumOption[]
  circles: Circle[]
  onClose: () => void
}) {
  const router = useRouter()
  const albumSelectId = useId()
  const newAlbumId = useId()
  const t = useTranslations('albums.photoInfoForm')
  const confirmAction = useConfirm()
  const tAlbums = useTranslations('albums')
  const tShare = useTranslations('albums.share')
  const dateFnsLocale = getDateFnsLocale(useLocale())

  const [selectedAlbumId, setSelectedAlbumId] = useState<string>(currentAlbumId ?? UNSORTED)
  const [newAlbumName, setNewAlbumName] = useState("")
  const [isMoving, setIsMoving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [circlesExpanded, setCirclesExpanded] = useState(false)

  const albumItems = { [UNSORTED]: t('unsortedOption'), ...Object.fromEntries(albums.map((album) => [album.id, album.name])) }
  const hasChanges = selectedAlbumId !== (currentAlbumId ?? UNSORTED)

  // A story copy whose story expired has lost source_story_id (SET NULL) but kept its
  // circle snapshot; sourceCircleIds is admin-only, so viewers just miss the badge then.
  const isStoryCopy = !!photo.source_story_id || (!photo.source_post_id && circleInfo.sourceCircleIds.length > 0)

  // What the photo's visibility will be for the picked album: same rule as getAllAlbumPhotos.
  let shownCircleIds = circleInfo.circleIds
  let shownSource = circleInfo.circleSource
  let shownAlbumName = albums.find((album) => album.id === currentAlbumId)?.name ?? ''
  if (hasChanges) {
    if (selectedAlbumId === UNSORTED) {
      shownCircleIds = circleInfo.sourceCircleIds
      shownSource = shownCircleIds.length === 0 ? 'none' : photo.source_post_id ? 'post' : 'story'
    } else {
      const picked = albums.find((album) => album.id === selectedAlbumId)
      shownCircleIds = picked?.circleIds ?? []
      shownSource = 'album'
      shownAlbumName = picked?.name ?? ''
    }
  }

  const hiddenCount = Math.max(0, shownCircleIds.length - CIRCLES_COLLAPSED)
  const listedCircleIds = circlesExpanded ? shownCircleIds : shownCircleIds.slice(0, CIRCLES_COLLAPSED)
  const hasSubCircles = shownCircleIds.some((id) => circles.some((c) => c.parent_circle === id))

  const hintByCircleSource = {
    // Album missing from the list (deleted meanwhile): no name to quote, fall back to the rule itself.
    album: shownAlbumName ? t('circlesHintAlbum', { album: shownAlbumName }) : (shownCircleIds.length === 0 ? t('circlesHintNone') : null),
    post: t('circlesHintPost'),
    story: t('circlesHintStory'),
    none: t('circlesHintNone'),
  }

  const handleMove = async () => {
    setIsMoving(true)
    try {
      if (selectedAlbumId === UNSORTED) {
        await unassignPhotoFromAlbum(photo.id, babyId)
      } else {
        await assignPhotoToAlbum(photo.id, selectedAlbumId, babyId)
      }
      onClose()
      router.refresh()
    } catch (err) {
      logger.child({ function: 'PhotoInfoModal.handleMove' }).error(err, 'handleMove failed')
      toast.error(t('moveError'))
    } finally {
      setIsMoving(false)
    }
  }

  const handleCreateAndAdd = async () => {
    if (!newAlbumName.trim()) return
    setIsMoving(true)
    try {
      const albumId = crypto.randomUUID()
      await createAlbum(albumId, babyId, newAlbumName.trim(), [])
      await assignPhotoToAlbum(photo.id, albumId, babyId)
      onClose()
      router.refresh()
    } catch (err) {
      logger.child({ function: 'PhotoInfoModal.handleCreateAndAdd' }).error(err, 'handleCreateAndAdd failed')
      toast.error(t('moveError'))
    } finally {
      setIsMoving(false)
    }
  }

  const handleDelete = async () => {
    if (!(await confirmAction(tAlbums('deletePhotoConfirm')))) return
    setIsDeleting(true)
    try {
      await deletePhoto(photo.id, babyId)
      onClose()
      router.refresh()
    } catch (err) {
      logger.child({ function: 'PhotoInfoModal.handleDelete' }).error(err, 'handleDelete failed')
      toast.error(tAlbums('deletePhotoError'))
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <>
    <Modal onClose={onClose} title={<><Info className="h-4.5 w-4.5 text-primary" />{t('title')}</>}>
      <div className="p-5 space-y-4 flex-1 overflow-y-auto">
        {(photo.thumbnailUrl ?? (photo.mime_type?.startsWith('video/') ? null : photo.url)) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo.thumbnailUrl ?? photo.url ?? undefined}
            alt=""
            className="w-full h-56 object-contain rounded-2xl bg-landing-background"
          />
        )}

        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-landing-muted">
            {t('addedOn', { date: format(new Date(photo.created_at), 'PPP', { locale: dateFnsLocale }) })}
          </p>
          {photo.source_post_id && (
            <Badge variant="secondary" className="gap-1">
              <FileText className="h-3 w-3" />
              {t('sourcePost')}
            </Badge>
          )}
          {isStoryCopy && (
            <Badge variant="secondary" className="gap-1">
              <Film className="h-3 w-3" />
              {t('sourceStory')}
            </Badge>
          )}
        </div>

        {photo.submittedByName && (
          <p className="flex items-center gap-1.5 text-sm text-landing-muted">
            <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
            {t('photoBy', { name: photo.submittedByName })}
          </p>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={albumSelectId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('albumLabel')}
          </Label>
          <div className="flex items-center gap-2">
            <Select
              items={albumItems}
              value={selectedAlbumId}
              onValueChange={(value) => setSelectedAlbumId(value as string)}
            >
              <SelectTrigger id={albumSelectId} className="flex-1 text-foreground bg-input/50">
                <SelectValue placeholder={t('existingPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={UNSORTED}>{t('unsortedOption')}</SelectItem>
                  {albums.map((album) => (
                    <SelectItem key={album.id} value={album.id}>{album.name}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Button
              className="rounded-2xl cursor-pointer shrink-0"
              disabled={!hasChanges || isMoving}
              onClick={handleMove}
            >
              {isMoving ? <Loader2 className="h-4 w-4 animate-spin" /> : t('move')}
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-landing-border" />
          {t('orDivider')}
          <div className="h-px flex-1 bg-landing-border" />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={newAlbumId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('newAlbumLabel')}
          </Label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              id={newAlbumId}
              value={newAlbumName}
              maxLength={ALBUM_LIMITS.name}
              onChange={(e) => setNewAlbumName(e.target.value)}
              placeholder={t('newAlbumPlaceholder')}
              className="flex-1 border border-transparent bg-input/50 rounded-2xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-3 focus:ring-ring/30 focus:border-ring placeholder:text-muted-foreground transition-[color,box-shadow] duration-200"
            />
            <Button
              variant="outline"
              className="rounded-2xl cursor-pointer shrink-0"
              disabled={!newAlbumName.trim() || isMoving}
              onClick={handleCreateAndAdd}
            >
              {t('createAndAdd')}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('circlesLabel')}
          </p>
          <div aria-live="polite" className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {shownCircleIds.length > 0 ? (
                <>
                  {listedCircleIds.map((id) => (
                    <Badge key={id} variant="secondary">
                      {circles.find((c) => c.id === id)?.name ?? tAlbums('circleFallback')}
                    </Badge>
                  ))}
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      aria-expanded={circlesExpanded}
                      onClick={() => setCirclesExpanded((open) => !open)}
                      className="inline-flex h-5 items-center rounded-4xl bg-secondary px-2 text-xs font-medium text-secondary-foreground cursor-pointer outline-none pointer-coarse:min-h-11 focus-visible:ring-3 focus-visible:ring-ring/30"
                    >
                      {circlesExpanded ? t('circlesLess') : t('circlesMore', { count: hiddenCount })}
                    </button>
                  )}
                </>
              ) : (
                <Badge variant="secondary" className="gap-1">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  {t('circlesNone')}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {hasChanges && <span className="font-medium">{t('circlesAfterMove')}. </span>}
              {hintByCircleSource[shownSource]}
              {hasSubCircles && ` ${t('circlesHintChildren')}`}
            </p>
          </div>
        </div>
      </div>

      <div className="border-t border-landing-border bg-landing-background flex flex-col gap-2 px-5 py-3.5">
        <Button variant="outline" className="rounded-2xl gap-2 h-11 w-full cursor-pointer" onClick={() => setShareOpen(true)}>
          <Share2 className="h-4 w-4" aria-hidden="true" />
          {tShare('titlePhoto')}
        </Button>
        <button
          onClick={handleDelete}
          disabled={isDeleting}
          className="flex items-center justify-end gap-2 text-sm text-destructive hover:bg-destructive/10 rounded-lg px-3 py-1.5 pointer-coarse:min-h-11 transition-colors cursor-pointer disabled:opacity-50"
        >
          {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          {t('deletePhoto')}
        </button>
      </div>
    </Modal>

    {shareOpen && (
      <ShareModal
        babyId={babyId}
        target={{ kind: 'photos', photoIds: [photo.id] }}
        onClose={() => setShareOpen(false)}
      />
    )}
    </>
  )
}
