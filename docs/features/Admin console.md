---
tags: [lepetitmonde/feature]
---

# Admin console

Up: [[Le petit monde]] · Route: `/baby/[babyId]/admin` (hub) · Code: `admin/`, `admin/_components/`, `src/utils/admin-summary.ts`

Admin-only management for one baby. Non-admins and non-members are redirected to `/baby/[babyId]` on every route below, before any data is read; each page calls `assertPageAccess(babyId, 'admin')` itself (no layout gate).

## Routes

`/admin` is a short hub: an "Invite someone" button and six cards with live counts (members, circles, pending invitation links, new bug reports, photos to review, pages enabled). The "Photos to review" card goes first while the pending count is above 0, and after Messages otherwise. The counts come from head-only queries in `getAdminHubSummary` (server-only, admin re-checked); a failed count just hides that card's summary line. Admin actions revalidate `/admin` with `'layout'` scope, so the hub and every sub-page refresh together.

| Route | Contents |
|---|---|
| `/admin/members` | Members list |
| `/admin/circles` | Create circle, circles list, access by group |
| `/admin/invitations` | Invite by email, shareable link, invitation links |
| `/admin/messages` | Bug reports, then broadcast email |
| `/admin/photos` | Review queue for photos and videos members sent: approve (into an album or unsorted) or reject ([[Photo submissions]]) |
| `/admin/pages` | Pages & access, partner links ([[Affiliate links]]) |

The new-member push notification opens `/admin/members`; the new-photos push opens `/admin/photos`.

## What it manages

- **Invitations**: create single-use links valid 24 h / 3 days / 7 days, or send them by email, for a viewer or a contributor ([[Contributor role]]); see status (pending, used, expired, revoked) and revoke. See [[Authentication]].
- **Circles**: create circles, nest them into a tree (add a sub-circle, move, delete; children move up when a circle is deleted) and manage their members, one circle per tree. People reached through a sub-circle show as dashed "via" chips ([[Circles]], [[Authorization]]).
- **Access by group**: which [[Albums]] each circle can see, including albums shared with a wider circle.
- **Members**: list members, change `viewer` / `contributor` / `admin` ([[Contributor role]]; the last admin can't be demoted), send a test push.
- **Pages**: enable or disable pages and set the required role ([[Page settings]]).
- **Broadcast email**: send an email to the members of chosen circles and their sub-circles ([[Notifications pipeline]]).
- **Bug reports**: review reports and move them `new` → `reviewed` → `fixed` ([[Bug reports]]).

Member and circle lists update live ([[Realtime]]).
