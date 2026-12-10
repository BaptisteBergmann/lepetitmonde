---
tags: [lepetitmonde/architecture]
---

# Storage and media

Up: [[Le petit monde]] · See also [[Feed]], [[Albums]], [[Share links]]

## Buckets

- **One Supabase Storage bucket per baby**, named after the baby's UUID, created lazily (`ensureBabyBucket`).
- One shared bucket for [[Bug reports]] screenshots (`ensureBugReportsBucket`).
- Storage has no policies for browser clients: only the server, with the service-role key, reads and writes. Helpers live in `src/utils/actions/storage.ts` (not a `'use server'` file).

## Upload: `POST /api/upload`

```mermaid
sequenceDiagram
  participant C as Client (use-supabase-upload)
  participant U as /api/upload
  participant S as Supabase Storage
  C->>U: stream file (?bucket=<babyId>&path=...)
  U->>U: getUser(), admin of that baby?<br/>path inside the bucket? content type allowed?
  alt HEIC / HEIF
    U->>U: convert to JPEG (heic-convert)
  end
  U->>S: stream body (service role)
  U-->>C: stored path
```

- A route handler, not a Server Action, so large videos are streamed instead of buffered in memory.
- Allowed types are listed in `upload-content-types.ts`; paths are checked by `storage-path.ts`.
- iPhone HEIC photos are converted to JPEG server-side.
- Videos are streamed as recorded, so their metadata (location included) is kept, including videos members send ([[Photo submissions]]).
- Thumbnails: images get a server-generated thumbnail (sharp); videos get a JPEG captured client-side (`video-thumbnail.ts`) uploaded alongside.
- **Member submissions**: `submissions/<userId>/<batchId>/<file>` (thumbnails under `thumbnails/`) is open to every member role, but only into their own folder (the second segment must equal the session's user id, else 403), and only with access to the Albums page and a circle (admins excepted). Images and videos are accepted, `thumbnails/` takes images only. Per-sender caps (200 pending, 10 pending videos) answer 429. The route also returns the sha256 `contentHash` of the stored bytes and skips an item already sent to the baby (`{ duplicate: true }`, nothing stored; a duplicate video is removed after upload). See [[Photo submissions]].
- Photo metadata (`image-metadata.ts`) is read for dates and shown in the photo info dialog.

## Read: `GET /api/storage/[babyId]/[...path]`

- Checks the session, membership and that the caller can see the content the path belongs to (`canViewStorageObject` in `feed-access.ts`).
- Proxies the bytes through the app's own HTTPS origin. A raw Supabase signed URL would point at an internal LAN host and be blocked as mixed content.
- Implements HTTP `Range` requests, which iOS Safari requires to play `<video>`.
- Responses are `private, no-cache` with the upstream `ETag` passed through, so every view re-runs the visibility check. This is deliberate: a longer cache would let media outlive circle removal, deletion or expiry.
- A member reads their own `submissions/<theirId>/` files, pending or approved. Once approved, other members follow the album's visibility (`canSeeAlbumPhotoPath`), and admins see everything.
- Story media stops being served (404 for non-admins) once the story expires, even before it is pruned.

## Public reads

`GET /api/share/[token]/[photoId]` serves photos to holders of a [[Share links|share link]], with no session. It resolves the token on the service role and only serves photos that belong to that share. EXIF metadata is stripped on this route.
