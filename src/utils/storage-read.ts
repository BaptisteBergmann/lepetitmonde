import 'server-only'

// The one place that reads objects from Storage, so a storage backend switch
// only changes this file. Talks to the Storage REST API directly (same URL and
// headers the SDK's `.download()` uses) instead of the SDK, because the SDK
// buffers the whole object into memory. Uses the service role: Storage has no
// RLS policies by design, so callers must have checked access to the object
// themselves, and `objectPath` must already have passed hasUnsafePathSegment.
export function fetchStorageObject(
  bucket: string,
  objectPath: string,
  forwardHeaders: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<Response> {
  const upstreamPath = [bucket, ...objectPath.split('/')].map(encodeURIComponent).join('/')
  return fetch(`${process.env.SUPABASE_URL}/storage/v1/object/${upstreamPath}`, {
    headers: {
      apikey: process.env.SERVICE_ROLE_KEY!,
      Authorization: `Bearer ${process.env.SERVICE_ROLE_KEY}`,
      ...forwardHeaders,
    },
    signal,
  })
}
