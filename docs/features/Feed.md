---
tags: [lepetitmonde/feature]
---

# Feed

Up: [[Le petit monde]] · Route: `/baby/[babyId]/feed` · Code: `feed/`, `actions/posts.ts`, `comments.ts`, `reactions.ts`, `views.ts`, `post_stats.ts`

The main timeline ("Journal"). The [[Stories]] tray sits on top, followed by the [[Recaps]] card when a recap is due and the [[On this day]] card when there are memories to show.

## Posts

Admins create posts (`create_post_modal.tsx`): a caption, a `taken_at` date, photos and videos (drag-and-drop `Dropzone`), an optional [[Polls|poll]] and a "visible to" circle selection. No circle selected = admin-only ([[Authorization]]). Media is uploaded through [[Storage and media|`/api/upload`]]; notifications are sent only once every upload succeeded. Post photos are mirrored into the [[Albums]] library.

Editing a post (`edit_post_modal.tsx`) can also add photos and videos, up to 10 at a time, placed after the existing ones. Files upload first: if one fails, nothing on the post changes and saving again retries it. Adding photos alone notifies nobody; only people who newly gain access through a circle change are notified. Photos already on a post can't be removed there.

## Interactions

- **Comments**: any member who sees the post. A comment stores a snapshot of its author's circles.
- **Reactions**: one of five baby-themed emoji per user (🍼 👶 😴 🎉 ❤️, `src/utils/reactions.ts`), on posts, comments and stories. The author is notified.
- **Views**: an `IntersectionObserver` marks a post as seen; admins see who saw it and a stats dialog (views, reactions, comments).
- **Lightbox**: full-screen viewer with pinch and double-tap zoom, swipe and keyboard navigation, and a download button (see [[Feed#Media download]]).
- **Visibility paging**: for non-admins, circle visibility is applied in the query (before the page limit), so each page is full.

## Tables

`posts`, `post_photos`, `posts_circles`, `post_comments`, `comment_reactions`, `post_reactions`, `post_views` (see [[Data model]]).

Notifications: `new_post`, `new_comment`, `new_reaction`, `new_comment_reaction` ([[Notifications pipeline]]). Text limits: `feed-limits.ts`.

## Media download

The lightbox (feed, albums, recaps, share links) and the [[Stories]] viewer have a download button (`components/media_download_button.tsx`, `utils/download-media.ts`).

- Desktop: a direct same-origin `<a download>` on the media URL, so the file is never buffered in the page. The file name gets an extension from the MIME type.
- Touch devices: the file is fetched and handed to the OS share sheet (`navigator.share`), so iOS offers "Save Image / Save Video" to the photo library. Files over 100 MB, or videos with no `Content-Length`, fall back to a direct download.
- If the fetch outlasts the tap's user activation (iOS `NotAllowedError`), the button turns into a "Save" share icon; the next tap opens the share sheet with the cached file.
- In the story viewer, the story stays paused from the first tap until the file is saved, shared or fails. Leaving the story cancels the fetch.
