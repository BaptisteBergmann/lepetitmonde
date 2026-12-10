---
tags: [lepetitmonde/feature]
---

# Albums

Up: [[Le petit monde]] · Route: `/baby/[babyId]/albums` · Code: `albums/`, `actions/albums.ts`, `albums-internal.ts`

The baby's photo library.

- Two tabs: **All photos** (every photo, including those not in an album) and **Albums**.
- Photos posted in the [[Feed]] or in [[Stories]] are mirrored into the library automatically (`source_post_id`, `source_story_id`).
- Non-admin members can **send photos and videos** for review: a "Send photos" button opens a dialog, and their pending items show in a "Waiting for review" card until an admin approves or rejects them ([[Photo submissions]]).
- Approved items show "Photo by {name}" to everyone who can see them (lightbox caption and photo info dialog). Videos can come from submissions; their location metadata is not removed ([[Photo submissions]]).
- Admins create albums, add or remove photos, assign circles (no circle = admin-only) and share them ([[Share links]]).
- A photo info dialog shows details (date, metadata) and lets admins move a photo between albums.
- The [[Admin console]] has an "Access by group" card listing which albums each circle can see.
- Server-generated thumbnails keep the grid light ([[Storage and media]]).
- The Albums grid loads each cover and photo count in the album-list query itself (aliased embeds), not one query per album.

Tables: `albums`, `albums_circles`, `album_photos` (`submitted_by`, `content_hash` for approved submissions), `photo_submissions` (pending items). Limits: `album-limits.ts` (name 100 chars, 30 files per upload).
