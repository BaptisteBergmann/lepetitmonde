'use client'

import { Modal } from '@/components/modal'
import { toast } from 'sonner'
import { useCallback, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Dropzone, DropzoneContent, DropzoneEmptyState, formatBytes } from '@/components/dropzone'
import { useSupabaseUpload, uploadFile } from '@utils/actions/use-supabase-upload'
import { submitPhotos } from '@utils/actions/photo_submissions'
import { SUBMISSION_LIMITS } from '@utils/album-limits'
import { MAX_HEIC_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_BYTES, MAX_VIDEO_UPLOAD_BYTES } from '@utils/upload-content-types'
import { captureVideoThumbnail } from '@utils/video-thumbnail'
import { Button } from '@/components/ui/button'
import { Loader2, Send } from 'lucide-react'
import { logger } from '@/utils/logger'

const HEIC_EXTENSION_RE = /\.hei[cf]$/i

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback)
  window.addEventListener('offline', callback)
  return () => {
    window.removeEventListener('online', callback)
    window.removeEventListener('offline', callback)
  }
}

// Members send photos and videos for an admin to review. Files go to
// submissions/<userId>/<batchId>/ (the upload route only accepts that folder for the caller),
// then submitPhotos records them as pending. `pendingCount` / `pendingVideoCount` are what the
// sender already has waiting, for the caps.
export default function SendPhotosModal({
  babyId,
  userId,
  pendingCount,
  pendingVideoCount,
  onClose,
}: {
  babyId: string
  userId: string
  pendingCount: number
  pendingVideoCount: number
  onClose: () => void
}) {
  const router = useRouter()
  const t = useTranslations('albums.send')
  const tDropzone = useTranslations('dropzone')
  const [isPending, setIsPending] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  // One batch per opening: every retry lands in the same folder.
  const [batchId] = useState(() => crypto.randomUUID())
  const isOnline = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)

  const uploadPath = `submissions/${userId}/${batchId}`

  // The hook gets the larger (video) cap; images and HEIC have lower server-side caps, checked here.
  const validator = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return null
    const isHeic = file.type === 'image/heic' || file.type === 'image/heif' || HEIC_EXTENSION_RE.test(file.name)
    const max = isHeic ? MAX_HEIC_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES
    if (file.size <= max) return null
    return {
      code: 'image-too-large',
      message: tDropzone('imageTooLarge', { maxSize: mb(max), fileSize: formatBytes(file.size, 2) }),
    }
  }, [tDropzone])

  const upload = useSupabaseUpload({
    bucketName: babyId,
    path: uploadPath,
    maxFiles: SUBMISSION_LIMITS.filesPerBatch,
    maxFileSize: MAX_VIDEO_UPLOAD_BYTES,
    allowedMimeTypes: ['image/*', 'video/*'],
    validator,
  })

  // Files already recorded stay noted so a retry only sends the rest.
  const [attachedNames, setAttachedNames] = useState<Set<string>>(() => new Set())
  const [sentTotal, setSentTotal] = useState(0)

  const handleConfirm = async () => {
    if (isPending) return
    if (upload.files.length === 0) { onClose(); return }
    setIsPending(true)
    setSubmitError(null)
    try {
      // On a retry every file may already be uploaded; calling onUpload then
      // would re-send them all and hit "already exists".
      const needsUpload = upload.files.some((f) => !upload.successes.includes(f.name))
      const newlyUploaded = needsUpload
        ? await upload.onUpload()
        : { names: {}, thumbnails: {}, contentTypes: {}, takenAt: {}, hashes: {}, receipts: {}, thumbnailReceipts: {}, duplicates: [] as string[] }
      const finalNames: Record<string, string> = { ...upload.finalNames, ...newlyUploaded.names }
      const finalThumbnails: Record<string, string> = { ...upload.finalThumbnails, ...newlyUploaded.thumbnails }
      const finalContentTypes: Record<string, string> = { ...upload.finalContentTypes, ...newlyUploaded.contentTypes }
      const finalTakenAt: Record<string, string> = { ...upload.finalTakenAt, ...newlyUploaded.takenAt }
      const finalHashes: Record<string, string> = { ...upload.finalHashes, ...newlyUploaded.hashes }
      const finalReceipts: Record<string, string> = { ...upload.finalReceipts, ...newlyUploaded.receipts }
      const finalThumbnailReceipts: Record<string, string> = { ...upload.finalThumbnailReceipts, ...newlyUploaded.thumbnailReceipts }
      const duplicateNames = new Set([...upload.duplicates, ...newlyUploaded.duplicates])
      const successNames = new Set([...upload.successes, ...Object.keys(newlyUploaded.names), ...newlyUploaded.duplicates])

      // A duplicate stored nothing: nothing to record. A missing hash would be rejected by the
      // action, so such a file counts as failed rather than silently dropped.
      const successFiles = upload.files.filter((f) => successNames.has(f.name) && !duplicateNames.has(f.name) && !attachedNames.has(f.name))
      const recordable = successFiles.filter((f) => finalHashes[f.name] && finalReceipts[f.name])
      const failedCount = upload.files.filter((f) => !successNames.has(f.name)).length + (successFiles.length - recordable.length)

      setPreparing(true)
      const files = await Promise.all(recordable.map(async (f) => {
        const filename = finalNames[f.name] ?? f.name
        const mimeType = finalContentTypes[f.name] ?? (f.type || 'application/octet-stream')

        // Images get a server-generated thumbnail from /api/upload; only videos need the
        // capture below. Without a poster the video is still sent (a generic tile shows).
        let thumbnailFilename: string | undefined = finalThumbnails[f.name]
        let thumbnailReceipt: string | undefined = finalThumbnailReceipts[f.name]
        if (mimeType.startsWith('video/')) {
          const thumbnailBlob = await captureVideoThumbnail(f)
          if (thumbnailBlob) {
            const thumbName = `${filename}.jpg`
            const thumbResult = await uploadFile(
              babyId,
              `${uploadPath}/thumbnails/${thumbName}`,
              thumbnailBlob,
              { cacheControl: '3600', upsert: false }
            ).catch(() => null)
            if (thumbResult && !thumbResult.error && thumbResult.receipt) {
              thumbnailFilename = thumbName
              thumbnailReceipt = thumbResult.receipt
            }
          }
        }

        return {
          filename,
          mimeType,
          thumbnailFilename,
          thumbnailReceipt,
          takenAt: finalTakenAt[f.name],
          contentHash: finalHashes[f.name],
          receipt: finalReceipts[f.name],
        }
      }))
      setPreparing(false)

      let sent = 0
      let raceSkipped = 0
      if (files.length > 0) {
        const result = await submitPhotos(babyId, batchId, files)
        // Files an earlier call already recorded (lost response) count as sent.
        sent = result.sent + result.alreadyRecorded
        raceSkipped = result.skipped
        setAttachedNames((prev) => new Set([...prev, ...recordable.map((f) => f.name)]))
        setSentTotal((prev) => prev + sent)
      }

      const skippedCount = duplicateNames.size + raceSkipped
      const totalSent = sentTotal + sent

      if (failedCount > 0) {
        // Keep the modal open so the Dropzone's per-file errors stay visible
        // and the user can retry only the failed files.
        router.refresh()
        toast.error(t('failedCount', { count: failedCount }))
        return
      }

      if (totalSent > 0) toast.success(t('success', { count: totalSent }))
      if (skippedCount > 0) toast(t('duplicatesSkipped', { count: skippedCount }))
      onClose()
      router.refresh()
    } catch (err) {
      logger.child({ function: 'SendPhotosModal.handleConfirm' }).error(err, 'handleConfirm failed')
      // Server actions throw already-translated messages (e.g. too many items waiting).
      setSubmitError(err instanceof Error && err.message ? err.message : t('error'))
      toast.error(t('error'))
    } finally {
      setPreparing(false)
      setIsPending(false)
    }
  }

  // Closing after a partial success must still show the pending list.
  const handleClose = () => {
    if (attachedNames.size > 0) router.refresh()
    onClose()
  }

  const hasFileErrors = upload.files.some((file) => file.errors.length !== 0)
  const uploadFailedCount = upload.files.filter((file) => upload.errors.some((e) => e.name === file.name)).length
  const hasVideo = upload.files.some((file) => file.type.startsWith('video/'))

  // Counted over the files still to send (not the ones already recorded on a retry).
  const toSend = upload.files.filter((file) => !attachedNames.has(file.name))
  const videosToSend = toSend.filter((file) => file.type.startsWith('video/')).length
  const roomTotal = SUBMISSION_LIMITS.pendingPerUser - pendingCount - sentTotal
  const roomVideos = SUBMISSION_LIMITS.pendingVideosPerUser - pendingVideoCount - upload.files.filter((file) => attachedNames.has(file.name) && file.type.startsWith('video/')).length
  const overTotal = toSend.length > Math.max(roomTotal, 0)
  const overVideos = videosToSend > Math.max(roomVideos, 0)

  const progress = upload.uploadProgress
  const pendingLabel = preparing
    ? t('preparing')
    : progress && progress.total > 1
      ? t('progress', { current: Math.min(progress.done + 1, progress.total), total: progress.total })
      : t('sending')

  return (
    <Modal onClose={handleClose} dismissible={!isPending} title={<><Send className="h-4.5 w-4.5 text-primary" aria-hidden="true" />{t('title')}</>}>
      <div className="p-5 flex-1 overflow-y-auto">
        <p className="text-sm text-landing-muted mb-3">{t('hint')}</p>

        {submitError && (
          <div role="alert" className="mb-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {submitError}
          </div>
        )}

        <Dropzone {...upload} disabled={isPending}>
          <DropzoneEmptyState
            maxFileSizeLabel={t('limitsHint', {
              photoSize: mb(MAX_IMAGE_UPLOAD_BYTES),
              videoSize: mb(MAX_VIDEO_UPLOAD_BYTES),
              count: SUBMISSION_LIMITS.filesPerBatch,
            })}
          />
          <DropzoneContent duplicateNames={upload.duplicates} />
        </Dropzone>

        {hasVideo && <p className="mt-3 text-xs text-landing-muted">{t('videoHint')}</p>}
        {overTotal && (
          <p role="alert" className="mt-3 text-xs text-destructive">
            {t('pendingRoom', { pending: pendingCount + sentTotal, remaining: Math.max(roomTotal, 0) })}
          </p>
        )}
        {!overTotal && overVideos && (
          <p role="alert" className="mt-3 text-xs text-destructive">
            {t('pendingRoomVideos', { pending: SUBMISSION_LIMITS.pendingVideosPerUser - Math.max(roomVideos, 0), remaining: Math.max(roomVideos, 0) })}
          </p>
        )}
        {!isOnline && <p role="alert" className="mt-3 text-xs text-destructive">{t('offline')}</p>}
      </div>

      <div className="border-t border-landing-border bg-landing-background flex justify-end gap-2 items-center px-5 py-3.5">
        <Button variant="outline" className="rounded-2xl cursor-pointer" onClick={handleClose} disabled={isPending}>
          {t('cancel')}
        </Button>
        <Button
          disabled={upload.files.length === 0 || hasFileErrors || isPending || !isOnline || overTotal || overVideos}
          className="rounded-2xl cursor-pointer"
          onClick={handleConfirm}
          aria-busy={isPending}
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>{pendingLabel}</span>
            </>
          ) : (
            <span>{uploadFailedCount > 0 ? t('retry') : toSend.length > 0 ? t('submitCount', { count: toSend.length }) : t('submit')}</span>
          )}
        </Button>
      </div>
    </Modal>
  )
}
