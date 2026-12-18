---
tags: [lepetitmonde/feature]
---

# Albums

Up: [[Le petit monde]] · Route: `/baby/[babyId]/albums` · Code: `albums/`, `actions/albums.ts`, `albums-internal.ts`

The baby's photo library.

- Two tabs: **All photos** (every photo, including those not in an album) and **Albums**.
- Photos posted in the [[Feed]] or in [[Stories]] are mirrored into the library automatically (`source_post_id`, `source_story_id`).
- **Who sees what in All photos**: a photo in an album follows the album's circles. A photo not in an album follows the circles of the post or story it came from (`album_photos_circles`, kept in sync by DB triggers on `posts_circles` and `stories_circles`). That snapshot outlives an expired story, so its copy stays visible to the same circles. Deleting a story on purpose clears it first (`forget_story_photo_circles` in `deleteStory`), so the copy goes back to admin-only. Story copies whose story was already pruned before 2026-12-10 got their circles back from a one-off backfill (`20261211120000_backfill_expired_story_photo_circles.sql`), inferred from who received the story's `new_story` notification; a second one (`20261211130000_backfill_remaining_story_photo_circles.sql`) matched copies from before notifications carried a `storyId` by time, and used the first notification batch of stories edited after posting, except two posted admin-only then widened, which use their later audience (`20261211140000_backfill_widened_story_photo_circles.sql`). The rest (stories shared with nobody, the 2026-09-18 bulk copy) stay admin-only. Such a copy has no `source_story_id` (SET NULL) but counts as a story photo because it has circles and no `source_post_id`. Other unsorted photos (direct uploads, approved submissions) stay admin-only. The media proxy applies the same rule (`canSeeAlbumPhotoPath`).
- Non-admin members can **send photos and videos** for review: a "Send photos" button opens a dialog, and their pending items show in a "Waiting for review" card until an admin approves or rejects them ([[Photo submissions]]).
- Approved items show "Photo by {name}" to everyone who can see them (lightbox caption and photo info dialog). Videos from submissions keep their location metadata ([[Photo submissions]]).
- Admins create albums, add or remove photos, assign circles (no circle = admin-only) and share them ([[Share links]]).
- Admins can upload **photos and videos** directly ("Add photos" button and the create-album form). Image thumbnails are generated server-side; a video's poster is captured in the browser and uploaded under `thumbnails/` (`album_media.ts`). When no poster can be captured (e.g. HEVC `.mov` outside Safari), grid tiles, album covers and share pages show a Film placeholder instead of a broken image; every video tile has a Play badge (`album_tile_media.tsx`).
- A photo info dialog shows details (date, metadata) and lets admins move a photo between albums. Its "Visible to" section lists the circles that can see the photo and why (same as the album, inherited from the post or story, or admins only). Picking another album in "Move" previews the result ("After moving"); moving back to Unsorted falls back to the photo's own post/story circles, since `album_photos_circles` rows are kept while it sits in an album.
- In select mode on All photos, admins see a chip on each tile (circle name, "N circles", or a lock for admin-only), and the selection bar counts the admin-only photos selected. The chip is not shown outside select mode or in the lightbox. This data (`circleIds`, `circleSource`, `sourceCircleIds` from `getAllAlbumPhotos`) is empty for non-admins.
- The [[Admin console]] has an "Access by group" card listing which albums each circle can see.
- Server-generated thumbnails keep the grid light ([[Storage and media]]).
- The Albums grid loads each cover and photo count in the album-list query itself (aliased embeds), not one query per album.

Tables: `albums`, `albums_circles`, `album_photos` (`submitted_by`, `content_hash` for approved submissions), `album_photos_circles` (circles of unsorted post/story photos, written only by triggers and `forget_story_photo_circles`), `photo_submissions` (pending items). Limits: `album-limits.ts` (name 100 chars, 30 files per upload).
