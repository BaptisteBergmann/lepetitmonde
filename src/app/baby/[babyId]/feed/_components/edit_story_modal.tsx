'use client'

import { CirclePicker } from '@/components/circle_picker'
import { Modal } from '@/components/modal'
import { toast } from 'sonner'
import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { updateStory, StoryWithUrl } from '@utils/actions/stories'
import { Tables } from '@utils/supabase/database.types'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Loader2, Pencil } from 'lucide-react'
import { FEED_LIMITS } from '@utils/feed-limits'
import { logger } from '@/utils/logger'

type Circle = Tables<'circles'>

const HOUR_MS = 60 * 60 * 1000

// Maps the stored expiry back to the preset it was created with (created_at
// and expires_at are set a few ms apart, hence the rounding).
function currentDuration(story: StoryWithUrl): string {
  if (!story.expires_at) return 'never'
  const hours = Math.round((new Date(story.expires_at).getTime() - new Date(story.created_at).getTime()) / HOUR_MS)
  return String(hours)
}

export default function EditStoryModal({
  babyId,
  story,
  inHighlight,
  circles,
  requireCircle = false,
  existingGroupLabels,
  onClose,
  onSaved,
}: {
  babyId: string
  story: StoryWithUrl
  // Highlighted stories must keep expires_at null or the expiry sweep
  // deletes them, so their duration is locked to "never".
  inHighlight: boolean
  circles: Circle[]
  requireCircle?: boolean
  existingGroupLabels: string[]
  onClose: () => void
  onSaved: () => void
}) {
  const t = useTranslations('feed.storyForm')
  const tShared = useTranslations('feed.postForm')
  const captionId = useId()
  const groupId = useId()
  const groupLabelsId = useId()
  const visibleId = useId()
  const durationId = useId()
  const DURATION_LABELS: Record<string, string> = {
    '24': t('duration24h'),
    '72': t('duration3d'),
    '168': t('duration7d'),
    never: t('durationNever'),
  }
  // Durations count from posting, so a preset that has already run out
  // would make the story disappear on save.
  const [openedAt] = useState(() => Date.now())
  const isElapsed = (value: string) =>
    value !== 'never' && new Date(story.created_at).getTime() + Number(value) * HOUR_MS <= openedAt
  const isLocked = (value: string) => inHighlight ? value !== 'never' : isElapsed(value) && value !== currentDuration(story)

  const [duration, setDuration] = useState<string>(() => currentDuration(story))
  const [caption, setCaption] = useState(story.caption ?? "")
  const [groupLabel, setGroupLabel] = useState(story.group_label ?? "")
  const [circleIds, setCircleIds] = useState<string[]>(story.circleIds)
  const [isPending, setIsPending] = useState(false)

  const handleConfirm = async () => {
    setIsPending(true)
    try {
      await updateStory(story.id, babyId, {
        caption: caption || null,
        groupLabel: groupLabel.trim() || null,
        durationHours: duration === 'never' ? null : Number(duration),
      }, circleIds)

      onSaved()
      onClose()
    } catch (err) {
      logger.child({ function: 'EditStoryModal.handleConfirm', babyId, storyId: story.id }).error(err, 'Error updating story')
      toast.error(t('editError'))
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Modal onClose={onClose} title={<><Pencil className="h-4.5 w-4.5 text-primary" />{t('editTitle')}</>}>
      <div className="p-5 space-y-4 flex-1 overflow-y-auto">

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={captionId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {tShared('captionLabel')}
          </Label>
          <textarea
            id={captionId}
            value={caption}
            maxLength={FEED_LIMITS.storyCaption}
            onChange={(e) => setCaption(e.target.value)}
            rows={2}
            className="w-full border border-transparent bg-input/50 rounded-2xl p-3 text-base md:text-sm focus:outline-none focus:ring-3 focus:ring-ring/30 focus:border-ring placeholder:text-muted-foreground resize-none transition-[color,box-shadow] duration-200"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={groupId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('groupLabel')}
          </Label>
          <input
            type="text"
            id={groupId}
            list={groupLabelsId}
            value={groupLabel}
            maxLength={FEED_LIMITS.groupLabel}
            onChange={(e) => setGroupLabel(e.target.value)}
            placeholder={t('groupPlaceholder')}
            className="w-full border border-transparent bg-input/50 rounded-2xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-3 focus:ring-ring/30 focus:border-ring placeholder:text-muted-foreground transition-[color,box-shadow] duration-200"
          />
          <datalist id={groupLabelsId}>
            {existingGroupLabels.map((label) => (
              <option key={label} value={label} />
            ))}
          </datalist>
          <p className="text-xs text-muted-foreground">
            {t('groupHint')}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={durationId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('durationLabel')}
          </Label>
          <Select items={DURATION_LABELS} disabled={isPending} value={duration} onValueChange={(value) => value && setDuration(value as string)}>
            <SelectTrigger id={durationId} className="w-full text-foreground bg-input/50">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {Object.entries(DURATION_LABELS).map(([value, label]) => {
                  const locked = isLocked(value)
                  return (
                    <SelectItem key={value} value={value} disabled={locked}>
                      {locked && !inHighlight ? `${label} · ${t('durationElapsed')}` : label}
                    </SelectItem>
                  )
                })}
              </SelectGroup>
            </SelectContent>
          </Select>
          {inHighlight && (
            <p className="text-xs text-muted-foreground">
              {t('durationHighlightHint')}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={visibleId} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {tShared('visibleByLabel')}
          </Label>
          <CirclePicker
            circles={circles}
            id={visibleId}
            value={circleIds}
            onChange={setCircleIds}
            placeholder={t('visibleByPlaceholder')}
          />
          <p className="text-xs text-muted-foreground">
            {requireCircle ? t('visibleByHintContributor') : t('visibleByHint')}
          </p>
        </div>

      </div>

      <div className="border-t border-landing-border bg-landing-background flex justify-end gap-2 items-center px-5 py-3.5">
        <Button
          variant="outline"
          className="rounded-2xl cursor-pointer"
          onClick={onClose}
        >
          {tShared('cancel')}
        </Button>
        <Button
          disabled={isPending || (requireCircle && circleIds.length === 0)}
          className="rounded-2xl cursor-pointer"
          onClick={handleConfirm}
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{tShared('saving')}</span>
            </>
          ) : (
            <span>{tShared('save')}</span>
          )}
        </Button>
      </div>
    </Modal>
  )
}
