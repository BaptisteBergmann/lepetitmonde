'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { formatBytes } from '@/components/dropzone'
import { uploadFile } from '@utils/actions/use-supabase-upload'
import { captureVideoThumbnail } from '@utils/video-thumbnail'
import { MAX_HEIC_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_BYTES } from '@utils/upload-content-types'

const HEIC_EXTENSION_RE = /\.hei[cf]$/i

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`

// The upload hook gets the larger (video) cap; images and HEIC have lower server-side caps,
// checked here so the Dropzone flags them before anything is sent.
export function useImageSizeValidator() {
  const tDropzone = useTranslations('dropzone')
  return useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return null
    const isHeic = file.type === 'image/heic' || file.type === 'image/heif' || HEIC_EXTENSION_RE.test(file.name)
    const max = isHeic ? MAX_HEIC_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES
    if (file.size <= max) return null
    return {
      code: 'image-too-large',
      message: tDropzone('imageTooLarge', { maxSize: mb(max), fileSize: formatBytes(file.size, 2) }),
    }
  }, [tDropzone])
}

// Images get a server-generated thumbnail from /api/upload; videos need a poster captured
// here. Without one the video is still added (a generic tile shows).
export async function uploadVideoThumbnail(babyId: string, folder: string, file: File, filename: string) {
  const thumbnailBlob = await captureVideoThumbnail(file)
  if (!thumbnailBlob) return undefined
  const thumbName = `${filename}.jpg`
  const result = await uploadFile(babyId, `${folder}/thumbnails/${thumbName}`, thumbnailBlob, { cacheControl: '3600', upsert: false })
    .catch(() => null)
  return result && !result.error ? thumbName : undefined
}
