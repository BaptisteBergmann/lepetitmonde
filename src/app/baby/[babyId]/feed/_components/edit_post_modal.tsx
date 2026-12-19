'use client'

import { CirclePicker } from '@/components/circle_picker'
import { Modal } from '@/components/modal'
import { toast } from 'sonner'
import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Dropzone, DropzoneContent, DropzoneEmptyState } from '@/components/dropzone'
import { useSupabaseUpload } from '@utils/actions/use-supabase-upload'
import { MAX_VIDEO_UPLOAD_BYTES } from '@utils/upload-content-types'
import { attachPostPhotos, updatePost, PostWithDetails } from '@utils/actions/posts'
import { createPoll, updatePoll, deletePoll } from '@utils/actions/polls'
import { Tables } from '@utils/supabase/database.types'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Loader2, Pencil, X, BarChart3, Plus } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { FEED_LIMITS } from '@utils/feed-limits'
import { logger } from '@/utils/logger'
import { uploadVideoThumbnail, useImageSizeValidator } from '../../albums/_components/album_media'

type Circle = Tables<'circles'>
type UploadedMedia = Parameters<typeof attachPostPhotos>[2][number]

export default function EditPostModal({
  babyId,
  post,
  circles,
  circleMemberCounts,
  requireCircle = false,
  onClose,
}: {
  babyId: string
  post: PostWithDetails
  circles: Circle[]
  requireCircle?: boolean
  // People who see what is shared with each circle; shown in the audience picker.
  circleMemberCounts?: Record<string, number>
  onClose: () => void
}) {
  const router = useRouter()
  const t = useTranslations('feed.postForm')
  const tA11y = useTranslations('a11y')
  const captionId = useId()
  const takenAtId = useId()
  const visibleId = useId()

  const [caption, setCaption] = useState(post.caption ?? "")
  const [takenAt, setTakenAt] = useState(format(parseISO(post.taken_at), 'yyyy-MM-dd'))
  const [circleIds, setCircleIds] = useState<string[]>(post.circle_ids)
  const [isPending, setIsPending] = useState(false)

  const uploadFolder = `posts/${post.id}`
  // The post's folder already holds its first photos: a prefix per opened
  // modal keeps a second `image.jpg` from clashing with them.
  const [filePrefix] = useState(() => `${crypto.randomUUID().slice(0, 8)}-`)
  const validator = useImageSizeValidator()
  const upload = useSupabaseUpload({
    bucketName: babyId,
    path: uploadFolder,
    filePrefix,
    maxFiles: 10,
    maxFileSize: MAX_VIDEO_UPLOAD_BYTES,
    allowedMimeTypes: ['image/*', 'video/*'],
    validator,
  })
  // Uploaded files by original name, kept so a retry after a failed save
  // doesn't upload a video's poster a second time.
  const uploadedMedia = useRef(new Map<string, UploadedMedia>())

  // The poll already came with the post; updatePoll still refuses edits
  // server-side once votes exist, so a slightly stale vote count is safe.
  const existingPollId = post.poll?.id ?? null
  const pollHasVotes = (post.poll?.totalVotes ?? 0) > 0
  const [pollEnabled, setPollEnabled] = useState(() => !!post.poll)
  const [pollQuestion, setPollQuestion] = useState(() => post.poll?.question ?? "")
  const [pollOptions, setPollOptions] = useState<string[]>(() => post.poll?.options.map((option) => option.label) ?? ["", ""])

  const validPollOptionsCount = pollOptions.filter((option) => option.trim()).length
  const pollValid = !pollEnabled || (pollQuestion.trim().length > 0 && validPollOptionsCount >= 2)

  // Uploads what isn't uploaded yet. Returns null if any file failed; the
  // Dropzone then shows the per-file errors.
  const uploadMedia = async (): Promise<UploadedMedia[] | null> => {
    if (upload.files.length === 0) return []
    const uploaded = await upload.onUpload()
    const names = { ...upload.finalNames, ...uploaded.names }
    const thumbnails = { ...upload.finalThumbnails, ...uploaded.thumbnails }
    const contentTypes = { ...upload.finalContentTypes, ...uploaded.contentTypes }

    const failedCount = upload.files.filter((file) => !names[file.name]).length
    if (failedCount > 0) {
      toast.error(t('editUploadsFailed', { count: failedCount }))
      return null
    }

    return Promise.all(upload.files.map(async (file) => {
      const known = uploadedMedia.current.get(file.name)
      if (known) return known
      const filename = names[file.name]
      const mimeType = contentTypes[file.name] ?? file.type
      const thumbnailFilename = mimeType.startsWith('video/')
        ? await uploadVideoThumbnail(babyId, uploadFolder, file, filename)
        : thumbnails[file.name]
      const media = { filename, mimeType, thumbnailFilename }
      uploadedMedia.current.set(file.name, media)
      return media
    }))
  }

  const handleConfirm = async () => {
    if (isPending) return
    setIsPending(true)
    try {
      // Files go to storage first, so a failed upload leaves the post as it was.
      const media = await uploadMedia()
      if (!media) return

      // Circles are saved before the photos are attached: someone losing
      // access in this same edit must never see the new ones.
      await updatePost(post.id, babyId, { taken_at: takenAt, caption: caption || null }, circleIds)
      if (media.length > 0) await attachPostPhotos(post.id, babyId, media)

      if (pollEnabled && pollValid) {
        if (existingPollId) {
          if (!pollHasVotes) await updatePoll(existingPollId, post.id, babyId, pollQuestion, pollOptions)
        } else {
          await createPoll(post.id, babyId, pollQuestion, pollOptions)
        }
      } else if (existingPollId && !pollHasVotes) {
        await deletePoll(existingPollId, post.id, babyId)
      }

      onClose()
      router.refresh()
    } catch (err) {
      logger.child({ function: 'EditPostModal.handleConfirm', babyId, postId: post.id }).error(err, 'Error updating post')
      toast.error(t('editError'))
    } finally {
      setIsPending(false)
    }
  }

  // The Dropzone caps each drop, not the total.
  const hasFileErrors = upload.files.length > upload.maxFiles || upload.files.some((file) => file.errors.length !== 0)
  const progress = upload.uploadProgress
  const pendingLabel = progress && progress.total > 1
    ? t('uploadProgress', { current: Math.min(progress.done + 1, progress.total), total: progress.total })
    : progress && progress.total === 1
      ? t('uploadingOne')
      : t('saving')

  const updatePollOption = (index: number, value: string) => {
    setPollOptions((options) => options.map((option, i) => (i === index ? value : option)))
  }

  const addPollOption = () => {
    setPollOptions((options) => (options.length < 6 ? [...options, ""] : options))
  }

  const removePollOption = (index: number) => {
    setPollOptions((options) => (options.length > 2 ? options.filter((_, i) => i !== index) : options))
  }

  return (
    <Modal dismissible={!isPending} onClose={onClose} title={<><Pencil className="h-4.5 w-4.5 text-primary" />{t('editTitle')}</>}>
      <div className="p-5 space-y-4 flex-1 overflow-y-auto">

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('addMediaLabel')}
          </Label>
          <Dropzone {...upload} disabled={isPending}>
            <DropzoneEmptyState />
            <DropzoneContent />
          </Dropzone>
        </div>

        {/* Changes made while the files upload would not be saved. */}
        <fieldset disabled={isPending} className="min-w-0 space-y-4 disabled:opacity-60">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={captionId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('captionLabel')}
          </Label>
          <textarea
            id={captionId}
            value={caption}
            maxLength={FEED_LIMITS.postCaption}
            onChange={(e) => setCaption(e.target.value)}
            rows={3}
            className="w-full border border-transparent bg-input/50 rounded-2xl p-3 text-base md:text-sm focus:outline-none focus:ring-3 focus:ring-ring/30 focus:border-ring placeholder:text-muted-foreground resize-none transition-[color,box-shadow] duration-200"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={takenAtId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('photoDateLabel')}
          </Label>
          <input
            type="date"
            id={takenAtId}
            value={takenAt}
            onChange={(e) => setTakenAt(e.target.value)}
            required
            className="w-full border border-transparent bg-input/50 rounded-2xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-3 focus:ring-ring/30 focus:border-ring transition-[color,box-shadow] duration-200"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={visibleId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('visibleByLabel')}
          </Label>
          <CirclePicker
            circles={circles}
            audienceCounts={circleMemberCounts}
            id={visibleId}
            disabled={isPending}
            value={circleIds}
            onChange={setCircleIds}
            placeholder={t('visibleByPlaceholder')}
          />
          <p className="text-xs text-muted-foreground">
            {requireCircle ? t('visibleByHintContributor') : t('visibleByHint')}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setPollEnabled((enabled) => !enabled)}
            disabled={pollHasVotes}
            className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            {pollEnabled ? t('removePoll') : t('addPoll')}
          </button>

          {pollHasVotes && (
            <p className="text-xs text-muted-foreground">
              {t('pollLockedNotice')}
            </p>
          )}

          {pollEnabled && (
            <div className="flex flex-col gap-2 rounded-2xl border border-landing-border p-3">
              <input
                type="text"
                value={pollQuestion}
                maxLength={FEED_LIMITS.pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                disabled={pollHasVotes}
                placeholder={t('pollQuestionPlaceholder')}
                aria-label={t('pollQuestionLabel')}
                className="w-full border border-transparent bg-input/50 rounded-xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-3 focus:ring-ring/30 focus:border-ring placeholder:text-muted-foreground transition-[color,box-shadow] duration-200 disabled:opacity-60"
              />
              <div className="flex flex-col gap-1.5">
                {pollOptions.map((option, index) => (
                  <div key={index} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={option}
                      maxLength={FEED_LIMITS.pollOption}
                      onChange={(e) => updatePollOption(index, e.target.value)}
                      disabled={pollHasVotes}
                      placeholder={t('pollOptionPlaceholder', { number: index + 1 })}
                      aria-label={t('pollOptionPlaceholder', { number: index + 1 })}
                      className="w-full border border-transparent bg-input/50 rounded-xl px-3 py-1.5 text-base md:text-sm focus:outline-none focus:ring-3 focus:ring-ring/30 focus:border-ring placeholder:text-muted-foreground transition-[color,box-shadow] duration-200 disabled:opacity-60"
                    />
                    <button
                      aria-label={tA11y('remove')}
                      type="button"
                      onClick={() => removePollOption(index)}
                      disabled={pollHasVotes || pollOptions.length <= 2}
                      className="p-1.5 hover:bg-landing-background rounded-lg text-landing-muted hover:text-destructive transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0 touch-target relative pointer-coarse:p-2"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={addPollOption}
                disabled={pollHasVotes || pollOptions.length >= 6}
                className="flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('addPollOption')}
              </button>
            </div>
          )}
        </div>
        </fieldset>

      </div>

      <div className="border-t border-landing-border bg-landing-background flex justify-end gap-2 items-center px-5 py-3.5">
        {/* Button label changes aren't reliably announced; mirror the phase here. */}
        <span role="status" aria-live="polite" className="sr-only">{isPending ? pendingLabel : ''}</span>
        <Button
          variant="outline"
          className="rounded-2xl cursor-pointer"
          disabled={isPending}
          onClick={onClose}
        >
          {t('cancel')}
        </Button>
        <Button
          disabled={!takenAt || hasFileErrors || !pollValid || (requireCircle && circleIds.length === 0)}
          aria-disabled={isPending || undefined}
          className="rounded-2xl cursor-pointer aria-disabled:cursor-wait"
          onClick={handleConfirm}
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              <span>{pendingLabel}</span>
            </>
          ) : (
            <span>{t('save')}</span>
          )}
        </Button>
      </div>
    </Modal>
  )
}
