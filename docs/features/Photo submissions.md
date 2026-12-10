---
tags: [lepetitmonde/feature]
---

# Photo submissions

Up: [[Le petit monde]] · Routes: "Send photos" on `/baby/[babyId]/albums`, review queue at `/baby/[babyId]/admin/photos` · Code: `src/utils/actions/photo_submissions.ts`, `src/utils/submission-access.ts`, `albums/_components/send_photos_modal.tsx`, `albums/_components/my_submissions.tsx`, `admin/_components/review_submissions.tsx`, `src/app/api/upload/route.ts`

Any member (viewer, contributor, admin) can send photos and videos to the family library without making a [[Feed]] post. A sent item stays **pending**: only the sender and the admins can see it. An admin then approves it, optionally filing it into an album, or rejects it. Sending never widens who can see anything.

## Sending

- A "Send photos" button on the [[Albums]] page, for non-admin members only (admins already have "Add photos"; the server still accepts their submissions). It needs access to the Albums page ([[Page settings]]) and, like the page itself, at least one circle.
- The dialog takes photos and videos (up to 30 per batch; photos 50 MB, HEIC 30 MB, videos 500 MB). Each opening is one batch (`batchId`); retries reuse it and only send the files that failed.
- Videos get a poster captured in the browser (`captureVideoThumbnail`) and uploaded next to them. If the capture fails the video is still sent.
- Files that were already sent (pending or approved) are skipped and counted in the toast.
- The sender sees a "Waiting for review" card above the tabs with their pending items, and can delete one (row and files go).
- Caps per sender and baby: 200 pending items, 10 pending videos (`SUBMISSION_LIMITS`). They are checked in the upload route before storing and again in `submitPhotos`.

## Storage and the duplicate check

Files go to `submissions/<userId>/<batchId>/<file>`, thumbnails to `.../thumbnails/<name>.jpg`. See [[Storage and media]] for the upload rules. The route hashes the stored bytes (sha256) for items sent by members: images from the buffer after HEIC conversion and metadata stripping, videos while they stream. A hit on `photo_submissions` or `album_photos.content_hash` of the same baby answers `{ duplicate: true }` and stores nothing (a duplicate video is removed after the upload, since its hash is only known at the end). `UNIQUE (baby_id, content_hash)` is the backstop.

**Upload receipts.** For each file stored under `submissions/`, the route returns an HMAC receipt (sha256 over baby, sender, path, content hash and the stored content type; a separate one for the thumbnail). The key is derived from `SERVICE_ROLE_KEY`, so there is no new variable (`upload-receipt.ts`). `submitPhotos` builds the paths itself, verifies the receipts, and so takes the hash and `mime_type` from what the route really stored, never from the client. `photo_submissions.storage_path` is unique. A path already recorded (pending or approved) or repeated in the batch is never inserted twice: after a lost response the retry reports those files as already recorded. Files are removed (skipped duplicate, delete, reject) only when no `photo_submissions` or `album_photos` row still references them. Only sent items carry hashes: hashing the rest of the library is a follow-up.

## Data

- `photo_submissions` holds **pending rows only**. It has RLS and no access for `anon`: senders see their own rows, admins all rows of their baby, and nobody can UPDATE. CHECK constraints pin `storage_path` and `thumbnail_path` to `submissions/<submitted_by>/`.
- It is a separate table instead of a `status` column on `album_photos` because `album_photos` has no RLS yet ([[Row Level Security]]) and every one of its read paths would need a filter. Pending items never reach `album_photos`, so none of those paths changes.
- **Approve** is the SQL function `approve_photo_submissions(baby, ids, album)`: one transaction that deletes the rows and inserts them into `album_photos` (appended after the current positions, in `taken_at` then `created_at` order), carrying `submitted_by` and `content_hash`. It checks `is_baby_admin` and that the album belongs to the baby. Two admins approving the same row at once is safe: only one gets it.
- **Reject** deletes the rows and their files. The sender is not told.
- Files stay at their path after approval. From then on `canSeeAlbumPhotoPath` decides who sees them (unsorted submissions = admins only, see [[Albums]]). The sender can always read their own `submissions/<theirId>/` path.

## Review (admins)

`/admin/photos` lists pending items grouped by sender and batch, newest first. A tile opens the lightbox (videos play); a round checkbox selects it, and "Select all" works per group. A bar offers **Approve** (a dialog with an album picker, "Unsorted" by default, and the circles that will see them) and **Reject** (with a confirmation). Actions run in chunks of 100. The [[Admin console]] hub shows a "Photos to review" card with the pending count, first in the grid while items wait.

## Credit

An approved photo keeps `submitted_by`. "Photo by {name}" is shown to everyone who can see the photo, as a caption in the lightbox, and in the admin photo info dialog. It is empty for admin uploads and when the sender deleted their account (`ON DELETE SET NULL`).

## Notifications

- `new_photo_submission` (admin-only type) goes to the baby's other admins once per batch, and not when the same sender already sent something in the last 10 minutes. It opens `/admin/photos`.
- `photo_submission_approved` goes to the sender, once per approve action ("{count} of your photos were added"), and opens the Albums page. No push on reject.

See [[Notifications pipeline]].

## Known limits

- **Folder budget.** Before writing under `submissions/<userId>/` the upload route lists the objects stored there (service-role storage client) and answers 429 over 400 files or about 14.5 GB, thumbnails included. Approved files, which stay in that folder, are not counted. Rows do not count, because orphaned files have no row. It is a bound, not an exact limit: a batch uploads in parallel and one file may overshoot.
- **Orphaned files have no sweeper.** Files stored but never recorded (the dialog closed between upload and `submitPhotos`, a rejected duplicate race) stay in storage: there is no job runner to clean them up. The folder budget is what bounds them.

- **Video location data is not removed.** Photos are stripped of EXIF, XMP and IPTC at upload, but videos are stored as recorded. A pending video is visible only to the admins and the sender, but once approved its metadata reaches everyone who can see it, including through [[Share links]]. This is the same exposure as feed videos. `.claude/plans/video-gps-strip.md` must cover `submissions/` and backfill the videos sent before it ships.
- **Data export**: only admins export ([[Data export]]), and their export includes `photo_submissions` (pending) and `album_photos` (approved) with their files.
- **Account deletion**: pending rows go with the user (cascade) but their files do not. `.claude/plans/account-deletion.md` must also remove `submissions/<userId>/` in each baby bucket.
- A sender who closes the dialog after the upload but before `submitPhotos` leaves files without a row; they are bounded only by the per-file and per-batch caps.
- `album_photos` has no RLS, so `submitted_by` is writable by any client with PostgREST access until the RLS rollout ([[Row Level Security]]).
