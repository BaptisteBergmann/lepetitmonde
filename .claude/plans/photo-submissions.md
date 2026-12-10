# Send photos (member photo and video submissions)

Status: approved
Approved by: user, 2026-12-09

## Decisions (2026-12-09, answers from the user)
1. **Entry point**: the Albums page only. Sending requires access to the Albums page, plus the existing circle rule.
2. **Videos are allowed in v1**, in the send flow, the upload route, client-side video thumbnails and review queue playback. **Known limitation:** the location metadata (GPS) inside sent videos is not removed. The user accepts this, because a pending video is visible only to the admins and the sender. Once an admin approves it, though, the video's location data reaches everyone who can see it. Once `.claude/plans/video-gps-strip.md` is built, it must also cover `submissions/` uploads, and its backfill must include the videos sent before it existed.
3. **Duplicate check, sent items only**: v1 skips a file that matches an item already sent, pending or approved. Hashing the rest of the library (admin uploads, posts, stories) is a follow-up.
4. **Export**: only admins export sent items. An admin export includes them both pending (`photo_submissions`) and approved (`album_photos`, already exported). A non-admin export includes no `photo_submissions` rows. Since commit 4e48c97 the whole data export is admin-only, so members export nothing.
5. **Admins**: "Send photos" is hidden for admins, who already have "Add photos". The server still accepts their submissions, as pending like everyone else's.
6. **Account deletion**: when a user is deleted, their pending rows go with them but their files in storage do not. `.claude/plans/account-deletion.md` must also remove the `submissions/<userId>/` folder in each baby bucket. Approved items stay, and their credit becomes null.
7. **Credit for everyone**: "Photo by {name}" shows to everyone who can see the photo, as a caption in `PhotoLightbox`, not only in the admin photo info dialog.
8. **No approve/reject inside the lightbox in v1**: review is select-then-bar only.
9. **Sender push on approve**: when an admin approves items, the sender gets one light push per approve action ("{count} of your photos were added"), deep-linking to the Albums page. No push on reject.
10. **Hub card first while items wait**: the "Photos to review" card sits first on the admin hub when the pending count is above 0, and in its normal place after Messages otherwise.

## Goal
Any member of a baby (viewer, contributor, admin) can send photos and videos to the family library without making a feed post. A sent item stays pending until an admin approves it. Until then, only the sender and the admins can see it. Sending never widens who can see anything. Admins review sent items in the admin hub, then approve them (optionally filing them into an album) or reject them.

## Out of scope
- Removing GPS from videos (Decision 2, `video-gps-strip.md`).
- Letting a member choose circles or an album. The admin decides where an item goes.
- Telling the sender when an item is approved or rejected (no push or inbox entry for the sender in v1).
- Sending from outside the Albums page (Decision 1).
- Adding `content_hash` to the existing upload flows (album, unsorted, post, story) and backfilling the library (Decision 3, follow-up).
- The app-wide RLS rollout (`rls.md`, owned by someone else). `album_photos` keeps having no RLS. Only the new table gets RLS.
- MCP tools for submissions.

## Current state
- **Library**: `album_photos` (baseline `20260916224141_create_albums.sql`, plus `..._album_photos_optional_album.sql`, `..._source_link.sql` and `20261206120100_album_photos_taken_at.sql`). The table has **no RLS**, and `anon` and `authenticated` have `GRANT ALL` on it. All of its visibility rules live in app code. `album_id IS NULL` means unsorted, and unsorted items are admin-only. The library already holds videos: post videos are mirrored in by `linkPostPhotos`. `src/components/photo_lightbox.tsx` plays `video/*` items, and recaps skip videos (`recaps.ts:271`).
- **Uploads**: `src/app/api/upload/route.ts` streams uploads to the per-baby bucket using the service role. Only editors pass `assertCanEditForUser`. Contributors are further limited to `posts|stories|anecdotes/<id>/...` (`isContributorUploadAllowed`). Allowed path layouts: `OWNED_PATH_RE` and `photos/<babyId>/<file>`.
  - Images are buffered. HEIC is converted to JPEG. `takenAt` is read (`readImageTakenAt`), then `stripImageMetadata` removes all EXIF, XMP and IPTC, including GPS. This fails closed. A server thumbnail is written to `<folder>/thumbnails/<name>.jpg`.
  - Videos are streamed through unchanged, after a magic-byte check (`hasVideoSignature`). Their metadata, GPS included, is kept. They get no server thumbnail and no `takenAt`.
  - Limits: `MAX_IMAGE_UPLOAD_BYTES` is 50 MB (`image-metadata.ts`), `MAX_VIDEO_UPLOAD_BYTES` is 500 MB (in the route, matching `create_post_modal.tsx`), and `ALBUM_LIMITS.filesPerUpload` is 30 (`album-limits.ts`).
- **Client video thumbnails**: `captureVideoThumbnail(file)` in `src/utils/video-thumbnail.ts`. `feed/_components/create_post_modal.tsx` (around lines 114–131) uploads the returned blob to `<folder>/thumbnails/<name>.jpg`, which goes through the image path of the route, so the JPEG is stripped.
- **Client upload pattern**: `albums/_components/add_photos_modal.tsx` uses `useSupabaseUpload` (`src/utils/actions/use-supabase-upload.ts`, keyed by `file.name`) and then calls `attachAlbumPhotos` or `attachUnsortedPhotos`. The send dialog copies this flow, plus the video thumbnail step from `create_post_modal.tsx`.
- **Storage proxy**: `GET /api/storage/[babyId]/[...path]` calls `canViewStorageObject` (`src/utils/feed-access.ts`). Admins see everything. Other members see a file only through a visible post, story or anecdote, or through `canSeeAlbumPhotoPath`. The proxy supports Range requests, which video playback needs.
- **Albums page**: `src/app/baby/[babyId]/albums/page.tsx`. `assertPageAccess(babyId, 'albums')` gates it (default role `viewer`, disabled by default). Non-admins in no circle see `PendingCircleAccessNotice`.
- **Photo info dialog**: `albums/_components/photo_info_modal.tsx`.
- **Admin hub**: `src/app/baby/[babyId]/admin/page.tsx` and `admin_hub_card.tsx`. Counts come from `getAdminHubSummary` (`src/utils/admin-summary.ts`). Each sub-route calls `assertPageAccess(babyId, 'admin')`.
- **Notifications**: `notifyUsers(babyId, type, {title, body, url}, ids)` (`src/utils/actions/notify.ts`, server-only) and `getBabyAdminIds(babyId, excludeUserId)` (`actions/access.ts`). The new-member push deep-links to `/baby/${babyId}/admin/members` (commit 9449a53). Enum migration pattern: `20261206130100_add_new_recap_notification_type.sql`. Type lists: `ALL_NOTIFICATION_TYPES` and `ADMIN_ONLY_TYPES` (`src/utils/notification-types.ts`).
- **Data export**: `src/utils/export/collect.ts`. The `isAdmin` branches decide what each member gets, and `MEDIA_TABLES` decides which tables' files are included.
- **RLS convention for new tables**: `20261206150000_data_exports.sql` and `20261023120000_harden_care_events_grants.sql` enable RLS, revoke ALL from `anon` and `authenticated`, then grant back only what is needed. Helpers: `is_baby_member`, `is_baby_admin`.
- **CLAUDE.md drift** (trust the code): Server Actions live in `src/utils/actions/`, not `app/actions/`. There is no `@/utils/supabase/client`.

## Approach
Pending items go in a **separate table, `photo_submissions`**, not in a `status` column on `album_photos`. When an admin approves, the row moves into `album_photos` in one transaction, carrying `submitted_by` and `content_hash`. When an admin rejects, the row and its storage objects are deleted.

**Why a separate table instead of a `status` column on `album_photos`:**
1. `album_photos` has no RLS and grants ALL to `authenticated`. Protecting a `status` column would mean enabling RLS on `album_photos`, which is the `rls.md` rollout. A new table can get RLS and a full revoke now.
2. With a `status` column, about 10 existing read paths would each need a filter, and one missed filter would leak pending items. With a separate table, those paths never see pending items, so none of them change.
3. The review queue and the sender's pending list both read one small table.

**Storage paths**: files go to `submissions/<userId>/<batchId>/<file>`. Thumbnails go to `.../<batchId>/thumbnails/<name>.jpg`: generated by the server for images, captured by the client for videos. The route accepts this layout from any member, but only when `<userId>` is the caller. Files stay at their path after approval, and from then on `canSeeAlbumPhotoPath` controls who can see them.

## Data and migrations
1. `<ts>_photo_submissions.sql`
   - `CREATE TABLE photo_submissions`:
     - `id uuid pk default gen_random_uuid()`
     - `baby_id uuid not null`, referencing `babies`, on delete cascade
     - `submitted_by uuid not null default auth.uid()`, referencing `users`, on delete cascade
     - `batch_id uuid not null`
     - `storage_path varchar not null`
     - `thumbnail_path varchar`
     - `mime_type varchar not null`
     - `taken_at date`
     - `content_hash text not null`, a sha256 hex digest
     - `created_at timestamptz default now()`
   - No `status` column. The table holds pending rows only.
   - Indexes:
     - `(baby_id, created_at)` for the review queue
     - `(baby_id, submitted_by)` for the sender's list and the caps
     - `UNIQUE (baby_id, content_hash)` as the duplicate backstop
   - `CHECK (storage_path LIKE 'submissions/' || submitted_by::text || '/%')`, and the same check on `thumbnail_path` when it is not null.
   - Enable RLS. `REVOKE ALL ... FROM anon, authenticated`. `GRANT SELECT, INSERT, DELETE TO authenticated` (no UPDATE). `GRANT ALL TO service_role`.
   - Policies:
     - `photo_submissions_select` `USING (is_baby_admin(baby_id) OR (submitted_by = auth.uid() AND is_baby_member(baby_id)))`
     - `photo_submissions_insert_own` `WITH CHECK (is_baby_member(baby_id) AND submitted_by = auth.uid())`
     - `photo_submissions_delete` `USING (is_baby_admin(baby_id) OR submitted_by = auth.uid())`
   - Without UPDATE there is no way to "approve" through this table. Approval goes only through the function below.
2. `<ts+100>_album_photos_submitted_by.sql`
   - `ALTER TABLE album_photos ADD COLUMN submitted_by uuid NULL REFERENCES users(id) ON DELETE SET NULL, ADD COLUMN content_hash text NULL`.
   - Partial index `(baby_id, content_hash) WHERE content_hash IS NOT NULL`. It is not unique, and in v1 only approved submissions fill it.
   - Grants stay unchanged (no RLS, per `rls.md`).
   - Add a comment for the RLS owner: `submitted_by` must be admin-only to write once RLS exists.
3. `<ts+200>_approve_photo_submissions.sql`
   - Function `approve_photo_submissions(p_baby_id uuid, p_ids uuid[], p_album_id uuid default null) returns int`, `SECURITY INVOKER`, `SET search_path = public`.
   - It raises an error if `NOT is_baby_admin(p_baby_id)`, or if `p_album_id` is not null and not in `p_baby_id`.
   - It inserts the matching submissions into `album_photos`, appended after the current max position of the album or the unsorted scope, in `taken_at` then `created_at` order. It copies `storage_path`, `thumbnail_path`, `mime_type`, `taken_at`, `submitted_by` and `content_hash`.
   - It deletes the moved submissions and returns the count, all in one transaction.
   - `REVOKE EXECUTE ... FROM public, anon`. `GRANT EXECUTE TO authenticated`.
4. `<ts+300>_add_new_photo_submission_notification_type.sql`: `ALTER TYPE notification_type ADD VALUE 'new_photo_submission'`. This must be its own file.
5. Regenerate `src/utils/supabase/database.types.ts` with `mise exec -- supabase gen types ...`.
6. Apply the migrations with `mise exec -- supabase db push --debug`. None of them is destructive.

## Limits
`SUBMISSION_LIMITS` in `album-limits.ts`, dependency-free so the client can use it:

| Limit | Value | Why |
|---|---|---|
| `filesPerBatch` | 30 (`ALBUM_LIMITS.filesPerUpload`) | Consistent with album uploads |
| Image max size | 50 MB (`MAX_IMAGE_UPLOAD_BYTES`); HEIC 30 MB (route) | Existing server caps, unchanged |
| Video max size | 500 MB (`MAX_VIDEO_UPLOAD_BYTES`) | Same as feed posts; the server cap already exists |
| `pendingPerUser` | 200 items per sender per baby | Bounds one sender's queue |
| `pendingVideosPerUser` | 10 pending videos per sender per baby | Without it, 200 × 500 MB = 100 GB of pending storage per sender; with it, videos are bounded at 5 GB |

Both caps count rows (`mime_type like 'video/%'` for videos), are checked in the route before storing and are re-checked in `submitPhotos`. Export the route's `MAX_VIDEO_UPLOAD_BYTES` and `MAX_HEIC_UPLOAD_BYTES` from a shared module (e.g. `upload-content-types.ts`) so the client uses the same numbers.

## Access and security
- **`POST /api/upload` with a `submissions/` path**:
  - Path must match `^submissions/<uuid>/<uuid>/(thumbnails/)?<FILE_SEGMENT>$`, and `segments[1]` must equal `user.id`. Otherwise the route returns 403.
  - The caller must be a member of any role (`getMemberAccess`). `assertCanEditForUser` is **not** used on this path.
  - The caller must have access to the Albums page (`assertPageAccessForUser(..., 'albums')`), and must be in a circle or be an admin.
  - Images and the allowed video types (`ALLOWED_VIDEO_CONTENT_TYPES`, with the existing signature check) are accepted. `thumbnails/` paths accept images only.
  - The caps above apply to main files only (not `thumbnails/`). Over a cap, the route returns 429 with `uploadApi.tooManyPending`.
  - Editors' existing paths are unchanged.
- **Duplicate check in the route** (main files under `submissions/` only):
  - The hash is the sha256 of the stored bytes.
  - **Images**: the bytes are buffered after HEIC conversion and metadata stripping. The route looks the hash up in `photo_submissions` and in `album_photos.content_hash` for this `baby_id`, using the admin client. On a hit it returns `200 { duplicate: true }` and stores nothing.
  - **Videos**: the bytes are not transformed. The route hashes them through a transform stream while they upload. Once the upload finishes, it runs the same lookup. On a hit, it removes the object it just stored and returns `{ duplicate: true }`.
  - Otherwise the route returns `contentHash` along with the existing fields.
  - Only sent items carry hashes in v1 (Decision 3).
  - A "duplicate" answer tells the caller that an identical item has already been sent to this baby. The caller already has the exact bytes, so this is accepted.
- **`src/utils/actions/photo_submissions.ts`** (`'use server'`). Every action calls `getAuthUser()` and creates a Pino child logger with `{ function, babyId }`.
  - **`submitPhotos(babyId, batchId, files)`**:
    - The caller must be a member with the page and circle rules above.
    - It enforces `files.length ≤ filesPerBatch`, image or allowed video MIME types only, and both caps.
    - Filenames must pass `hasUnsafePathSegment`. `taken_at` goes through `sanitizeTakenAt` (moved out of `albums.ts`) and is always null for videos. `batchId` must be a UUID.
    - The action builds the paths `submissions/${user.id}/${batchId}/...` itself.
    - It inserts through the user client (RLS `insert_own`) and skips rows that hit the unique `content_hash` index.
    - It sends **one** notification for the batch.
  - **`getMySubmissions(babyId)`**: returns the caller's pending rows.
  - **`deleteMySubmission(babyId, id)`**: filters on `.eq('submitted_by', user.id).eq('baby_id', babyId)`. A missing row and someone else's row both fail with `unauthorized`. Then it calls `removeStorageObjects` for the file and its thumbnail.
  - **`getPendingSubmissions(babyId)`**: requires `assertIsAdmin`. Returns the rows with the sender's first name and proxy URLs.
  - **`approveSubmissions(babyId, ids, albumId | null)`**: requires `assertIsAdmin`. Calls `assertAlbumInBaby` when an album is given. Takes at most 100 ids. Calls the RPC, then revalidates `/baby/${babyId}/albums` and `/baby/${babyId}/admin` (`'layout'`).
  - **`rejectSubmissions(babyId, ids)`**: requires `assertIsAdmin`. Selects the rows scoped to `baby_id`, deletes them, then calls `removeStorageObjects`. Rejected files are **deleted**: nobody sees them again, so keeping them would only hold personal data for no purpose.
- **Storage proxy**: when `kind === 'submissions'` and `ownerId === viewer.userId`, allow. Otherwise fall through to `canSeeAlbumPhotoPath`, so an approved item follows its album's visibility. Admins already pass. Video playback relies on the proxy's existing Range support.
- **Service role** is used only for what it already does: storage writes and removals, the duplicate lookup and `notifyUsers`. Every such query is scoped by a checked `baby_id`.
- **Notification**:
  - `new_photo_submission` goes to `getBabyAdminIds(babyId, user.id)`, once per `submitPhotos` call, which is one per upload batch.
  - Body: "{name} sent {count} photos/videos". URL: `/baby/${babyId}/admin/photos`.
  - It is skipped when the same sender already had a submission in this baby during the 10 minutes before this batch.
  - The type goes in `ALL_NOTIFICATION_TYPES` and `ADMIN_ONLY_TYPES`.
- **Video GPS** (Decision 2): pending videos are reachable only by admins and the sender. After approval, they follow album visibility and can be shared through share links with their metadata intact. This is the same exposure feed videos already have.

### Read paths of `album_photos`: audit
Pending items never reach `album_photos`, so **none of these needs a status filter**:

| Read path | File | Change |
|---|---|---|
| All photos, album detail, covers and counts | `actions/albums.ts` (`getAllAlbumPhotos` ~517, `getAlbums` ~466, album detail ~557) | Add the `submitted_by` first name to the select, for the credit |
| Unsorted position count | `albums-internal.ts` `nextUnsortedPosition`, `albums.ts` `insertPhotoRows` | none |
| On this day | `actions/on_this_day.ts:161`, `on-this-day.ts` | none |
| Recaps | `actions/recaps.ts:123` (videos already excluded at :271) | none |
| Share links | `actions/shares.ts:68`, `album-share.ts:87/110/170`, `api/share/[token]/[photoId]` | none |
| Storage proxy | `feed-access.ts` `canSeeAlbumPhotoPath`, `canViewStorageObject` | New `submissions/` own-path branch |
| Stories mirror | `actions/stories.ts:169` | none |
| Data export | `export/collect.ts:237` | Admin branch only: add `photo_submissions` (every row of the baby) and add it to `MEDIA_TABLES`. Non-admins get no `photo_submissions` rows (Decision 4). `album_photos` is unchanged: admins already get all of it, including approved sent items |
| MCP | `src/app/api/mcp/tools/*` | none (no album or photo tool) |
| Realtime relay | `realtime-relay.ts` | none (`photo_submissions` is not added to the publication) |

## Steps
Each step is one commit, followed by its CHANGELOG commit. Typecheck and lint must pass after each step.

1. **Migrations and types**: the four migrations and the regenerated types. Files: `supabase/migrations/<ts>_photo_submissions.sql`, `<ts>_album_photos_submitted_by.sql`, `<ts>_approve_photo_submissions.sql`, `<ts>_add_new_photo_submission_notification_type.sql`, `src/utils/supabase/database.types.ts`.
2. **Limits**:
   - Add `SUBMISSION_LIMITS`.
   - Move the video and HEIC byte caps to a shared module.
   - Move `sanitizeTakenAt` out of `albums.ts` into `album-limits.ts` or a new `taken-at.ts`.
   - Files: `src/utils/album-limits.ts`, `src/utils/upload-content-types.ts`, `src/app/api/upload/route.ts`, `src/utils/actions/albums.ts`.
3. **Upload route**:
   - The `submissions/` regex and member check.
   - Accepted types (images and videos; images only for `thumbnails/`).
   - Both caps.
   - Hashing: buffered for images, streamed for videos, with removal after upload on a duplicate.
   - The `duplicate` and `contentHash` response fields.
   - The `uploadApi.tooManyPending` key, and an update to the comment that lists the path layouts.
   - Files: `src/app/api/upload/route.ts`, `messages/en.json`, `messages/fr.json`.
4. **Upload hook**: pass `contentHash` and `duplicate` through (`finalHashes`, `duplicates`), keyed like `finalTakenAt`. File: `src/utils/actions/use-supabase-upload.ts`.
5. **Server actions**: `photo_submissions.ts` with the six actions, plus the `serverErrors` keys. Files: `src/utils/actions/photo_submissions.ts`, `messages/*.json`.
6. **Storage proxy and export**: the `canViewStorageObject` branch, and the admin-only `photo_submissions` entry in the export. Files: `src/utils/feed-access.ts`, `src/utils/export/collect.ts`.
7. **Notification**: type lists, `notificationTypes.new_photo_submission`, `pushNotifications.newPhotoSubmission.{title,body}`, and the call with the 10-minute guard. Files: `src/utils/notification-types.ts`, `src/utils/actions/photo_submissions.ts`, `messages/*.json`.
8. **Send UI (Albums page)**:
   - A "Send photos" entry for non-admin members who pass the page and circle rules.
   - `send_photos_modal.tsx`, based on `add_photos_modal.tsx`:
     - one `batchId` per opening, path `submissions/${userId}/${batchId}`
     - `allowedMimeTypes: ['image/*', 'video/*']`
     - a per-type size cap (from the shared constants) and `maxFiles` from `SUBMISSION_LIMITS`
     - for videos, `captureVideoThumbnail` and upload of the thumbnail to `.../thumbnails/<name>.jpg`, exactly as in `create_post_modal.tsx`
     - retries reuse `attachedNames`
     - the number of skipped duplicates is reported
   - `my_submissions.tsx`: a list of pending items, with a poster for videos and a delete button.
   - Files: `albums/page.tsx`, `albums/_components/albums_view.tsx`, new `albums/_components/send_photos_modal.tsx`, new `albums/_components/my_submissions.tsx`, `messages/*.json`.
9. **Credit**: "Photo by {name}" in the photo info dialog when `submitted_by` is set. Files: `albums/_components/photo_info_modal.tsx`, `actions/albums.ts`, `messages/*.json`.
10. **Review queue UI**:
    - `/baby/[babyId]/admin/photos` with `assertPageAccess(babyId, 'admin')`, `loading.tsx` (`admin_subpage_skeleton.tsx`) and `admin_subpage_header.tsx`.
    - A grid grouped by sender and batch, with a video badge on video posters. Playback opens `photo_lightbox.tsx`, which already plays `video/*` through the proxy.
    - Selection follows the `use_photo_selection.ts` pattern.
    - Approve or reject one item or the selection, with an optional album picker ("Unsorted" by default) and a reject confirmation.
    - A hub card with the pending count (`getAdminHubSummary.pendingPhotos`).
    - Files: `src/app/baby/[babyId]/admin/photos/{page,loading}.tsx`, new `admin/_components/review_submissions.tsx`, `admin/page.tsx`, `src/utils/admin-summary.ts`, `messages/*.json`.
11. **Docs**:
    - New `docs/features/Photo submissions.md`, including the video GPS limitation. Link it from `docs/Le petit monde.md` next to `[[Albums]]`.
    - Update `Contributor role.md`: in the Uploads row, `submissions/` is open to every role; the Albums row becomes "send photos (review)".
    - Update `Albums.md`: sending, credit, videos from submissions.
    - Update `Admin console.md`: the `/admin/photos` route, the hub card and the push target.
    - Update `Storage and media.md`: the `submissions/` path, the member rule, hashing and duplicates, the proxy rule, and the fact that sent videos are not stripped.
    - Update `Data export.md`: sent items are in admin exports only.
    - Update `Notifications pipeline.md` if it lists the notification types.
    - Add a note in `.claude/plans/video-gps-strip.md` (cover `submissions/`) and `.claude/plans/account-deletion.md` (remove `submissions/<userId>/`).
12. **Wrap-up**: apply the migrations, run the manual checks, set the status and move this plan to `done/`.

## Translations
Add these to `en.json` and `fr.json` (wording is up to the designer):
- `uploadApi.tooManyPending`
- `serverErrors.tooManyPending`, `serverErrors.tooManyPendingVideos`, `serverErrors.tooManyFiles` (reuse it if it exists)
- `albums.send.*`: button, title, hint ("an admin will review them"), submit, success with count, `duplicatesSkipped` (plural), video too large, errors
- `albums.mySubmissions.*`: title, empty state, delete, delete confirm
- `albums.photoInfo.photoBy` ("Photo by {name}")
- `admin.hub.photos.*`: card title, pending count (plural)
- `admin.photos.*`: title, empty state, approve, reject, approve selected, reject selected, album picker label, "Unsorted", reject confirm, toasts, video label
- `notificationTypes.new_photo_submission`
- `pushNotifications.newPhotoSubmission.title` and `.body` (`{name}`, `{count}` plural), reusing `newMember.unnamedFallback`

## Design

Existing patterns reused: `Modal` (`src/components/modal.tsx`, z-[60]), `Dropzone` (`src/components/dropzone.tsx`), `useConfirm` (`src/components/confirm_provider.tsx`), `Select` (`src/components/ui/select.tsx`, z-[70]), `PhotoLightbox`, `AdminHubCard`, `AdminSubpageHeader`, `AdminSubpageSkeleton`, `usePhotoSelection`, sonner toasts. Tokens: `landing-*` colours, `bg-primary`, `text-destructive`, `rounded-2xl` buttons and cards, `font-display` (Fraunces) for headings and card titles only, DM Sans for everything else. The app is light-themed only in these screens; use tokens exclusively so any dark mode follows. No raw hex.

### User flow
Sender:
1. Non-admin member opens Albums → sees a primary "Send photos" button at the top right of the tab row (full width on mobile), and in both empty states.
2. Taps it → "Send photos" dialog with a short hint "An admin will look at them before the family sees them", and the dropzone (photos and videos).
3. Picks files (up to 30) → list with thumbnail or video icon, name, size. Oversize or wrong-type files show an inline error and block sending until removed.
4. Taps "Send" → button shows "Sending 3 of 12…", each row shows its own status.
5. Done, all fine → dialog closes, toast "12 sent. An admin will review them." and a "Waiting for review" card appears above the tabs.
6. Done, some skipped as duplicates → dialog closes if nothing failed, toast "9 sent. 3 were already sent, so we skipped them."
7. Some failed → dialog stays open, failed rows in red, button becomes "Retry failed", toast "2 could not be sent".
8. Sender opens "Waiting for review" → sees thumbnails of their pending items, taps the trash on one → confirm "Remove this photo from the review? It will be deleted." → item disappears.

Admin:
1. Gets a push "Marie sent 5 photos" (existing pipeline) or sees the hub card "Photos to review" with a number badge → taps → `/admin/photos`.
2. Sees pending items grouped by sender and send time, taps a thumbnail → lightbox (video plays) → closes.
3. Selects items with the round checkbox on each tile, or "Select all" on a group header → bottom bar shows "Approve (4)" and "Reject".
4. "Approve" → small dialog: "Add to album" select (default "Unsorted (admins only)") → "Approve" → toast "4 photos approved", items vanish, count drops.
5. "Reject" → confirm "Reject 4 items? They will be deleted for good." → toast "4 items rejected".
6. Photo info dialog on an approved item shows "Photo by Marie".

### Screens

#### 1. Albums toolbar: "Send photos" entry (edit `albums_view.tsx`)
Wireframe (mobile, non-admin):
```
 [ All photos | Albums ]        (tabs, unchanged)
 [ Send photos  (icon) ]        <- full width primary
 +-- Waiting for review (3) --- v +   <- only if >0
 | [img][img][vid]                 |
 +---------------------------------+
 [ grid of photos ...            ]
```
- Layout: in the existing toolbar row (`flex flex-col gap-3 sm:flex-row`), render for `!isAdmin` a single `Button` with the same classes as the admin buttons (`h-11 flex-1 gap-2 rounded-2xl cursor-pointer sm:h-9 sm:flex-none pointer-coarse:min-h-11`), icon `Send` from lucide (`h-4 w-4`, `aria-hidden`), label `albums.send.button`. Primary variant (it is the one action for these users). On `sm+` it sits right of the tabs like the admin buttons.
- Empty states: in the "All photos" empty state add the same button under the text for non-admins (mirrors the admin "Add photos" button, `variant="outline"` there; use default variant here since it is the only action). Albums-tab empty state: no button (members cannot create albums).
- Admins never see it (Decision 5). `AlbumsView` gets `canSend: boolean` (= `!isAdmin`; the circle rule is already enforced earlier on the page because non-circle users get `PendingCircleAccessNotice`) and `mySubmissions`.
- Components: existing `Button`. State `sendOpen` mirrors `addPhotosOpen`.
- Typography/colour: as admin buttons.
- Interactions: opens `SendPhotosModal`.

#### 2. SendPhotosModal (`albums/_components/send_photos_modal.tsx`, based on `Modal` + `Dropzone`)
Wireframe (mobile, files chosen):
```
+------------------------------------+
| (Send) Send photos              X  |
|------------------------------------|
| An admin will look at your photos  |
| and videos before the family sees  |
| them. Only you and the admins can  |
| see them until then.               |
|                                    |
| +- dropzone ---------------------+ |
| | [img] IMG_01.jpg    2.1 MB   x | |
| | [vid] baby.mp4     84 MB     x | |
| |       Uploading...             | |
| | [img] IMG_03.jpg   Already sent| |
| | [img] big.jpg  Too large (50MB)| |
| | Photos up to 50 MB, videos up  | |
| | to 500 MB. 30 files max.       | |
| +--------------------------------+ |
|------------------------------------|
|             [Cancel] [Send 12 ]    |
+------------------------------------+
```
- Layout: same shell as `add_photos_modal.tsx` (`p-5 flex-1 overflow-y-auto` body, footer `border-t border-landing-border bg-landing-background flex justify-end gap-2 px-5 py-3.5`). Hint paragraph above the dropzone: `text-sm text-landing-muted mb-3`. Full-height sheet on mobile exactly as `Modal` already behaves. On `sm+` same centred modal as other dialogs, no change.
- Components: `Modal`, `Dropzone`, `DropzoneEmptyState`, `DropzoneContent`, `Button`, `Loader2`. Hook `useSupabaseUpload` with `allowedMimeTypes: ['image/*','video/*']`, `maxFiles: SUBMISSION_LIMITS.filesPerBatch`.
- Needed small change to the shared `Dropzone` (flag for builder): it has a single `maxFileSize`. Pass the larger one (500 MB) to the hook and validate per type with a `validator`-style check in the modal (image over 50 MB, HEIC over 30 MB), producing the existing `file.errors` entry with a new message key `dropzone.imageTooLarge` ("Photos can be up to {maxSize}; this one is {fileSize}"). The footer help line under the dropzone must state both limits: add a prop `maxFileSizeLabel?: string` to `DropzoneEmptyState` (default behaviour unchanged) and pass `albums.send.limitsHint` ("Photos up to 50 MB, videos up to 500 MB"). Also add an optional `duplicateNames?: string[]` prop on `DropzoneContent`; for those rows it shows "Already sent, skipped" in `text-xs text-muted-foreground` with a `CheckCircle`-less neutral look (not red, not green), and hides the remove button.
- Typography and colour: title row same as other modals (`Send` icon `h-4.5 w-4.5 text-primary`). Per-row status text: uploading `text-muted-foreground`, done `text-primary`, duplicate `text-muted-foreground`, failed `text-destructive`.
- Interactions:
  - One `batchId = crypto.randomUUID()` created once per opening (`useState(() => crypto.randomUUID())`), path `submissions/${userId}/${batchId}`. `userId` is passed from the server page.
  - Videos: before upload, `captureVideoThumbnail(file)` then upload the thumbnail to `.../thumbnails/<name>.jpg` as in `create_post_modal.tsx`. If capture fails, send the video without a thumbnail (queue tiles then show the generic video tile, see below); do not block.
  - Submit button label while pending: `Sending {current} of {total}…` (reuse the `uploadProgress` pattern, with `aria-busy`). Cancel is disabled mid-send; closing via X mid-send asks nothing but is blocked (same as add photos: `disabled` while pending). Closing after partial success calls `router.refresh()`.
  - Duplicates: files the route answers `duplicate: true` are not attached and are counted. Final toast mentions them.
  - Caps reached: if `submitPhotos` or the route answers 429, show an inline `Alert`-style block (`rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive`, `role="alert"`) above the dropzone with the "too many waiting" message, keep dialog open. The "Send" button stays disabled while the file count plus pending count would exceed `pendingPerUser` (show "You have 195 items waiting. You can send 5 more." as a hint line under the dropzone when `pending + files > 200`, same for videos with 10).
  - Retry: reuses `attachedNames` logic from `add_photos_modal.tsx` unchanged.

#### 3. "Waiting for review" card for the sender (`albums/_components/my_submissions.tsx`)
Wireframe (mobile, expanded):
```
+--------------------------------------+
| (clock) Waiting for review (3)     v |
| Only you and the admins see these.   |
|--------------------------------------|
| +------+ +------+ +------+           |
| | img  | | img  | |[>]vid|           |
| |   [T]| |   [T]| |   [T]|           |
| +------+ +------+ +------+           |
+--------------------------------------+
```
- Layout: rendered by `AlbumsView` above the `Tabs.Root`, only when `mySubmissions.length > 0` and the user is not admin. A card `rounded-2xl border border-landing-border bg-landing-surface`. The header is a full-width `button` (min-h-11) toggling expansion, `aria-expanded`, chevron rotating (`motion-safe:transition-transform`). Collapsed by default when more than 6 items, expanded when 6 or fewer. Body: `grid grid-cols-3 sm:grid-cols-4 gap-1.5 p-3`, tiles `aspect-square rounded-xl overflow-hidden bg-landing-background relative`, same as the photo grid.
- Each tile: thumbnail `<img alt="">` (`loading="lazy"`). Video tiles carry a bottom-left badge: `Play` icon in a `rounded-full bg-black/55 text-white h-6 w-6` disc with a visually hidden "Video" label; if no thumbnail, a `Film` icon centred on `bg-muted`. Delete button top-right: `Trash2` icon in a `h-8 w-8 rounded-full bg-black/55 text-white` visual disc inside a 44px hit area (`touch-target` helper already used in `albums_view.tsx`), `aria-label` "Remove this photo from the review" (includes "video" variant by mime). Always visible (no hover reveal, not tied to hover for touch users).
- Tapping the tile body (not the delete) opens `PhotoLightbox` on the pending items only (they are proxy URLs the sender is allowed to read); `alt` prop "Waiting for review".
- Components: `useConfirm` for delete confirm; `deleteMySubmission` action; `router.refresh()` afterwards; optimistic removal of the tile (restore it plus `toast.error` on failure).
- Typography/colour: title `text-sm font-semibold text-landing-foreground`; helper `text-xs text-landing-muted`; clock icon in a `bg-primary/10 text-primary` circle like `PendingCircleAccessNotice`.
- Larger screens: card max width follows the page (`max-w-4xl`); grid 4 columns.

#### 4. Admin review queue (`/baby/[babyId]/admin/photos`, `admin/_components/review_submissions.tsx`)
Wireframe (mobile):
```
 < Admin
 Photos to review                (font-display h1 via AdminSubpageHeader)
 5 waiting

 Marie  -  Today 14:02          [Select all]
 4 items
 +------+ +------+ +------+
 |(o)   | |(o)   | |(o)[>]|     (o) = 44px select target
 +------+ +------+ +------+
 +------+
 |(o)   |
 +------+

 Paul  -  Yesterday
 ...

 (fixed bottom bar, only when >=1 selected)
 +----------------------------------+
 | [ Reject ]   [ Approve (4)  ]    |
 +----------------------------------+
```
- Layout: container `mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-12`, header `AdminSubpageHeader` (title `admin.photos.title`). Groups are sections ordered newest first; one section per `(submitted_by, batch_id)`. Section header row: sender first name (`font-display text-base font-semibold`) and a muted line "4 items, sent today at 14:02" (`text-xs text-landing-muted`, date via `date-fns` with `getDateFnsLocale` as in `photo_info_modal.tsx`), and on the right a text button "Select all" / "Deselect all" (`min-h-11`, `text-sm text-primary`) for that group. Unknown sender name falls back to `newMember.unnamedFallback`-style "A family member" (new key `admin.photos.unknownSender`).
- Grid: `grid grid-cols-3 sm:grid-cols-4 gap-1.5` of tiles identical to the albums photo grid. On `sm+` the container is `max-w-3xl` so tiles stay ~150px.
- Tile behaviour (no hidden gestures): the whole tile button opens the lightbox (view). A separate always-visible round checkbox at the top-left (visual `h-6 w-6` ring-2 white circle like `albums_view.tsx` selection, inside a 44px transparent hit area, `role="checkbox"`, `aria-checked`, `aria-label` "Select photo 3 of 12 from Marie") toggles selection. Video tiles: bottom-left `Play` disc badge and, in the lightbox, native controls (`PhotoLightbox` already does this). Long-press is not used.
- Bottom action bar (new `ReviewBar`, built like `albums/_components/selection_bar.tsx`: `fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md flex gap-2 rounded-2xl border border-landing-border bg-background p-2 shadow-lg animate-in slide-in-from-bottom-4 fade-in motion-reduce:animate-none`). The albums bar sits above the mobile bottom nav and the bug-report button (`bottom-[calc(7rem+...)] md:bottom-20`); admin sub-pages share the same chrome so reuse the exact same bottom offsets as `SelectionBar`. Contents: outline destructive-text `Reject` button (`h-11 rounded-2xl`, `Trash2` icon, label "Reject") and primary `Approve ({count})` button (`flex-1`, `Check` icon). Plus `sr-only aria-live="polite"` count line like `SelectionBar`. Page gets `pb-28` while the bar shows so the last row is not covered. z-40 per `docs/z-index.md`.
- Approve dialog (`Modal`, z-[60]): title "Approve {count} items", a `Label` + `Select` "Add to album" (`SelectContent` is z-[70] already) with first option "Unsorted (only admins see them)" selected by default, then the album names; below it a muted line listing which circles will see them when an album is picked (reuse the badge logic in `photo_info_modal.tsx`: `Badge variant="secondary"` per circle, `Lock` badge for unsorted). Footer: `Cancel`, primary `Approve`. Pending state `Loader2` + disabled.
- Reject: `useConfirm` ("Reject {count} items? They will be deleted for good and the sender will not be told."), destructive confirm button as the existing confirm provider does.
- Empty queue after the last approve: swaps to the empty state with no reload flash (`router.refresh()` after the action; the client list removes approved ids optimistically).
- Components: `AdminSubpageHeader`, `Modal`, `Select`, `Badge`, `Button`, `PhotoLightbox`, `useConfirm`, `usePhotoSelection` (reuse; add a `selectMany(ids)`/`clearMany(ids)` helper for "Select all" per group if missing).
- Interactions: selection persists across groups; changing nothing else resets it. Approve/reject buttons disabled with count 0 (bar is hidden at 0 anyway). Max 100 ids per action: if more are selected, the Approve dialog processes in chunks of 100 sequentially with progress "Approving 100 of 240…" and a single summary toast.
- Larger screens: same layout; the bar stays centred at `max-w-md`.

#### 5. Admin hub card (`admin/page.tsx`)
- Add one `<li>` to the grid after Messages: `AdminHubCard` with `ImageIcon`-family icon (`Images` from lucide, `size-5`), title `admin.hub.photos.title` ("Photos to review"), summary `admin.hub.photos.summary` (plural, "3 waiting" or, at 0, "Nothing waiting"), `badge={summary.pendingPhotos}` (hidden at 0 by the card already). `href={`${base}/photos`}`. No change to `AdminHubCard` itself. With 6 cards the 2-column grid on `sm+` stays balanced.

#### 6. "Photo by {name}" credit (`photo_info_modal.tsx`)
Wireframe:
```
 [ image preview ]
 Added on 3 December 2026   [Post]
 Photo by Marie
 Album: [ Unsorted v ] [Move]
```
- Layout: directly under the existing date row, one line `text-sm text-landing-muted` with a `UserRound` icon (`h-3.5 w-3.5`, `aria-hidden`) before text, only when the photo has a `submittedByName`. If `submitted_by` is set but the name is empty, show nothing (never "Photo by null"). If the sender account was deleted, `submitted_by` is null so nothing shows.
- Components: no new components. Add `submittedByName: string | null` to the photo type returned by `actions/albums.ts`.

### States
- Loading:
  - Send dialog: per-row "Uploading…" and the button spinner `Loader2` with `Sending n of N…`. Video thumbnail capture shows "Preparing…" in the row for a second or two.
  - Sender card: server-rendered inside the existing `AlbumsSkeleton` Suspense, no extra skeleton.
  - Review queue: `admin/photos/loading.tsx` renders `AdminSubpageSkeleton` (same as the other sub-routes). Approve/reject buttons show `Loader2` and are disabled while pending.
- Empty:
  - Sender card hidden when nothing is waiting.
  - Queue: centred `ImageOff`-style icon in a `bg-primary/10` circle (like `PendingCircleAccessNotice`), text "Nothing to review. When someone sends photos, they will show up here." and a link button back to the admin hub.
  - Hub card summary "Nothing waiting".
- Error:
  - Send: per-file failure shown on the row ("Could not send. {reason}") with retry button; whole-action failure toast `albums.send.error` and dialog stays open; caps reached inline alert (see above); 413/415 messages mapped to "This file is too big" / "This type of file is not supported".
  - Sender delete failure: toast "Could not remove it. Try again." and the tile returns.
  - Queue load failure: reuse the `error.tsx` boundary pattern of other admin sub-routes (`albums/error.tsx` style) with a "Try again" button. Approve/reject failure: toast and items remain selected.
  - Item already handled by another admin (approve returns fewer than requested): toast "Some items were already handled by another admin" and the list refreshes.
- Success: toasts via sonner (see Copy); sender card updates through `router.refresh()`; queue removes items immediately; hub count refreshes through `revalidatePath`.
- Offline / slow:
  - Send: if `navigator.onLine` is false when opening submit, disable "Send" and show the inline hint "You are offline. Reconnect to send." Large videos can take a long time: the row shows a determinate percentage if the hook exposes it, otherwise "Uploading…"; add a one-line note under the dropzone when any video is selected: "Videos can take a few minutes. Keep this window open." If the connection drops mid-send, the failed rows turn red with "Connection lost" and "Retry failed" resumes only the failures (existing `attachedNames` and `successes` logic).
  - Queue: video loading shows the native poster/spinner; lightbox already handles it. Approve/reject while offline fails with the toast above; nothing is removed optimistically before success for reject/approve (only after the action resolves), to avoid items reappearing.

### Copy
| Key | English | French |
|-----|---------|--------|
| albums.send.button | Send photos | Envoyer des photos |
| albums.send.title | Send photos | Envoyer des photos |
| albums.send.hint | An admin will look at your photos and videos before the family sees them. Until then, only you and the admins can see them. | Un administrateur regardera vos photos et vidéos avant que la famille les voie. D'ici là, seuls vous et les administrateurs pouvez les voir. |
| albums.send.limitsHint | Photos up to {photoSize}, videos up to {videoSize}. {count} files at most. | Photos jusqu'à {photoSize}, vidéos jusqu'à {videoSize}. {count} fichiers maximum. |
| albums.send.videoHint | Videos can take a few minutes. Keep this window open. | Les vidéos peuvent prendre quelques minutes. Gardez cette fenêtre ouverte. |
| albums.send.submit | Send | Envoyer |
| albums.send.submitCount | Send {count} | Envoyer {count} |
| albums.send.progress | Sending {current} of {total}… | Envoi de {current} sur {total}… |
| albums.send.preparing | Preparing… | Préparation… |
| albums.send.retry | Retry failed | Réessayer les échecs |
| albums.send.cancel | Cancel | Annuler |
| albums.send.success | {count, plural, one {# item sent. An admin will review it.} other {# items sent. An admin will review them.}} | {count, plural, one {# élément envoyé. Un administrateur va le regarder.} other {# éléments envoyés. Un administrateur va les regarder.}} |
| albums.send.duplicatesSkipped | {count, plural, one {# was already sent, so we skipped it.} other {# were already sent, so we skipped them.}} | {count, plural, one {# avait déjà été envoyé, nous l'avons ignoré.} other {# avaient déjà été envoyés, nous les avons ignorés.}} |
| albums.send.duplicateRow | Already sent, skipped | Déjà envoyé, ignoré |
| albums.send.failedCount | {count, plural, one {# item could not be sent} other {# items could not be sent}} | {count, plural, one {# élément n'a pas pu être envoyé} other {# éléments n'ont pas pu être envoyés}} |
| albums.send.connectionLost | Connection lost | Connexion perdue |
| albums.send.offline | You are offline. Reconnect to send. | Vous êtes hors ligne. Reconnectez-vous pour envoyer. |
| albums.send.videoTooLarge | This video is over {maxSize}. | Cette vidéo dépasse {maxSize}. |
| albums.send.pendingRoom | {pending} items are already waiting. You can send {remaining} more. | {pending} éléments sont déjà en attente. Vous pouvez en envoyer {remaining} de plus. |
| albums.send.pendingRoomVideos | {pending} videos are already waiting. You can send {remaining} more. | {pending} vidéos sont déjà en attente. Vous pouvez en envoyer {remaining} de plus. |
| albums.send.error | Could not send your files. Please try again. | Impossible d'envoyer vos fichiers. Veuillez réessayer. |
| dropzone.imageTooLarge | Photos can be up to {maxSize}; this one is {fileSize}. | Les photos peuvent faire jusqu'à {maxSize} ; celle-ci fait {fileSize}. |
| albums.mySubmissions.title | {count, plural, one {Waiting for review (#)} other {Waiting for review (#)}} | En attente de validation ({count}) |
| albums.mySubmissions.hint | Only you and the admins can see these. | Seuls vous et les administrateurs pouvez les voir. |
| albums.mySubmissions.video | Video | Vidéo |
| albums.mySubmissions.delete | Remove this photo from the review | Retirer cette photo de la validation |
| albums.mySubmissions.deleteVideo | Remove this video from the review | Retirer cette vidéo de la validation |
| albums.mySubmissions.deleteConfirm | Remove this item from the review? It will be deleted. | Retirer cet élément de la validation ? Il sera supprimé. |
| albums.mySubmissions.deleteError | Could not remove it. Try again. | Impossible de le retirer. Réessayez. |
| albums.mySubmissions.lightboxAlt | Waiting for review | En attente de validation |
| albums.photoInfo.photoBy | Photo by {name} | Photo de {name} |
| serverErrors.tooManyPending | You already have {max} items waiting for review. Wait for an admin to review them. | Vous avez déjà {max} éléments en attente de validation. Attendez qu'un administrateur les examine. |
| serverErrors.tooManyPendingVideos | You already have {max} videos waiting for review. Wait for an admin to review them. | Vous avez déjà {max} vidéos en attente de validation. Attendez qu'un administrateur les examine. |
| serverErrors.tooManyFiles | You can send up to {max} files at a time. | Vous pouvez envoyer {max} fichiers à la fois. |
| uploadApi.tooManyPending | Too many items are waiting for review. | Trop d'éléments sont en attente de validation. |
| admin.hub.photos.title | Photos to review | Photos à valider |
| admin.hub.photos.summary | {count, plural, =0 {Nothing waiting} one {# waiting} other {# waiting}} | {count, plural, =0 {Rien en attente} one {# en attente} other {# en attente}} |
| admin.photos.title | Photos to review | Photos à valider |
| admin.photos.subtitle | {count, plural, one {# item waiting} other {# items waiting}} | {count, plural, one {# élément en attente} other {# éléments en attente}} |
| admin.photos.groupMeta | {count, plural, one {# item} other {# items}}, sent {date} | {count, plural, one {# élément} other {# éléments}}, envoyé {date} |
| admin.photos.unknownSender | A family member | Un membre de la famille |
| admin.photos.selectAll | Select all | Tout sélectionner |
| admin.photos.deselectAll | Deselect all | Tout désélectionner |
| admin.photos.selectItem | Select photo {n} of {total} from {name} | Sélectionner la photo {n} sur {total} de {name} |
| admin.photos.openItem | View photo {n} of {total} from {name} | Voir la photo {n} sur {total} de {name} |
| admin.photos.video | Video | Vidéo |
| admin.photos.approve | Approve | Valider |
| admin.photos.approveSelected | Approve ({count}) | Valider ({count}) |
| admin.photos.reject | Reject | Refuser |
| admin.photos.approveTitle | {count, plural, one {Approve # item} other {Approve # items}} | {count, plural, one {Valider # élément} other {Valider # éléments}} |
| admin.photos.albumLabel | Add to album | Ajouter à l'album |
| admin.photos.unsorted | Unsorted (only admins see them) | Non classé (visible uniquement par les admins) |
| admin.photos.visibleTo | Visible to | Visible par |
| admin.photos.approveProgress | Approving {done} of {total}… | Validation de {done} sur {total}… |
| admin.photos.rejectConfirm | {count, plural, one {Reject # item? It will be deleted for good and the sender will not be told.} other {Reject # items? They will be deleted for good and the sender will not be told.}} | {count, plural, one {Refuser # élément ? Il sera supprimé définitivement et l'expéditeur ne sera pas prévenu.} other {Refuser # éléments ? Ils seront supprimés définitivement et l'expéditeur ne sera pas prévenu.}} |
| admin.photos.approved | {count, plural, one {# item approved} other {# items approved}} | {count, plural, one {# élément validé} other {# éléments validés}} |
| admin.photos.rejected | {count, plural, one {# item rejected} other {# items rejected}} | {count, plural, one {# élément refusé} other {# éléments refusés}} |
| admin.photos.alreadyHandled | Some items were already handled by another admin. | Certains éléments ont déjà été traités par un autre administrateur. |
| admin.photos.actionError | Something went wrong. Please try again. | Une erreur est survenue. Veuillez réessayer. |
| admin.photos.empty | Nothing to review. When someone sends photos, they will show up here. | Rien à valider. Quand quelqu'un enverra des photos, elles apparaîtront ici. |
| admin.photos.backToHub | Back to admin | Retour à l'administration |
| admin.photos.lightboxAlt | Photos to review | Photos à valider |
| notificationTypes.new_photo_submission | New photos to review | Nouvelles photos à valider |
| pushNotifications.newPhotoSubmission.title | New photos to review | Nouvelles photos à valider |
| pushNotifications.newPhotoSubmission.body | {name} sent {count, plural, one {# item} other {# items}} | {name} a envoyé {count, plural, one {# élément} other {# éléments}} |

Note on `albums.mySubmissions.title`: write it as `Waiting for review ({count})` / `En attente de validation ({count})` with no plural block (the label is the same for one and many); the plural block above is unnecessary.

### Accessibility
- All dialogs use `Modal` (focus trap, Escape, z-[60]); the album `Select` inside the approve dialog is z-[70] by default. Lightbox is z-[60] and opens above the page but is never opened from inside a modal here.
- Icon-only controls have labels: the sender's delete (includes whether it is a photo or video), the review tile's select checkbox (name and position), the group "Select all" is a text button. Tiles that open the lightbox have `aria-label` with position and sender, since thumbnails have empty alt (they are decorative previews of untitled user photos; the labelled button carries the meaning).
- Selection state is exposed with `role="checkbox"` and `aria-checked`; a polite live region announces "{count} selected" (same as `SelectionBar`).
- Touch targets: all tiles' select and delete controls have a 44px hit area; the bar buttons are `h-11`; "Send photos" is `h-11` on mobile.
- Per-file upload status is text, not colour alone ("Already sent, skipped", "Could not send"). Cap errors use `role="alert"`.
- The video badge is conveyed by a visually hidden "Video" text, not just the play icon.
- Expand/collapse of "Waiting for review" uses a real button with `aria-expanded` and `aria-controls`.
- Motion: bar slide-in uses `animate-in ... motion-reduce:animate-none`; chevron rotation uses `motion-safe:transition-transform`; skeleton uses `motion-safe:animate-pulse`.
- Focus: after approving or rejecting, focus moves to the section heading of the page (`tabIndex={-1}` on the `h1`) when the list empties, otherwise stays on the next remaining select control. After sender delete, focus moves to the card header button.
- Contrast: uses existing `text-landing-muted` on `landing-surface` only for secondary text of at least 12px; white-on-`bg-black/55` for overlay badges like the existing info button.

### Questions
1. **Credit visibility.** The info dialog is only reachable by admins today (`isAdmin &&` on the info button in `albums_view.tsx`), so "Photo by Marie" would be seen by admins only. Should everyone who can see the photo also see the credit? If yes, it needs a caption in `PhotoLightbox` too (adds a small bottom line "Photo by Marie"), which I did not design because the plan only names the info dialog.
2. **Approve or reject while viewing.** I designed select-then-bar, which covers one by one (select one tile) and bulk. A faster one-by-one flow would be Approve and Reject buttons inside the lightbox while viewing a pending item, but that changes the shared `PhotoLightbox`. Do you want that in v1?
3. **Sender feedback.** The sender sees their items simply vanish when approved or rejected (Out of scope: no notification). Is that acceptable for non-tech-savvy relatives, or should the "Waiting for review" card at least keep a one-line explanation like "Items disappear from this list once an admin has looked at them"? I added that wording only implicitly in the hint; it is cheap to add a line.
4. **Hub card placement and name.** I put "Photos to review" after Messages. Say if you prefer it first, since it is the one card that asks for action.
5. **Plan impact for the planner.** (a) `Dropzone` needs the small additions described (two size limits, duplicate row status), which touches a shared component used by other flows; they are additive and optional. (b) The "Waiting for review" and queue screens need the sender's pending rows (`getMySubmissions`) passed through `albums/page.tsx` and the user id passed to the modal. (c) The plan's counts of pending items for the "You can send N more" hint need the pending counts (total and videos) returned by `getMySubmissions`.

## Risks and open questions
1. **Video GPS after approval** (accepted, Decision 2): an approved video keeps its location metadata for everyone who can see it and in share links, until `video-gps-strip.md` ships.
2. **Orphaned files**: if the sender closes the dialog after the upload but before `submitPhotos`, files stay under `submissions/<userId>/<batchId>/` with no row. The caps count rows, so orphans are bounded only by the per-batch and per-file caps. That can be up to 15 GB for a batch of 30 videos, the same exposure as feed uploads today. A periodic cleanup is a possible follow-up.
3. **Duplicates of videos are detected only after the upload**, so the bytes are transferred and then removed.
4. **`album_photos` has no RLS** (existing issue): a member who could reach PostgREST directly could already write `album_photos`, now including `submitted_by`. This belongs to the `rls.md` rollout. A hand-off note goes in the migration and the docs.
5. **Notification spam**: the 10-minute merge window is a heuristic.

## How to verify
1. **Viewer sends photos and a video.** As a viewer in a circle with Albums open, send 3 photos (one HEIC, one with GPS) and one video.
   - The pending list shows all 4, with a poster for the video.
   - The stored JPEG has no GPS (`exiftool` on the file downloaded through the proxy), and `taken_at` is set.
   - The video plays through the proxy.
2. **Duplicates.** Re-send one photo and the video: both are reported as duplicates, and no new row or object remains.
3. **Admin push.** Every admin gets exactly one push and one inbox entry for the batch, and it opens `/admin/photos`. A second batch within 10 minutes sends no push.
4. **User without access.**
   - As another viewer of the same baby, the items do not appear in All photos, albums, On this day or recaps.
   - `GET /api/storage/<babyId>/submissions/<senderId>/...` is refused.
   - As a member of another baby, `/admin/photos` redirects and `getPendingSubmissions` fails with `unauthorized`.
5. **Upload rules.**
   - A viewer uploading to `submissions/<otherUserId>/...` gets 403.
   - A video over 500 MB gets 413.
   - The 11th pending video and the 201st pending item get 429.
   - A video under `thumbnails/` gets 415.
6. **Sender deletes.** As the sender, delete one pending item: the row and both objects are gone.
7. **Admin approves and rejects.**
   - Approve a photo and the video into an album that viewer B's circle can see. B sees both, the info dialog shows "Photo by <sender>", and the video plays.
   - Approve another item into Unsorted: only admins and the sender see it.
   - Reject one: the row and its objects are gone, and the hub count drops.
8. **Export.** An admin export includes `photo_submissions` and its files. A viewer's export (the sender's) has no `photo_submissions` and still contains their other data.
9. **No regressions.** A contributor's post, story and anecdote uploads still work, and a viewer still can't upload to `posts/`.
10. **Checks.** `pnpm typecheck` and `pnpm lint` pass.
