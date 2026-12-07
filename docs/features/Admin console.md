---
tags: [lepetitmonde/feature]
---

# Admin console

Up: [[Le petit monde]] · Route: `/baby/[babyId]/admin` ("Cercles & accès") · Code: `admin/_components/`

Admin-only management for one baby:

- **Invitations**: create single-use links valid 24 h / 3 days / 7 days, or send them by email, for a viewer or a contributor ([[Contributor role]]); see status (pending, used, expired, revoked) and revoke. See [[Authentication]].
- **Circles**: create circles, nest them into a tree (add a sub-circle, move, delete; children move up when a circle is deleted) and manage their members, one circle per tree. People reached through a sub-circle show as dashed "via" chips ([[Circles]], [[Authorization]]).
- **Access by group**: which [[Albums]] each circle can see, including albums shared with a wider circle.
- **Members**: list members, change `viewer` / `contributor` / `admin` ([[Contributor role]]; the last admin can't be demoted), send a test push.
- **Pages**: enable or disable pages and set the required role ([[Page settings]]).
- **Broadcast email**: send an email to the members of chosen circles and their sub-circles ([[Notifications pipeline]]).
- **Bug reports**: review reports and move them `new` → `reviewed` → `fixed` ([[Bug reports]]).

Member and circle lists update live ([[Realtime]]).
