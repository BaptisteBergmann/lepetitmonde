# Photo circle labels (Albums, admin)

## Status: implemented

Shipped 2026-12-10: admin-only circle chip on tiles in select mode, circle badges with source hint and move preview in the photo info dialog (album detail too), admin-only count in the selection bar. Deviations: fr `circlesNone` wording kept; `share.selectionAdminOnly` is a plural; `SelectionBar.adminOnlyCount` optional (album detail has no per-photo data); album with no circles shows the album hint plus the "Admins only" badge; no chip error state; lightbox unchanged.


Status: draft

## Goal

Let an admin see which circles can see a photo while picking photos in the Albums "All photos" grid, and fix the wrong "Admins only" in the photo info dialog.

## Context

- Visibility rule (docs/features/Albums.md): a photo in an album is visible to the album's circles (`albums_circles`). An unsorted photo from a post or story is visible to that post/story's circles (`album_photos_circles` snapshot). Other unsorted photos (direct upload, approved submission) are admin-only. Admins see everything.
- Bug: `albums/_components/photo_info_modal.tsx` (~line 73) sets `visibleCircles = []` for unsorted photos, so post/story copies wrongly show "Admins only". It also only previews the circles of the album picked in the "Move" select.
- Data: `getAllAlbumPhotos` (`src/utils/actions/albums.ts`) already loads both circle sources. The builder should return `circleIds: string[]` (effective circles) and `circleSource: 'album' | 'post' | 'story' | 'none'` per photo, admin-only (viewers never receive them).
- Only admins see any of this.

## Design

### Recommendation
One shared, small component `CircleLabel` used in two places: a compact chip on each tile **in select mode only**, and the full list in the **info dialog**. Do not add it to the lightbox (it is shared with non-admin viewers and the info dialog covers the need). Add one line to the selection bar only when the selection contains admin-only photos.

### User flow
1. Admin taps "Select" on All photos -> checkboxes appear and each tile gets a chip at its bottom edge showing who can see it.
2. Admin taps tiles; the chips stay visible. The selection bar reads "3 selected" and, if any selected photo is admin-only, a second line "2 admin-only".
3. Outside select mode, the (i) button opens the info dialog -> "Visible to" shows full circle names and why (album, post, story, none).
4. In the dialog, picking another album in "Move" updates the preview with a "After moving" hint; nothing is saved until "Move".

### Screens

#### Tile chip (select mode, admin)
Wireframe (mobile, ~110px tile):
```
+----------------+
| (o)            |
|                |
|                |
| [Grandparents] |   <- chip, bottom-left
+----------------+
```
Variants: `[lock Admins]`, `[users 3 circles]`, `[Grandparents]`.

- Layout: absolutely positioned `left-1 bottom-1 right-1` inside the existing tile wrapper (`albums_view.tsx` ~line 134), inside the toggle `<button>` so tapping the chip toggles selection (no separate target). `pointer-events-none`. The (i) button is already hidden in select mode, so no overlap.
- Rules: 0 circles -> lock icon + "Admins". 1 circle -> its name, truncated (`truncate`, `max-w-full`). 2+ circles -> users icon + "{count} circles" (names do not fit at 110px).
- Typography/color: `text-[11px] leading-none font-medium`, `rounded-full px-2 py-1`, `bg-black/60 text-white backdrop-blur-sm` (same family as the existing (i) button's `bg-black/55 text-white`, readable over any photo). Admin-only chip uses the same style plus the lock icon (`Lock`, `h-3 w-3`); do not rely on colour alone. Icons: lucide `Lock`, `Users`.
- Large screens (`sm:grid-cols-4`, tiles ~150px+): same rule; names fit more often but keep the rule for consistency.
- Component: plain `span`, not `Badge` (Badge variants are theme-coloured and unreadable over photos). Use `Badge` in the dialog.
- No z-index needed (static content in tile; stay in `z-0`/`z-10` local scale, per docs/z-index.md).

#### Info dialog "Visible to" section (`photo_info_modal.tsx`)
Wireframe:
```
VISIBLE TO
[Grandparents] [Uncles] [+2 more]
(i) Inherited from the post it came from.
```
- Replace `visibleCircles` logic: effective circles come from the photo (`photo.circleIds`) when `selectedAlbumId === currentAlbumId ?? UNSORTED`; when the picker differs, use the picked album's `circleIds` (or none for Unsorted, see Questions) and show the "After moving" hint.
- Badges: existing `Badge variant="secondary"` per circle, wrap with `flex-wrap gap-1`. Show up to 6; beyond that a `+N more` badge that is a button expanding the rest in place (`aria-expanded`). Circle name missing in `circles` -> `tAlbums('circleFallback')`.
- Empty -> existing `Lock` badge "Admins only", plus helper line "Only admins can see this photo."
- Helper line (muted `text-xs text-muted-foreground`, below badges) depends on `circleSource`: album -> "Same as the album {album}."; post -> "Inherited from the post it came from."; story -> "Inherited from the story it came from."; none -> "Only admins can see this photo."
- Nested circles: if any shown circle has child circles, add "Includes their sub-circles." (muted, same line group).
- Source badges ("From a post"/"From a story") stay as they are.

#### Selection bar summary
Existing `SelectionBar` gets an optional second line, `text-xs text-muted-foreground`: "{count} admin-only". Hidden when 0. Rationale: the admin sees at a glance that a share would include photos nobody else can currently see. No per-circle aggregation (too noisy).

### States
- Loading: chips come with the photo data; no separate loading. Dialog needs none.
- Empty: not applicable; "no circles" is a valid state and shows Admins/lock.
- Error: if circle ids are missing for a photo (older cached data), render no chip rather than a wrong "Admins".
- Success: after "Move" the dialog closes and `router.refresh()` updates the chips.
- Offline / slow: no new requests.

### Copy
Namespace additions under `albums` (en.json and fr.json, the only locales; also fix `photoInfoForm.circlesNone` usage).

| Key | English | French |
|-----|---------|--------|
| albums.circleChip.adminOnly | Admins | Admins |
| albums.circleChip.count | {count} circles | {count} cercles |
| albums.circleChip.aria | Visible to {names} | Visible par {names} |
| albums.circleChip.ariaAdminOnly | Visible to admins only | Visible uniquement par les admins |
| albums.circleChip.ariaCount | Visible to {count} circles: {names} | Visible par {count} cercles : {names} |
| albums.photoInfoForm.circlesNone | Admins only | Admins uniquement |
| albums.photoInfoForm.circlesHintNone | Only admins can see this photo. | Seuls les admins peuvent voir cette photo. |
| albums.photoInfoForm.circlesHintAlbum | Same as the album "{album}". | Comme l'album « {album} ». |
| albums.photoInfoForm.circlesHintPost | Inherited from the post it came from. | Hérité de la publication d'origine. |
| albums.photoInfoForm.circlesHintStory | Inherited from the story it came from. | Hérité de l'histoire d'origine. |
| albums.photoInfoForm.circlesHintChildren | Includes their sub-circles. | Inclut leurs sous-cercles. |
| albums.photoInfoForm.circlesAfterMove | After moving | Après le déplacement |
| albums.photoInfoForm.circlesMore | +{count} more | +{count} autres |
| albums.photoInfoForm.circlesLess | Show less | Réduire |
| albums.share.selectionAdminOnly | {count} admin-only | {count} réservée(s) aux admins |

(Plural: use ICU `{count, plural, one {# admin-only photo} other {# admin-only photos}}` / fr `{count, plural, one {# photo réservée aux admins} other {# photos réservées aux admins}}` for the selection line.)

### Accessibility
- The tile button's `aria-label` (currently "Photo n of m") is extended with the chip text: "Photo 3 of 40. Visible to Grandparents." Chip itself is `aria-hidden` to avoid double announcement.
- Chip contrast: white on `bg-black/60` meets 4.5:1 for 11px text in practice; do not go smaller than 11px. Icon accompanies Admins state so meaning is not colour-only.
- "+N more" is a real `<button>` (min 44px touch via `pointer-coarse:min-h-11`, visible focus ring), `aria-expanded`.
- Changing the picked album updates the badges inside an `aria-live="polite"` region.
- FR strings are ~25% longer; chips truncate (single name) or use short count text, and dialog badges wrap, so nothing important is clipped (full names are in the aria-label and dialog).
- No motion added.

### Questions
- If a post/story photo is moved out of its album back to "Unsorted", does `unassignPhotoFromAlbum` re-snapshot post/story circles? The Move preview for "Unsorted" should match; the planner/builder should confirm and the preview should use the same rule.
- Should the chip also show outside select mode (always-on)? Recommendation is no: keep the grid calm; revisit if the admin wants it.

## Answers to open questions

1. Moving a post/story photo back to "Unsorted" needs no re-snapshot: `album_photos_circles` rows are kept while the photo sits in an album (they are just ignored), so it falls back to its post/story circles. The "Unsorted" preview in Move should therefore use the photo's own `album_photos_circles` (return them as `sourceCircleIds` alongside the effective `circleIds`). Exception: a story deleted on purpose has no rows left, so that photo is admin-only.
