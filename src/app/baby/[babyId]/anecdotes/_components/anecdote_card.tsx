'use client'

import { useConfirm } from '@/components/confirm_provider'
import { toast } from 'sonner'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { format, parseISO } from 'date-fns'
import { getDateFnsLocale } from '@utils/formatting'
import { Tables } from '@utils/supabase/database.types'
import { AnecdoteWithDetails, deleteAnecdote } from '@utils/actions/anecdotes'
import { Trash2, Pencil, Loader2 } from 'lucide-react'
import { Badge } from '@components/ui/badge'
import EditAnecdoteModal from './edit_anecdote_modal'
import { logger } from '@/utils/logger'

type Circle = Tables<'circles'>

export default function AnecdoteCard({
  babyId,
  anecdote,
  circles,
  isAdmin,
  canPost = false,
  currentUserId = null,
  editableCircles,
  requireCircle = false,
}: {
  babyId: string
  anecdote: AnecdoteWithDetails
  circles: Circle[]
  isAdmin: boolean
  // Admin or contributor. Contributors only edit and delete their own anecdotes.
  canPost?: boolean
  currentUserId?: string | null
  editableCircles?: Circle[]
  requireCircle?: boolean
}) {
  const router = useRouter()
  const t = useTranslations('anecdotes')
  const tA11y = useTranslations('a11y')
  const confirmAction = useConfirm()
  const dateFnsLocale = getDateFnsLocale(useLocale())
  const [deleting, setDeleting] = useState(false)
  const [isEditing, setIsEditing] = useState(false)

  const handleDelete = async () => {
    if (!(await confirmAction(t('deleteConfirm')))) return

    setDeleting(true)
    try {
      await deleteAnecdote(anecdote.id, babyId)
      router.refresh()
    } catch (err) {
      logger.child({ function: 'AnecdoteCard.handleDelete' }).error(err, 'handleDelete failed')
      toast.error(t('deleteError'))
    } finally {
      setDeleting(false)
    }
  }

  const canManage = isAdmin || (canPost && !!currentUserId && anecdote.created_by === currentUserId)

  const anecdoteCircles = anecdote.circleIds.map((id) => circles.find((c) => c.id === id))

  return (
    <div className="rounded-3xl bg-landing-surface text-landing-foreground border border-landing-border shadow-sm overflow-hidden">
      {anecdote.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={anecdote.photoUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-full aspect-square object-cover bg-landing-background contain-paint"
        />
      )}

      {isEditing && (
        <EditAnecdoteModal
          babyId={babyId}
          anecdote={anecdote}
          circles={editableCircles ?? circles}
          requireCircle={requireCircle}
          onClose={() => setIsEditing(false)}
        />
      )}

      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-landing-foreground capitalize">
              {format(parseISO(anecdote.happened_at), 'EEEE d MMMM yyyy', { locale: dateFnsLocale })}
            </p>
            {isAdmin && (
              <div className="flex flex-wrap items-center gap-1 mt-1">
                {anecdoteCircles.length > 0 ? (
                  anecdoteCircles.map((circle, index) => (
                    <Badge key={circle?.id ?? index} variant="secondary">
                      {circle?.name ?? t('circleFallback')}
                    </Badge>
                  ))
                ) : (
                  <Badge variant="destructive">{t('adminOnly')}</Badge>
                )}
              </div>
            )}
          </div>
          {canManage && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                aria-label={tA11y('edit')}
                onClick={() => setIsEditing(true)}
                className="p-1.5 hover:bg-landing-background rounded-lg text-landing-muted hover:text-landing-foreground transition-colors cursor-pointer touch-target relative pointer-coarse:p-2"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                aria-label={tA11y('delete')}
                onClick={handleDelete}
                disabled={deleting}
                className="p-1.5 hover:bg-landing-background rounded-lg text-landing-muted hover:text-destructive transition-colors cursor-pointer disabled:opacity-50 touch-target relative pointer-coarse:p-2"
              >
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              </button>
            </div>
          )}
        </div>

        <p className="font-display text-lg italic text-landing-foreground whitespace-pre-wrap">
          &ldquo;{anecdote.content}&rdquo;
        </p>
      </div>
    </div>
  )
}
