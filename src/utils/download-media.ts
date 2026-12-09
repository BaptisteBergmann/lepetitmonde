// Client-only helpers to save a photo/video the viewer is looking at.
//
// On touch devices the file goes through the OS share sheet, the only way on
// iOS to get "Save Image"/"Save Video" into the photo library (an
// <a download> there lands in the Files app). That needs the file in memory
// first, so it is capped; everywhere else the media URL (same-origin) is
// downloaded directly by the browser without buffering it in the page.

// Above this, buffering the file in the page risks killing the tab on mobile.
const MAX_SHARE_BYTES = 100 * 1024 * 1024

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
}

export function mediaFilename(url: string, mimeType?: string | null): string {
  let name = 'media'
  try {
    const path = new URL(url, window.location.href).pathname
    name = decodeURIComponent(path.split('/').pop() ?? '') || name
  } catch {
    // Keep the fallback name.
  }
  const ext = mimeType ? EXTENSIONS[mimeType.split(';')[0].trim().toLowerCase()] : undefined
  return ext && !/\.[a-z0-9]{2,5}$/i.test(name) ? `${name}.${ext}` : name
}

export function prefersShareSheet(): boolean {
  return window.matchMedia('(pointer: coarse)').matches
    && typeof navigator.canShare === 'function'
    && typeof navigator.share === 'function'
}

export function downloadDirect(url: string, filename: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/**
 * Fetches the media as a shareable File. Resolves to null when it is too
 * large or the browser can't share it; the caller should download directly.
 */
export async function fetchShareableFile(
  url: string,
  mimeType: string | null | undefined,
  signal: AbortSignal
): Promise<File | null> {
  const response = await fetch(url, { credentials: 'same-origin', signal })
  if (!response.ok) throw new Error(`Download failed with status ${response.status}`)
  const length = Number(response.headers.get('content-length'))
  // Unknown length: only buffer photos, never a possibly huge video.
  const tooLarge = length ? length > MAX_SHARE_BYTES : !!mimeType?.startsWith('video/')
  if (tooLarge) {
    await response.body?.cancel()
    return null
  }
  const blob = await response.blob()
  const type = blob.type || mimeType || 'application/octet-stream'
  const file = new File([blob], mediaFilename(url, type), { type })
  return navigator.canShare({ files: [file] }) ? file : null
}

/**
 * 'needs-gesture' means the tap's user activation expired while fetching
 * (common on iOS with large files): share again from a fresh tap.
 */
export async function shareFile(file: File): Promise<'done' | 'needs-gesture'> {
  try {
    await navigator.share({ files: [file] })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotAllowedError') return 'needs-gesture'
    // AbortError: the user closed the share sheet.
    // InvalidStateError: a share sheet is already open (double tap).
    if (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'InvalidStateError')) return 'done'
    throw err
  }
  return 'done'
}
