---
tags: [lepetitmonde/feature]
---

# Stories

Up: [[Feed]] · Code: `feed/_components/story_tray.tsx`, `story_viewer.tsx`, `create_story_modal.tsx`, `actions/stories.ts`, `story_highlights.ts`, `story_reactions.ts`

Short-lived photo or video stories shown as bubbles above the [[Feed]], in the style of Instagram.

- Admins post a story with a caption, an optional group label (stories with the same label share a bubble), circles and a duration: 24 h, 3 days, 7 days or never.
- Expired stories are pruned (`pruneExpiredStories`).
- Pruning is lazy, so an expired-but-unpruned story is treated as not visible by `findVisibleStory`: story actions and (for non-admins) the media proxy reject it. Highlighted stories pass because their `expires_at` is null. Admins can still fetch the media until it is pruned.
- **Highlights**: named, non-expiring collections. Adding a story to a highlight clears its `expires_at`.
- The viewer opens on the first unseen story, with tap zones (back / pause / next), hold to pause, reactions, and a download button (see [[Feed#Media download]]).
- **Viewer timing and loading**:
  - A photo's 8 s timer starts once the photo has loaded and is driven by the progress bar's CSS animation (`onAnimationEnd` advances), so it can't drift from the bar. Hold, middle tap, the highlight picker, the edit modal, the delete confirm and an in-flight delete all pause it, and it resumes where it stopped.
  - While media loads (or a video buffers) a spinner appears after 300 ms. If media fails (error, or a video with no picture) the viewer shows a message and auto-advances after 3 s, or closes on the last story. Going back and forward again retries.
  - Only neighbouring images (and video thumbnails) are preloaded, never whole videos.
  - When the viewer closes, the tray marks the stories seen: the ring turns grey and fully seen bubbles move after the unseen ones.
- Admins can edit a story; adding a circle notifies only the newly visible members.
- The tray updates live through the [[Realtime]] relay.
- Story photos are copied into the [[Albums]] library. The copy is best-effort (`bestEffort`): if it fails the story still exists and is still announced.
- **Create / retry / publish flow**: the modal uploads the media, calls `createStory`, then `publishStory`. `createStory` only writes the row, circles and Photos-page copy and never notifies. The client keeps the same story id across retries, so a second `createStory` on a duplicate `stories_pkey` resumes instead of failing: it requires the existing row to be the caller's own, in the same baby, with the same media path (otherwise `unauthorized`), updates the caption and group label, deletes circle links no longer selected then upserts the rest, and mirrors to the library only if no `album_photos` row has that `source_story_id`. `publishStory` (admin only) sends `new_story` to the viewers of the stored circles, excluding the caller. The file is locked once `createStory` has been sent (close the modal to pick another); the pending lock and closing the modal on success stop a double send.

Tables: `stories`, `stories_circles`, `story_views`, `story_reactions`, `story_highlights`, `story_highlight_items`. Notifications: `new_story`, `new_story_reaction`.
