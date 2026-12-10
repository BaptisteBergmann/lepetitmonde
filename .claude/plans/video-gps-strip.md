# Strip GPS and location metadata from uploaded videos

Status: draft
Approved by:

## Decisions (2026-12-07)
- Stripping approach: pure-JS in-place neuter (open question 1). No ffmpeg; the ffmpeg variant is not used.
- WebM: passed through unchanged (open question 2).
- Existing videos with a GPS telemetry track: the backfill reports them and leaves them untouched (open question 3).

## Goal
Videos are stored byte-for-byte, so the location an iPhone or Android camera writes into the container
reaches anyone who gets the file: members through `/api/storage`, outsiders through share links (`/api/share`)
and anyone holding a ZIP export. Images are already cleaned on upload. This plan does the same for videos and
cleans the videos already stored.

## Out of scope
- Transcoding, resizing or re-encoding video streams. The audio and video bytes stay identical.
- WebM. Browser `MediaRecorder` output has no standard location tag; WebM is passed through as today (see open questions).
- Capture timestamps (`mvhd`/`tkhd`/`mdhd` creation times) and camera model. Only location-bearing and free-form
  metadata boxes are removed. Videos have no `takenAt` today anyway.
- Images. The Step 3b image EXIF backfill from `.claude/plans/done/security-hardening.md` is a separate, still-pending
  decision. It is not bundled here, but it uses the same script pattern.
- Client-side thumbnails. Posters are canvas captures (`src/utils/video-thumbnail.ts`) uploaded through the image path,
  so sharp already strips them.

## Current state
- **How images are stripped.** `src/utils/image-metadata.ts` provides `stripImageMetadata`, which re-encodes with sharp:
  `rotate()` bakes in the orientation, `keepIccProfile()`, and EXIF/XMP/IPTC are dropped. The upload route calls it
  (`src/app/api/upload/route.ts`) on the buffered image, including HEIC after `heic-convert`, under a process-wide
  semaphore (`acquireStripSlot`). It fails closed: an image that can't be decoded returns 415.
  `/api/share/[token]/[photoId]` also strips on the fly as an interim backstop for originals uploaded before that change
  (`TODO(security-hardening Step 3b)`). Thumbnails come from sharp and have no metadata.
- **How videos flow today** (`src/app/api/upload/route.ts`):
  - Allowed types are `video/mp4`, `video/quicktime` and `video/webm` (`src/utils/upload-content-types.ts`), up to 500 MB.
  - The body is wrapped in `limitStream` and `peekStream` (12 bytes for `hasVideoSignature`), then streamed straight into
    `supabaseAdmin.storage.upload` with no buffering. Nothing removes metadata.
- `security-hardening.md` listed "Stripping GPS from videos (needs ffmpeg)" as out of scope. `security-findings.md` M6
  is only "partially fixed".
- Where the location lives in practice:
  - iPhone `.MOV`/`.mp4`: `moov/meta` (`keys` + `ilst`, key `com.apple.quicktime.location.ISO6709`).
  - Android and older iOS: `moov/udta/©xyz`.
  - Samsung: also `udta` items and trailing top-level boxes after `moov`.
  - Adobe/XMP: `uuid` boxes, top level or under `moov`/`trak`.
  - Action cams and drones (GoPro `gpmd`, DJI `djmd`/`dbgi`, `camm`): per-frame GPS samples in a separate
    metadata track whose bytes sit inside `mdat`.
- Readers of stored videos: `/api/storage` (members), `/api/share` (streams videos untouched), and the ZIP export
  (`src/utils/export/zip.ts` via `fetchStorageObject`). Once the stored object is clean, all three are clean, and none of
  them need to change.
- Docker: `node:24-alpine`, digest-pinned, multi-arch (amd64 and arm64 built natively in CI). The runtime has no ffmpeg.
- No test framework in `package.json`, so verification is manual.

## Approach
Recommended: **pure-JS, in-place "neuter" of ISO-BMFF (MP4/MOV) metadata boxes, as a streaming transform.** It sits in the
existing video pipeline: `limitStream -> peekStream -> stripVideoMetadata -> storage.upload`.

How it works:
- **Top-level boxes.** Parse 8-byte box headers, plus 64-bit `largesize` and `size == 0` (box runs to end of file).
  - `ftyp`, `mdat`, `free`, `skip` and `wide` stream through unchanged, so `mdat` is never buffered.
  - `moov` is buffered on its own. It is small (a few MB for a 500 MB clip); cap it at 64 MB and reject above that.
  - Any other top-level box (`udta`, `meta`, `uuid`, Samsung trailers, `pnot`...) is **neutered**.
- **Neutering.** The 4-byte type is overwritten with `free` and the payload is zero-filled. Sizes do not change.
  Because sizes stay the same, every chunk offset (`stco`/`co64`) stays valid, nothing needs rewriting, and the output
  is the same length as the input. Renaming without zeroing would leave the coordinates in the file, so the zeroing matters.
- **Inside the buffered `moov`.** Neuter `udta`, `meta` and `uuid` that are direct children of `moov` and of each `trak`.
- **Metadata tracks.** For each `trak`, read `mdia/hdlr` and the first `stsd` sample entry format.
  - If the sample entry is a known GPS telemetry format (`gpmd`, `camm`, `djmd`, `dbgi`, `rtmd`), **reject the upload**
    (415, new message `videoLocationTrack`). Its samples are in `mdat`, possibly already streamed, so they can't be zeroed
    reliably. Failing the stream aborts the Storage upload, so nothing is stored. This is fail-closed, like images.
  - Apple `mebx` tracks (orientation, live-photo info) are kept, unless a `keyd` key name in their sample entry contains
    `location`. In that case, reject in the same way.
- Every read is bounds-checked, because the parser reads untrusted bytes (same discipline as `readExifDate`). A structural
  error (truncated box, size overflow, `moov` too big) rejects the upload with `unsupportedType`. It does not store the
  original.
- WebM (`video/webm`) passes through unchanged.
- The module is pure, with no `server-only` and no path aliases, so the backfill script can import it with Node 24's
  built-in type stripping.

Why not ffmpeg (`ffmpeg -i in -map 0:v -map 0:a? -map_metadata -1 -map_chapters -1 -c copy -movflags +faststart out`)?
It is more robust for exotic containers, drops data tracks completely, and `+faststart` would improve streaming. But it
costs more:
- **Image size:** `apk add ffmpeg` on Alpine pulls the full codec library set, on the order of +80-120 MB per arch,
  in both the amd64 and arm64 images that CI builds and Portainer pulls.
- **Temp disk:** MOV files from iPhones often have `moov` after `mdat`, so ffmpeg can't read them from a pipe. Each upload
  must be spooled to disk, then the output written to disk again (up to 2 x 500 MB per upload), with cleanup and a
  concurrency cap.
- **Moving parts:** a subprocess on every video upload, plus timeouts.
- **Exposure:** a large C demuxer is exposed to untrusted input.

The neuter approach keeps today's streaming and memory model, adds no dependency and works the same on arm64. Its residual
gap, telemetry tracks, is handled by rejecting the upload. If you prefer ffmpeg, Steps 2 and 4 change to the ffmpeg variant
described in open question 1. The rest of the plan stays.

## Data and migrations
- No schema change. No `database.types.ts` regeneration.
- **Existing objects are rewritten in place** by a one-off backfill (Step 4). It is irreversible, so back up the
  storage volume first.
  - The output is the same size and the audio/video bytes are identical; only metadata boxes are zeroed. The risk is
    lower than with the image backfill, which re-encodes lossily.
  - ETags change, so browsers revalidate once and re-download.

## Access and security
- `/api/upload`: no change to auth, path allowlist, role or page checks. The new transform runs after them and before
  Storage. A new 415 reason (`videoLocationTrack`) only tells the uploader something about their own file.
- The parser handles untrusted bytes in the app process:
  - Memory is bounded by the 64 MB `moov` cap and the existing 500 MB stream cap.
  - Nothing is buffered except `moov`.
  - Logs carry counts and box types only, never metadata contents or coordinates.
- **Backfill script** (`scripts/strip-video-metadata-backfill.ts`):
  - Uses `SERVICE_ROLE_KEY` and `SUPABASE_URL` from the user's `mise` env, the same pattern as the planned image backfill
    (security-hardening Step 3b).
  - It needs the service role to list and overwrite objects in every baby bucket, because Storage has no policies.
  - It is run by hand with `mise exec -- node ...` and is never deployed. `scripts/` is outside `src/`, and the Dockerfile
    only copies the standalone output.
  - Dry run by default.
- No change to `/api/storage`, `/api/share` or the export. They serve whatever is stored.

## Steps
1. **feat(media): add ISO-BMFF metadata stripper.** File: new `src/utils/video-metadata.ts` (pure, no `server-only`).
   - Export `createVideoMetadataStripper(): { stream: TransformStream<Uint8Array, Uint8Array>; result: Promise<{ changed: boolean; neutered: string[] }> }`
     and an error class `VideoLocationTrackError`, plus `VideoStructureError` for malformed input.
   - Behavior as in the Approach. Keep box-type sets as named constants with a comment on where each comes from
     (iPhone, Android, Samsung, XMP, telemetry).
   - Verify it by hand on sample files (see How to verify) before wiring it in.
2. **fix(upload): strip location metadata from MP4/MOV uploads.** Files: `src/app/api/upload/route.ts`, `messages/en.json`,
   `messages/fr.json`.
   - For `video/mp4` and `video/quicktime`, after `hasVideoSignature`, set
     `uploadBody = body.pipeThrough(stripper.stream)`.
   - In the existing upload `try/catch`:
     - `VideoLocationTrackError` returns 415 `t('videoLocationTrack')`.
     - `VideoStructureError` returns 415 `t('unsupportedType')`.
     - `PayloadTooLargeError` is handled as today.
   - Log `info` with `{ neutered }` box types.
   - WebM unchanged. Make sure an error thrown inside the transform aborts the Storage upload. Confirm that no partial object
     is left; if one is, remove it with `supabaseAdmin.storage.remove`.
3. **docs: video metadata stripping.** Files:
   - `docs/architecture/Storage and media.md`: upload section, what is removed and why, and the rejection case.
   - `docs/architecture/Security model.md`: one line.
   - `.claude/plans/security-findings.md`: note under M6 that videos are now covered, with commit hashes.
4. **chore(scripts): one-off video metadata backfill.** File: new `scripts/strip-video-metadata-backfill.ts`.
   - Run with `mise exec -- node scripts/strip-video-metadata-backfill.ts [--apply] [--baby <id>]`. Dry run by default.
   - For each baby (the `babies` table on the service role), recursively list bucket `<babyId>` under `posts/`, `stories/`,
     `albums/`, `photos/` and `anecdotes/`. Keep objects whose `metadata.mimetype` is `video/mp4` or `video/quicktime`, and
     skip `thumbnails/`.
   - For each object:
     - Download it as a stream through the same stripper, writing to a temp file under `os.tmpdir()`.
     - If `changed` is false, skip it (idempotent).
     - With `--apply`, upload the temp file back to the same path with `upsert: true`, the same `contentType` and the
       existing `cacheControl`.
     - Delete the temp file.
   - Process one object at a time. Print only counts (scanned, clean, stripped, location-track, failed) and the paths of
     location-track and failed files. Never print metadata.
   - Location-track files are **not** modified. They are listed for the user to decide (see open question 3).
5. **User runs the backfill** after backing up the Supabase storage volume:
   1. Dry run.
   2. `--apply`.
   3. Dry run again, which must report 0 to strip.
   Record the result in `security-findings.md` (M6).
6. After verification: add `## Status: implemented` and move this plan to `.claude/plans/done/`.

## Translations
- `uploadApi.videoLocationTrack`:
  - en: "This video contains a GPS track and can't be uploaded. Export it without location from your camera app and try again."
  - fr: "Cette vidéo contient une piste GPS et ne peut pas être envoyée. Exportez-la sans localisation depuis l'application de la caméra puis réessayez."
- Check that the upload modals (`create_post_modal`, `create_story_modal`, `add_photos_modal`, `create_album_modal`,
  `create_anecdote_modal`) already show the API's `error` string for a 415. If one shows a generic message instead, flag it
  to the designer. Do not add UI in this plan.

## Design
No new UI. Only an error string in the existing upload error display.

## Risks and open questions
1. **Neuter vs ffmpeg.** The plan recommends the pure-JS neuter: no image growth, streaming kept, arm64-neutral. It rejects
   GoPro/drone-style GPS tracks instead of removing them. If you would rather accept about 100 MB more per image, temp-disk
   spooling and a subprocess in exchange for "any container, data tracks dropped, plus faststart":
   - add `RUN apk add --no-cache ffmpeg` to the runner stage;
   - Step 1 becomes a spool-to-`/tmp` + `ffmpeg -map 0:v -map 0:a? -map_metadata -1 -map_chapters -1 -c copy -movflags +faststart`
     helper with a 1-slot semaphore and a timeout;
   - the backfill runs ffmpeg locally.
   Which do you want?
2. **WebM.** Passed through unchanged. Is that acceptable, or should WebM uploads also go through a check (Matroska `Tags`)?
3. **Existing videos with a GPS telemetry track** (the backfill reports them). Options: leave them, delete them, or re-export
   and re-upload them by hand. The backfill never changes them.
- Risk: an unusual MOV layout that the parser rejects as malformed (`VideoStructureError`) blocks an upload that works today.
  Mitigation: test on real iPhone (HEVC and H.264, with and without HDR), Android (Pixel, Samsung) and a desktop-exported MP4
  before shipping. Log the box path on rejection so failures can be fixed.
- Risk: the backfill overwrites originals in place. Back up the storage volume first. The transform keeps the size the same
  and the media bytes identical, and the dry run shows exactly what will change.
- Note: `+faststart` (moving `moov` before `mdat`) is not done by the neuter approach. Streaming behavior stays exactly as today.

## How to verify
1. `pnpm typecheck` and `pnpm lint` pass.
2. Prepare sample files:
   - an iPhone `.MOV` with Location on;
   - an Android `.mp4` with location;
   - a Samsung `.mp4`;
   - a clean screen recording;
   - if available, a GoPro clip.
   On each, `exiftool -a -G1 -gps:all -location:all -xmp:all file` (or `ffprobe -show_format -show_streams`) shows the
   location before upload.
3. Upload each as a post video and as an album video. Download the stored file through `/api/storage/...` and through a share
   link, then run the same command:
   - no GPS, ISO6709 or `©xyz` remains;
   - `strings file | grep -E '[+-][0-9]{2}\.[0-9]+[+-][0-9]{3}\.'` finds nothing;
   - the file size equals the original;
   - it plays in Safari iOS (Range), Chrome and Firefox, with correct rotation;
   - the poster thumbnail still shows.
4. The GoPro clip is rejected with the translated `videoLocationTrack` message. No object is left in the bucket.
5. A `.txt` renamed to `.mp4` still returns 415. A truncated MP4 returns 415, not 500.
6. A 400 MB upload still streams: container memory stays flat, with no spike to the file size.
7. Backfill: dry run on one baby (`--baby`) lists the expected counts, `--apply` rewrites them, and a second dry run reports 0
   to strip. Older videos in the feed, albums, a share link and a ZIP export no longer contain location.
8. A user without access: upload as a non-member still returns 403 before any parsing. Fetching a video as a non-member through
   `/api/storage` still returns 403.

## Note from photo-submissions.md (2026-12-09)
Members can send videos for review (`submissions/<userId>/<batchId>/...`), and those are stored as recorded, location metadata included. This plan must also cover `submissions/` uploads, and its backfill must include the videos sent before it ships, both the pending ones (`photo_submissions`) and the approved ones (`album_photos` with `submitted_by` set).
