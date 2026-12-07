---
tags: [lepetitmonde/architecture, security]
---

# Authorization

Up: [[Le petit monde]] · See also [[Authentication]], [[Row Level Security]], [[Page settings]], [[Circles]]

Three layers decide what a user can see or do on a baby.

```mermaid
flowchart TD
  U[Authenticated user] --> M{Member of the baby?<br/>baby_access row}
  M -- no --> X[404 / denied]
  M -- yes --> P{Page enabled and<br/>role allowed?<br/>page_settings}
  P -- no --> X
  P -- yes --> R{Role}
  R -- admin --> ALL[Sees everything,<br/>can create and manage]
  R -- viewer --> C{Content shared with one of my<br/>circles or a circle above them?}
  C -- yes --> SEE[Visible]
  C -- no --> HIDE[Hidden]
```

## 1. Baby membership and role

`baby_access` links a user to a baby with an `access_level` (`Enums<'role'>`: `viewer`, `contributor` or `admin`, ranked in `src/utils/roles.ts`; see [[Contributor role]]), plus per-baby profile fields such as the nickname and relation to the baby.

- `getUserAccess(babyId)` (`actions/users.ts`) returns the caller's own row, memoized per request.
- `assertIsAdmin(supabase, babyId)` (`actions/access.ts`) throws unless the caller is an admin.
- `getMemberAccess(supabase, userId, babyId)` (`member-access.ts`) is the version for [[Core modules]] that receive a trusted user id.
- The last admin of a baby can't be demoted.

## 2. Page settings

Each page (feed, calendar, tracker...) has a default from `PAGE_REGISTRY` that an admin can override per baby: enabled or disabled, and the minimum role. `assertPageAccess(babyId, pageId)` guards every protected page and the cores. See [[Page settings]].

## 3. Circles

Circles (`circles`, `circles_access`) are groups of members inside a baby ("Grandparents", "Close friends"...). Content tables have a join table to circles: `posts_circles`, `stories_circles`, `events_circles`, `anecdotes_circles`, `albums_circles`.

Circles form a tree (`parent_circle`, max depth 3), and a user is a direct member of at most one circle per tree. See [[Circles]].

The rule is the same everywhere:
- **No circle attached → admin-only.**
- Otherwise visible to admins plus members of an attached circle **or of any circle below it**. Technically: the item's circles must intersect the viewer's *effective circles* (direct circles plus their ancestors), computed by `getUserCircleIds` / `getViewerCircleIds` with `circle-tree.ts`.

Comments are the exception: they store a `circle_ids` snapshot of the author's **direct** circles at write time, and match at read time through the tree (the snapshot plus its ancestors must intersect the viewer's effective circles). This is slightly looser than a strict "same circle" rule: two sibling sub-circles that can both see a post can read each other's comments.

Moving a circle changes access to everything already shared with it, immediately. No notification is sent.

## Guards for child ids

`src/utils/feed-access.ts` checks that every id coming from the client (post, story, comment, poll, option, highlight, circle, storage path) belongs to the `babyId` in the URL and is visible to the caller before an action touches it (`assertPostVisible`, `assertCommentVisible`, `assertCirclesInBaby`, `canViewStorageObject`...). A missing item and a hidden item fail the same way, so ids can't be probed.

## Notification recipients

`getVisibleUserIds(babyId, circleIds)` and `getBabyAdminIds` compute who may be notified about a piece of content, using the same circle rule (the tagged circles plus all circles below them). When an edit adds a circle, only the newly visible users are notified. See [[Notifications pipeline]].
