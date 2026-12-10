---
tags: [lepetitmonde/feature]
---

# Contributor role

Up: [[Le petit monde]] · See also [[Authorization]], [[Admin console]], [[Page settings]], [[Circles]] · Code: `src/utils/roles.ts`, `src/utils/seats.ts`, `src/utils/actions/access.ts`, `src/utils/feed-access.ts`

A third member level between `viewer` and `admin` (`Enums<'role'>`: `viewer`, `contributor`, `admin`). It is for a nanny or a grandparent who logs feeds and posts photos, without giving them the admin powers. Admins and contributors are the **editor** seats, which is what the future plan limits will count.

## What each role can do

| Area | Viewer | Contributor | Admin |
|---|---|---|---|
| Read what is shared with their circles | yes | yes | everything |
| Posts, polls, stories | no | create; edit and delete **own** | all |
| Anecdotes, calendar events | no | create; edit and delete **own** | all |
| Uploads (`/api/upload`) | `submissions/<own id>/` only | `posts/`, `stories/`, `anecdotes/` own items, plus `submissions/<own id>/` | all |
| Tracker (when the page is open to them) | log | log, stop **any** running timer, edit and delete **own** entries | all |
| Health entries (measurements, vaccines) | no | add; edit and delete **own** | all |
| Health profile, pediatrician report | no | no | yes |
| Story highlights, "who viewed", post stats | no | no | yes |
| Albums: add, organize, share | no | no | yes |
| Albums: send photos (review) | yes | yes | n/a (can add directly) |
| Guess admin, inventory, to-do | no | no | yes |
| Members, roles, circles, page settings, invitations, broadcast email, bug reports | no | no | yes |
| Share links, API tokens, MCP | no | no | yes (tokens: admin of at least one baby) |

Viewers keep the tracker rights they had: the own-only rule applies to contributors only.

## Rules

- **Rank, not equality.** `canAccessPage` compares ranks (`viewer 0 < contributor 1 < admin 2`, `hasAtLeast` in `src/utils/roles.ts`). Postgres enum order is not used. A page set to "Contributors and admins" admits both; the `admin` page stays admin-only whatever the settings say. The tracker and health pages default to "Contributors and admins".
- **Circles.** A contributor must share every post, story, anecdote and event with at least one of their own effective circles (direct circles plus ancestors), and only with those. They can then always see what they posted, so no read path or visibility rule changed. The composers list only those circles and disable the button while none is picked; the server enforces it too (`assertContributorCircles`, `assertContributorCirclesWith`). A contributor in no circle sees the "waiting for access" notice like any member and cannot post.
- **Own items only.** Edit and delete controls show on a post, story, poll, anecdote, event, tracker entry or health row only when the user created it (or is admin). The actions repeat the check (`assertCanModify*`), failing like a hidden item so ids can't be probed. Polls follow their post. For the tracker the own-only rule is app-level only: `care_events` RLS is still member-level.
- **Database.** `is_baby_editor(baby_id)` (admin or contributor). The health policies on `growth_measurements` and `vaccinations` allow editors to insert and admins or the row's creator to update and delete (`*_insert_editor` and so on). `baby_health_profiles`, `is_baby_admin` and `is_circle_visible` are unchanged.
- **Notifications.** Comments notify the admins and the post author, so a contributor hears about comments on their own posts.
- **Data export.** Admins only: contributors and viewers can't export ([[Data export]]).

## Invitations and seats

- An invitation carries a `role` (`viewer` default or `contributor`; the database refuses `admin`). Admin is granted only by promotion on the members list. The role is read back from the row at redemption, never from the client.
- `src/utils/seats.ts` counts editor seats and runs `checkSeatLimit` whenever a seat is **added**: viewer to contributor or admin on the members list, creating a contributor invitation, and redeeming one. Today the check always allows (billing does not exist yet); later it delegates to the plan limits, evaluated per owner across all their babies. Until `babies.owner_id` exists the count is per baby behind the same helper. Contributor and admin changes, and demotions, never check.
- Redeeming a contributor invitation when the seats are full still lets the person in, as a **viewer**. The invitee lands on onboarding with `?joinedAsViewer=1` and sees a one-time toast (`join.joinedAsViewer`); admins get the usual new-member notification.
- A downgrade of the plan demotes nobody: only new grants are blocked.

## Admin UI

- **Members**: a role `Select` with three options and a one-line hint each; non-admins see a read-only badge. Changing a role is optimistic with a rollback. The last admin can't be demoted, and the reason is shown as text under the select.
- **Invitations**: both the link generator and the email form ask who the invitation is for (a radio group, viewer by default). A generated link shows its role and can't change it; "New link" starts again. The list shows a role badge on active and used links.
- **Page settings**: three options, "Everyone", "Contributors and admins", "Admins only".

## Hand-off for the RLS rollout

The RLS rollout (`.claude/plans/rls.md`) is owned elsewhere and was not touched. For whoever enables RLS on the feed tables: `my_admin_baby_ids()` stays admin-only; `posts`, `post_photos`, `posts_circles`, `polls`, `poll_options`, `stories`, `stories_circles`, `anecdotes`, `anecdotes_circles`, `events` and `events_circles` need `ADMIN(b) OR (is_baby_editor(b) AND created_by = uid)` for insert, update and delete (children through their parent's `created_by`); `care_events` needs `UPDATE/DELETE USING (is_baby_admin(baby_id) OR created_by = auth.uid() OR ongoing)` for contributors; `page_settings`, `invitations`, `circles`, `circles_access`, `baby_access` and `album_shares` stay admin-only.

## Not in v1

Share links, API tokens and MCP OAuth for contributors; albums, guess admin, inventory and to-do; inviting directly as admin; a "your role" line outside the admin page; a seat counter next to the role picker.
