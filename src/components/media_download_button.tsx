'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, Loader2, Share } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@utils/utils'
import { logger } from '@/utils/logger'
import { downloadDirect, fetchShareableFile, mediaFilename, prefersShareSheet, shareFile } from '@/utils/download-media'

type State =
  | { kind: 'idle' }
  | { kind: 'fetching' }
  // Fetched, but the share sheet needs a fresh tap (the first one expired).
  | { kind: 'ready'; file: File }

// Icon button that saves the photo/video at `url`: share sheet on touch
// devices, plain file download elsewhere. Used by the photo lightbox and the
// story viewer; key it by media id so state resets between items.
export default function MediaDownloadButton({
  url,
  mimeType,
  className,
  iconClassName = 'h-5 w-5',
  onBusyChange,
}: {
  url: string
  mimeType?: string | null
  className?: string
  iconClassName?: string
  /** True from the first tap until the file is saved, shared or failed. */
  onBusyChange?: (busy: boolean) => void
}) {
  const tA11y = useTranslations('a11y')
  const tCommon = useTranslations('common')
  const [state, setState] = useState<State>({ kind: 'idle' })
  const abortRef = useRef<AbortController | null>(null)
  const onBusyChangeRef = useRef(onBusyChange)
  useEffect(() => {
    onBusyChangeRef.current = onBusyChange
  }, [onBusyChange])

  // Unmounting (e.g. moving to the next story) cancels the fetch and releases
  // the host's pause; a stale request never touches the host after that.
  useEffect(() => () => {
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
      onBusyChangeRef.current?.(false)
    }
  }, [])

  const finish = (controller: AbortController) => {
    if (abortRef.current !== controller) return
    abortRef.current = null
    setState({ kind: 'idle' })
    onBusyChangeRef.current?.(false)
  }

  const handleClick = async () => {
    if (state.kind === 'fetching') return

    if (state.kind === 'ready') {
      const controller = abortRef.current
      try {
        await shareFile(state.file)
      } catch (err) {
        logger.child({ function: 'MediaDownloadButton.share' }).error({ err }, 'Media share failed')
        toast.error(tCommon('downloadFailed'))
      }
      if (controller) finish(controller)
      return
    }

    if (!prefersShareSheet()) {
      downloadDirect(url, mediaFilename(url, mimeType))
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    setState({ kind: 'fetching' })
    onBusyChangeRef.current?.(true)
    try {
      const file = await fetchShareableFile(url, mimeType, controller.signal)
      if (abortRef.current !== controller) return
      if (!file) {
        downloadDirect(url, mediaFilename(url, mimeType))
      } else if ((await shareFile(file)) === 'needs-gesture') {
        if (abortRef.current === controller) setState({ kind: 'ready', file })
        return
      }
    } catch (err) {
      if (controller.signal.aborted) return
      logger.child({ function: 'MediaDownloadButton.handleClick' }).error({ err }, 'Media download failed')
      toast.error(tCommon('downloadFailed'))
    }
    finish(controller)
  }

  const label = state.kind === 'ready' ? tA11y('saveMedia') : tA11y('download')

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={state.kind === 'fetching'}
      onClick={handleClick}
      className={cn(className, state.kind === 'ready' && 'text-white bg-white/15')}
    >
      {state.kind === 'fetching' && <Loader2 className={cn(iconClassName, 'animate-spin motion-reduce:animate-none')} />}
      {state.kind === 'ready' && <Share className={iconClassName} />}
      {state.kind === 'idle' && <Download className={iconClassName} />}
    </button>
  )
}
