// Explicit allowlist rather than an `image/*` / `video/*` prefix check: a prefix
// check would also accept `image/svg+xml`, which the storage GET route serves
// back with a matching Content-Type — an SVG can carry inline `<script>`.
export const ALLOWED_IMAGE_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
])

export const ALLOWED_VIDEO_CONTENT_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
])

// Server-side size caps, shared so the clients that pre-check files use the same numbers.
export const MAX_IMAGE_UPLOAD_BYTES = 50 * 1024 * 1024

// heic-convert decodes the whole file into memory (no streaming API), so this bounds the
// worst case rather than eliminating it: well above a typical iPhone HEIC photo (a few MB),
// to reject pathological uploads instead of a decode that blows up the container's memory.
export const MAX_HEIC_UPLOAD_BYTES = 30 * 1024 * 1024

// Matches the clients' own maxFileSize for video uploads (create_post_modal.tsx /
// create_story_modal.tsx): streamed straight through to Storage rather than buffered, but
// still needs a hard cap of its own (see limitStream in the upload route).
export const MAX_VIDEO_UPLOAD_BYTES = 500 * 1024 * 1024
