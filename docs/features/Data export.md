---
tags: [lepetitmonde/feature]
---

# Data export

Up: [[Settings and profile]] · Routes: card on `/settings`, download at `/api/export/[token]` · Code: `src/utils/actions/export.ts`, `src/utils/export/` (`collect.ts`, `zip.ts`, `limits.ts`), `src/app/api/export/[token]/route.ts`, `src/utils/storage-read.ts`, `src/app/settings/_components/data_export_card.tsx`

**Admins only.** An admin can download a zip of the data of the babies they administer (GDPR Art. 20 portability, and the "I can leave with my memories" promise): JSON files plus the original photos and videos, byte for byte as stored, on every plan and on self-hosted installs. Viewers and contributors don't see the card, and the action and the download route refuse them: a baby export needs admin of that baby, and an "Everything" export needs admin of at least one baby and includes only the babies the user administers.

## Flow

1. Settings has one card, shown only to an admin of at least one baby, with a choice: **Everything** (the account and every baby they administer) or **one baby** they administer.
2. "Prepare my export" runs `requestExport`: session check, admin check (of that baby, or of at least one baby for the account scope), then a row in `data_exports` and a link `/api/export/<token>`. An email says an export was requested (no link, so a stolen session can't turn the mail into a way in; it tells the owner to change their password if it wasn't them).
3. The link is a plain download. The route needs **the same signed-in user** as the row, so the link alone is not a credential. It builds the zip on the fly and streams it, one media file at a time. Nothing bigger than one table's JSON sits in memory, and there is no `Content-Length`.

There is no job runner, so nothing is generated in the background and nothing is stored on the server.

## Limits

- One request per user and scope (account, or one baby) per rolling 24 h. A repeat while the link is still usable returns a **new link** for the same row (only the sha256 of the token is stored, so rotating it is the only way to show it again); otherwise the card shows when the next request is allowed.
- A link works 3 times and for 24 h; every failure (unknown, someone else's, expired, used up) answers the same 404.
- At most 2 exports stream at once, with 4 waiting up to 10 s (`limits.ts`); otherwise the route answers 429 and does not use up a download.
- A unique index on user, scope and UTC day makes a double click return the existing row's link instead of creating a second export.
- Rows of `data_exports` hold no content, only who exported when. Delete rows older than 30 days by hand (no job runner); list it in the privacy policy's data inventory.

## What is in the zip

```
lepetitmonde-export-<date>/
  README.txt            structure and notes, in the deployment's language
  account.json          account export only
  errors.json           only when a table or file could not be read
  bug-reports/          screenshots of your own bug reports
  babies/<surname>-<id8>/
    baby.json           baby row, your role and access row; members (names only) for admins
    data/<table>.json   one file per table
    media/<path>        files under the same paths as the JSON columns
```

`account.json` holds the profile, the sign-in email, your `baby_access` rows, quiet hours, your bug reports, and **metadata only** (name, dates, scopes, never a hash) for API tokens and OAuth connections. Push subscriptions appear as a count and dates: endpoints are bearer capabilities.

### Who gets what, per baby

- **Admins** get everything in the baby: all posts, stories, comments, reactions, albums (unsorted photos included, and approved photos members sent), the photos and videos members sent that still wait for review (`photo_submissions`, files included), events, guesses, tracker, health, inventory, to-dos, recaps (with the pinned photos), plus the admin data: page settings, invitations (no invitee emails) and share links (no `token_hash`, and visit logs without IP or user agent). The member list has names, nickname, relation and role, never emails.
- **Other members** (viewers and contributors, see [[Contributor role]]) can't request an export any more, so they get no `photo_submissions` rows either (see [[Photo submissions]]). The collectors still keep the non-admin authorship filter as defence in depth: it would give them only rows they created or authored (posts and their photos, stories and highlights, comments, reactions, poll votes, anecdotes, albums they made with their photos, events, care events, health rows, inventory and to-do items, guesses), plus their circle memberships, own views, notifications and notification preferences.
- **Page access is not applied**: admins get everything, so there is nothing to gate.

Admin access is re-checked when the zip is downloaded, not only when it was requested: a baby the user left or stopped administering in between yields nothing.

## Media

Paths come only from rows that were just collected, deduplicated (an album photo can be the same object as a post photo) and each run through `hasUnsafePathSegment` before becoming a zip entry name. Files are read through `fetchStorageObject` (`storage-read.ts`, also used by the `/api/storage` proxy), the single place to change for a storage backend switch. A failed read (404, 5xx) is listed in `errors.json` and the zip carries on, since the status line is already sent.

Images are metadata-stripped at upload, older ones may not be, and **videos are stored as recorded**, so they can still carry the date or location of the phone. The README says so.

## Security notes

- The route checks the session itself (`/api` is outside the proxy), then the token hash, owner, expiry and download count. The count is claimed with a compare-and-set update.
- **Service role** is used by `requestExport` (the `data_exports` table), by the route and the collectors (tables without RLS, and Storage). Each query is scoped by baby or by the session's user id by hand. See [[Row Level Security]].
- `data_exports` has RLS on, no policy, and a full revoke from `anon` and `authenticated`.
- Tokens are never logged; logs carry `shareLogId(row.id)`, counts, bytes and duration, never row contents.

## Answering a manual GDPR request

Point the person to Settings, Export my data. If they can't (locked out), an admin of their baby can't produce it for them either: handle it as a support request and verify identity first.

## Related

[[Share links]] (token pattern), [[Storage and media]], [[Security model]], [[Page settings]]
