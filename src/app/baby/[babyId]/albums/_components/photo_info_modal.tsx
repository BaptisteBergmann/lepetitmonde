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

export default function PhotoInfoModal({
  babyId,
  photo,
  currentAlbumId,
  albums,
  circles,
  onClose,
}: {
  babyId: string
  photo: AlbumPhotoWithUrl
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

  const albumItems = { [UNSORTED]: t('unsortedOption'), ...Object.fromEntries(albums.map((album) => [album.id, album.name])) }
  const hasChanges = selectedAlbumId !== (currentAlbumId ?? UNSORTED)

  const visibleCircles = selectedAlbumId === UNSORTED
    ? []
    : (albums.find((album) => album.id === selectedAlbumId)?.circleIds ?? []).map((id) => circles.find((c) => c.id === id))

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
        {(photo.thumbnailUrl ?? photo.url) && (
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
          {photo.source_story_id && (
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
          <div className="flex flex-wrap items-center gap-1">
            {visibleCircles.length > 0 ? (
              visibleCircles.map((circle, index) => (
                <Badge key={circle?.id ?? index} variant="secondary">
                  {circle?.name ?? tAlbums('circleFallback')}
                </Badge>
              ))
            ) : (
              <Badge variant="secondary" className="gap-1">
                <Lock className="h-3 w-3" aria-hidden="true" />
                {t('circlesNone')}
              </Badge>
            )}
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
