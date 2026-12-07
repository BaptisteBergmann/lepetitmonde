# S3-compatible storage backend

Status: draft
Approved by:

## Decisions (2026-12-07, answers from Baptiste)

- The current family's data stays on the self-hosted instance (Supabase Storage). The SaaS starts
  empty, so there is no production migration. The migration script (step 5) is still used for the
  dev stack cutover (step 6).
- Alerts from this work go to email plus Better Stack/Sentry app push (`monitoring.md`).

Supersedes `saas-pre-launch.md` P2 #10 (decided 2026-12-06: OVH Object Storage BHS on the SaaS,
Supabase Storage stays the default for self-hosted). The cost and residency reasoning stays in
`saas-pre-launch.md` #10 and `saas-roadmap.md` → Data residency, and is not repeated here.

## Goal
Pick the media storage backend at runtime with one env var. The SaaS stack stores photos,
videos, thumbnails and bug report screenshots in an S3-compatible bucket (OVH Object Storage,
Beauharnois). Self-hosted installs keep Supabase Storage with no config change. Families and
viewers see no difference: same URLs, same access checks, same streaming and Range behaviour.

## Out of scope
- Storage usage metering per owner (bytes per baby, `get_owner_storage_bytes`). It stays in
  `saas-polish.md` → Data model. This plan only makes `put()` return the stored size, so metering
  can hook in later.
- Backup bucket, delete propagation to it, and purging a whole baby on account deletion. These are
  in `backups.md`. This plan adds the `removePrefix()` primitive they use.
- Serving media straight from the bucket (presigned URLs, CDN). Every read keeps going through the
  app proxy, so each view re-runs the visibility check (`Storage and media.md` explains why).
- An EU stack (R2 EU or OVH France). The same code works there; only env values change.
- Changing the per-baby bucket model on self-hosted Supabase.

## Current state
- **Buckets**: one Supabase Storage bucket per baby, named after the baby's UUID, created lazily
  by `ensureBabyBucket`. There is also one `bug-reports` bucket. Storage has no RLS policies. Every
  call uses the service role (`src/utils/supabase/admin.ts`).
- **Helpers** (`src/utils/actions/storage.ts`, `server-only`, deliberately not `'use server'`):
  `ensureBabyBucket`, `ensureBugReportsBucket`, `removeStorageObjects`, `copyStorageObject`.
  - `copyStorageObject` treats a 409 as success.
  - Callers: `posts.ts`, `stories.ts` (including the lazy `pruneExpiredStories`), `albums.ts`,
    `anecdotes.ts`, `anecdotes-core.ts`, `albums-internal.ts` (story → Photos copy) and
    `bug_reports.ts`.
- **Reads**: `fetchStorageObject` (`src/utils/storage-read.ts`) calls the Storage REST API with a
  raw `fetch`, so it can stream and forward `Range`, `If-None-Match` and `If-Modified-Since`.
  - Used by `/api/storage/[babyId]/[...path]` and by the export zip (`src/utils/export/zip.ts`).
- **Direct calls that bypass the helpers** (these must move behind the abstraction):
  - `src/app/api/upload/route.ts`: `supabaseAdmin.storage.from(bucket).upload(...)` for the
    original and for the thumbnail. Uses `upsert: false` (never overwrite). The body is a stream
    for videos and a Buffer for images.
  - `src/app/api/share/[token]/[photoId]/route.ts`: its own `fetchUpstream`, a copy of
    `fetchStorageObject`.
  - `src/app/api/bug-reports/[...path]/route.ts`: `.download()`.
  - `src/utils/actions/bug_reports.ts`: `.upload()` of the screenshot.
- **Unaffected**: `on_this_day.ts`, `recaps-content.ts` and `story_highlights.ts` only build
  `/api/storage/...` URLs.
- **DB**: object paths are stored relative to the bucket: `album_photos.storage_path/thumbnail_path`,
  `post_photos.*`, `stories.media_path/thumbnail_path`, `anecdotes.photo_path/photo_thumbnail_path`
  and `bug_reports.screenshot_path`. The bucket is always the `baby_id`, or `bug-reports`. No DB
  rewrite is needed if the S3 key is `<bucket>/<path>`.
- **No dependency** for S3 today. Sentry, PostHog and the AWS SDK are all absent from
  `package.json`.

Drift to note: `docs/architecture/Storage and media.md` says paths are checked by `storage-path.ts`.
That file only checks for unsafe segments. The allowed layouts are in `upload/route.ts`
(`isAllowedUploadPath`).

## Approach
Add a small backend module, `src/utils/storage/`, with one interface and two implementations:
`supabase` (today's code, moved) and `s3`.
- `getStorage()` reads `STORAGE_BACKEND` at call time (never at module load). The image is built
  once for every stack, the same rule as `features.ts`.
- The existing exports (`ensureBabyBucket`, `removeStorageObjects`, `copyStorageObject`,
  `fetchStorageObject`) stay as thin wrappers, so most callers don't change. The four direct call
  sites above move to the wrappers.
- On S3, the logical bucket (`babyId` or `bug-reports`) becomes a key prefix inside one physical
  bucket per stack: `S3_BUCKET/<babyId>/<path>`. OVH caps buckets per project, and S3 bucket names
  are a shared namespace, so one bucket per baby doesn't scale.
- Reads use `GetObject` and are adapted into a standard `Response`. The proxy, share route and
  export keep their current streaming, Range, ETag and 304 logic unchanged.
- Uses `@aws-sdk/client-s3` plus `@aws-sdk/lib-storage`. The `Upload` helper does multipart for
  streams of unknown length, which we need because video bodies are streamed and the client's
  Content-Length is not trusted.
  - Rejected: `aws4fetch` (tiny SigV4 signer). We would have to hand-roll multipart upload and the
    DeleteObjects XML.
  - Rejected: presigned GET URLs plus `fetch`. That needs a third package for no gain over the
    adapter.

### Backend interface (`src/utils/storage/types.ts`)
```ts
type PutResult = { ok: true; size: number } | { ok: false; reason: 'exists' | 'failed' }
interface StorageBackend {
  ensureBucket(bucket: string): Promise<void>            // s3: no-op (bucket is provisioned by ops)
  put(bucket: string, path: string, body: Buffer | ReadableStream<Uint8Array>,
      opts: { contentType: string; cacheControl: string }): Promise<PutResult> // never overwrites
  get(bucket: string, path: string, forwardHeaders?: Record<string, string>,
      signal?: AbortSignal): Promise<Response>          // same contract as fetchStorageObject today
  remove(bucket: string, paths: string[]): Promise<void>
  copy(bucket: string, fromPath: string, toPath: string): Promise<void> // idempotent
  removePrefix(bucket: string): Promise<void>          // whole baby; used by backups.md / account deletion
}
```

### S3 implementation details the builder must get right
- **Client**: create it once, lazily. Config from env:
  - `forcePathStyle` from `S3_FORCE_PATH_STYLE`.
  - `requestChecksumCalculation: 'WHEN_REQUIRED'` and `responseChecksumValidation: 'WHEN_REQUIRED'`.
    Recent SDK v3 versions send CRC32 checksums by default, and several S3-compatible providers
    reject them.
- **Never overwrite**:
  - Send `IfNoneMatch: '*'` on `PutObject`. A 412 maps to `exists`.
  - If the step-1 spike shows OVH ignores it (or `lib-storage` drops it on multipart completion),
    do a `HeadObject` pre-check instead.
  - Accepting that race is fine: only editors of that baby can write, and paths include the
    post/story/album UUID.
- **Upload**:
  - `Upload` with `partSize` 8 MiB and `queueSize` 2, which bounds memory to about 16 MiB per
    concurrent video. Set `leavePartsOnError: false`.
  - `PayloadTooLargeError` thrown by `limitStream` must still surface to the route as it does
    today, so the 413 handling keeps working. Abort the upload and rethrow.
- **get()**:
  - 200/206: stream `Body.transformToWebStream()`. Copy `content-type`, `content-length`,
    `content-range`, `etag`, `last-modified` and `accept-ranges`.
  - Conditional 304: the SDK throws with `$metadata.httpStatusCode === 304`. Return
    `new Response(null, { status: 304, headers: { etag } })`.
  - `NoSuchKey`/404 becomes 404. 412 and 416 pass through. Anything else becomes 502 (log the cause).
  - Pass `signal` as `abortSignal` (the export cancels reads).
- **remove()**:
  - `DeleteObjects` in batches of up to 1000 keys.
  - **Check the per-key `Errors` array.** S3 answers 200 even when individual deletes fail. Throw
    if it is non-empty.
  - Deleting a missing key counts as success, the same as Supabase.
- **copy()**: `CopyObject` with `CopySource` set to `S3_BUCKET/<bucket>/<from>`, each segment
  URL-encoded. An existing destination is overwritten with the same bytes, which keeps the
  "resume is idempotent" behaviour of today's 409 handling.
- **removePrefix()**: `ListObjectsV2` on `<bucket>/` (the trailing slash matters: it stops one
  UUID from matching another that shares its prefix), then `DeleteObjects` page by page.
- **Path safety**: keys are built only from segments that already passed `hasUnsafePathSegment`.
  The `s3` backend also asserts `bucket` matches the UUID regex or equals `bug-reports` before
  building a key. This is defense in depth, so a bad caller can't address another prefix.
- **Fail closed**:
  - `STORAGE_BACKEND=s3` with any `S3_*` var missing throws on first use and logs which var name
    is missing (never its value).
  - An unknown `STORAGE_BACKEND` value throws. It must not silently fall back to Supabase.

### Env vars (runtime, on the container)
| Var | Notes |
|---|---|
| `STORAGE_BACKEND` | `supabase` (default when unset) or `s3` |
| `S3_ENDPOINT` | e.g. `https://s3.bhs.io.cloud.ovh.net` |
| `S3_REGION` | e.g. `bhs` |
| `S3_BUCKET` | one per stack, e.g. `lpm-media-prod`, `lpm-media-dev` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | dedicated OVH S3 user, scoped to that bucket |
| `S3_FORCE_PATH_STYLE` | `true`/`false`, default `false` |

## Data and migrations
- No DB migration. Stored paths stay relative, and the S3 key is `<bucket>/<path>`.
- `database.types.ts` does not need regenerating.
- **Bucket provisioning (ops, once per stack, OVH control panel or `aws s3api`)**:
  - Private: no public ACL or bucket policy.
  - Default server-side encryption on (OVH SSE-OMK).
  - Versioning **off** on the primary. Erasure stays a real delete, and point-in-time copies are
    `backups.md`'s job.
  - Lifecycle rule to abort incomplete multipart uploads after 1 day, if OVH supports it (step 1).
- **OVH S3 user for the app**: policy limited to that bucket, with `GetObject`, `PutObject`,
  `DeleteObject`, `ListBucket` and the multipart actions. No `CreateBucket` or `DeleteBucket`, no
  policy or ACL changes, no other buckets.

## Access and security
- **No new route, action or public endpoint.** Every access check stays where it is today:
  - Upload: `getAuthUser` + `assertCanEditForUser` + the contributor path rules in `/api/upload`.
  - Read: `getFeedViewer` + `canViewStorageObject` in `/api/storage`.
  - Share links: share-token resolution in `album-share.ts`.
  - Export: `data-export.md` rules.
  - Bug reports: the existing admin gate in the bug-reports route.
- **The S3 credentials are the new service-role equivalent.** They are server-only env vars,
  never `NEXT_PUBLIC_*`, and never logged. `src/utils/storage/*` files import `'server-only'`, and
  none of them is a `'use server'` module (same reason as `actions/storage.ts` today).
- **The browser never talks to the bucket.** That means no CSP change, and the bucket host and
  keys are never exposed.
- **The migration script uses the Supabase service role and the S3 key.** It runs from the
  operator's machine under `mise exec`, never in the container.

## Steps
1. **Spike against a dev bucket (no app change)**:
   - Create `lpm-media-dev` on OVH BHS plus a scoped user.
   - With a throwaway local script in the scratchpad (not committed), confirm:
     - `PutObject` with `IfNoneMatch: '*'` returns 412 on an existing key.
     - Multipart via `lib-storage` completes and also honours it (or doesn't).
     - `GetObject` honours `Range`, `If-None-Match` and `If-Modified-Since`.
     - `DeleteObjects` returns per-key errors.
     - Whether lifecycle "abort incomplete multipart" and default SSE are available.
   - Write the findings into this plan under "Risks" before step 3. — files: this plan only
2. **Introduce the abstraction with the Supabase backend only (no behaviour change)**:
   - Move today's logic into `src/utils/storage/supabase.ts` behind `StorageBackend`, add
     `index.ts` with `getStorage()`, and turn `actions/storage.ts` and `storage-read.ts` into
     wrappers.
   - Switch the direct call sites to the wrappers: upload route (original + thumbnail), share
     route (delete `fetchUpstream`), bug-reports route and `bug_reports.ts`.
   - `removePrefix` for Supabase = empty the bucket, then delete it.
   - `pnpm typecheck && pnpm lint`. Smoke test upload, view, video seek, share link, export and
     story → Photos copy on dev.
   - Files: `src/utils/storage/{types,index,supabase}.ts`, `src/utils/actions/storage.ts`,
     `src/utils/storage-read.ts`, `src/app/api/upload/route.ts`,
     `src/app/api/share/[token]/[photoId]/route.ts`, `src/app/api/bug-reports/[...path]/route.ts`,
     `src/utils/actions/bug_reports.ts`
3. **Add the S3 backend**:
   - Run `pnpm add @aws-sdk/client-s3 @aws-sdk/lib-storage`.
   - Implement `s3.ts` per "S3 implementation details", plus env validation in `index.ts`.
   - `STORAGE_BACKEND` stays unset everywhere, so nothing changes yet.
   - Files: `package.json`, `pnpm-lock.yaml`, `src/utils/storage/{s3,index}.ts`
4. **Config plumbing and docs**:
   - Add the `S3_*` and `STORAGE_BACKEND` vars, empty by default, to
     `docker-compose.portainer.yml`, `docker-compose.yml`, `docker-compose.full.yml` and
     `mise.toml.example`.
   - Document them in `docs/architecture/Build and deploy.md` and `docs/guides/Local development.md`.
   - Rewrite `docs/architecture/Storage and media.md` "Buckets" for both backends, and fix the
     `storage-path.ts` drift.
   - Files: compose files, `mise.toml.example`, the three docs
5. **Migration script**: `scripts/migrate-storage-to-s3.mjs` (Node, uses `@supabase/supabase-js`
   and the AWS SDK already in deps).
   - Lists every Supabase bucket, or one with `--bucket <id>`, and walks objects recursively with
     the Storage API's `list()`. Folders come back with `id: null`.
   - For each object: `HeadObject` on `<bucket>/<path>`. If it exists with the same size, skip it.
     Otherwise stream the download into `Upload`, using the stored `contentType`.
   - Runs 4 objects at a time. `--dry-run` prints counts and bytes only.
   - `--reverse` copies S3 → Supabase (the rollback path, same code).
   - **Verify pass** (`--verify`):
     - Per bucket, object count and total bytes must match on both sides.
     - Every non-null path column listed in "Current state", read with the service role, must
       exist in S3 (`HeadObject`).
     - Prints mismatches and exits non-zero if there are any.
   - Logs counts and paths only, never object contents or user data.
   - Run with `mise exec -- node scripts/migrate-storage-to-s3.mjs`.
   - Files: `scripts/migrate-storage-to-s3.mjs`, `docs/guides/Deploying.md` (cutover runbook below)
6. **Dev stack cutover** (needs user go-ahead: it changes where dev media lives):
   1. Run the script against dev (bulk).
   2. Stop the dev app container.
   3. Run the script again for the delta, then `--verify`.
   4. Set `STORAGE_BACKEND=s3` and the `S3_*` vars for `lpm-media-dev` on the dev Portainer stack.
   5. `mise run portainer_redeploy`.
   6. Run "How to verify".
   7. Leave the Supabase buckets untouched for 30 days as the rollback copy.
7. **SaaS stack**:
   - New stack: create `lpm-media-prod` and set the env from day one. The SaaS starts empty, so
     there is no migration (decision 2026-12-07).
8. **Cleanup (later, separate, irreversible, ask first)**:
   - After 30 days without rollback, delete the old Supabase Storage buckets on the dev stack. The
     self-hosted home instance is not migrated and keeps its buckets.
   - Then move this plan to `done/` with `## Status: implemented`.

## Translations
- None. Upload errors keep the existing `uploadApi.*` keys.

## Design
No UI change.

## Risks and open questions
- **Irreversible / risky**:
  - Step 6 moves live family media. It is safe only because the Supabase copy is kept for 30 days
    and the script verifies against the DB paths.
  - Step 8 deletion is the irreversible step, and it is separate.
- **OVH S3 compatibility is unverified**: conditional writes on multipart, the checksum headers,
  lifecycle on incomplete uploads. Step 1 exists for that. Fallbacks are described above.
- **SDK weight**: `@aws-sdk/client-s3` is large but server-only and tree-shaken. Check that the
  image size grows by less than about 10 MB. If it is worse, `serverExternalPackages` keeps it out
  of the bundle.
- **Supabase Storage auto-detected content types vs S3**: S3 stores whatever `ContentType` we send.
  The upload route already sends a validated type, so nothing should regress. Check `.mov` and
  `.webm` playback on iOS Safari in verify.
- ~~Open question (1)~~: resolved 2026-12-07. The family instance stays self-hosted, and the
  SaaS starts empty.

## How to verify
On the dev stack after step 6 (and again on SaaS):
- Upload a JPEG, a HEIC (expect JPEG + thumbnail), a 200 MB video and a video thumbnail. All of
  them must show up in `lpm-media-dev` under `<babyId>/...`.
- A 600 MB video gets a 413, and no leftover multipart upload is listed.
- Re-uploading the same path (replay the request with curl and the session cookie) returns the
  existing "upload failed" error, and the object is unchanged.
- Feed grid uses thumbnails. Opening a photo returns 200 and then 304 on reload (ETag passes
  through). Video seeking on iOS Safari works (206).
- Share link: the public page loads, full-size images come back EXIF-stripped, and a revoked link
  returns 404.
- Story posted, then "save to Photos" (copy): both objects exist. Deleting the story removes its
  objects. Deleting a post, an album photo or an anecdote with a photo removes their objects.
- Data export zip contains the original media. Bug report with screenshot: the admin can view it.
- **User without access**:
  - A signed-in member of another baby requesting `/api/storage/<thisBabyId>/posts/...` gets 403.
  - A viewer outside the post's circle gets 404.
  - `/api/upload?bucket=<otherBabyId>` gets 403.
  - The bucket URL opened directly in a browser gets AccessDenied.
- Unset `STORAGE_BACKEND` on a local install: everything still works against Supabase Storage.
- Set `STORAGE_BACKEND=s3` with `S3_BUCKET` missing: uploads fail with a logged config error, and
  nothing is written to Supabase.
