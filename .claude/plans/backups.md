# Backups and disaster recovery (SaaS)

Status: draft
Approved by:

## Decisions (2026-12-07, answers from Baptiste)

- The current family's data stays on the self-hosted home instance (LXC 136). The SaaS starts
  empty (`s3-storage.md`).
- If OVH has no Object Storage in a second Canadian region, the SaaS backup bucket goes to another
  Canadian provider (e.g. Backblaze B2 `ca-east`, to verify). That adds a sub-processor to disclose.
- The home instance has no backup today. A first phase (Phase 0 below) adapts the nightly DB dump
  and media copy to the self-hosted stack (Supabase Storage volume), and is done before the SaaS
  parts.
- Alerts go to email plus Better Stack/Sentry app push (`monitoring.md`).

Supersedes `saas-pre-launch.md` P0 #3. The storage-class choice (OVH One Zone Infrequent Access in
a second Canadian datacenter) and its cost come from that item and `saas-roadmap.md`, and are not
repeated here.

Depends on `s3-storage.md` (the S3 backend and its `remove()`/`removePrefix()`). Uses the heartbeat
monitors from `monitoring.md`.

## Goal
Make sure the SaaS can lose its database or its media datacenter without losing any family's
photos or records. Keep the promise that deleted data is really deleted. The restore procedure is
written down and has been run once before launch.

First (Phase 0), give the self-hosted home instance on LXC 136, which holds the family's
irreplaceable photos today and has no backup, a nightly off-host DB dump and media copy, with a
tested restore.

## Out of scope
- Self-hosted installs other than the home instance. Their backups are the operator's job. One
  paragraph in the new doc points self-hosters to the Phase 0 script (`BACKUP_PROFILE=home`).
- **Supabase PITR add-on** (about $100/mo). The daily backups plus the nightly off-platform dump
  give an RPO of 24 h, which is acceptable at launch. Revisit with paying users.
- **Versioned/immutable (object lock) buckets.** They conflict with GDPR erasure and add version
  purging to every delete.
- **The account-deletion feature itself** (`saas-polish.md` #13). This plan provides the purge
  primitive and the retention rules that #13's admin procedure must use.
- Backing up Resend, Stripe or PostHog data.

## Current state
- **Nothing in the repo does backups.** No script, no scheduled job, no doc.
  `docs/guides/Deploying.md` and `Build and deploy.md` don't mention restores.
- **The SaaS target** (`saas-roadmap.md` 1.2):
  - Supabase Cloud Pro in `ca-central-1`. Pro includes daily backups kept 7 days, restorable from
    the dashboard. It has to be checked on the real project.
  - App on an OVH VPS in BHS, Docker/Portainer.
  - Media in OVH Object Storage BHS (`s3-storage.md`).
- **Media deletes all go through** `removeStorageObjects` (`src/utils/actions/storage.ts`).
  - Callers: posts, stories (explicit delete and `pruneExpiredStories`), albums, anecdotes.
  - After `s3-storage.md` this lands in `StorageBackend.remove()`, which is the single place to
    propagate deletes.
- **No baby or account deletion exists yet.** `saas-polish.md` #13 specifies a manual admin
  procedure that deletes "the baby's bucket".

## Approach
Three independent copies, each with its own credentials:

1. **DB, on-platform**: Supabase Pro daily backups (7 days). Nothing to build. Verify and
   document.
2. **DB, off-platform**: a nightly `supabase db dump` (roles, schema, data) from the VPS.
   - Compressed, then encrypted with `age` to a public key. The private key is kept offline.
   - Uploaded to the backup bucket under `db/YYYY-MM-DD/`, kept 30 days.
   - This covers losing the Supabase project or account, and gives more than 7 days of history.
3. **Media**: a backup bucket in OVH One Zone IA in a second Canadian region.
   - **Copies**: a nightly `rclone copy` from the primary bucket. It never deletes, so a bug or a
     compromised app key that wipes the primary can't wipe the backup through the sync.
   - **Deletes**: the app propagates them right away. `remove()` and `removePrefix()` in the S3
     backend also delete the same keys in the backup bucket, using a separate key that can only
     delete.
   - **Orphans**: a weekly report lists objects present only in the backup (a missed or raced
     delete) and alerts if the count is above 0.

Both nightly jobs run as one script on the VPS from a systemd timer, using pinned Docker images,
and ping a heartbeat monitor. The job lives on the host, not in the app container, so backup
credentials never reach the app.

Rejected: OVH bucket replication. It requires versioning on both buckets, and replicated deletes
only create delete markers, so GDPR erasure would need a version purge on both sides.

Rejected: copy-on-upload from the app. Every upload would pay a second write and need its own
retry path. A 24 h media RPO is acceptable, since parents nearly always still hold the original on
their phone.

## Data and migrations
- No DB migration. `database.types.ts` unchanged.
- **New bucket** `lpm-media-backup` (name per stack):
  - OVH One Zone Infrequent Access, in a **different Canadian region** than BHS (Toronto if OVH
    offers Object Storage there; checked in step 1).
  - Private, default SSE on, versioning off.
  - Lifecycle: expire `db/` after 30 days, if lifecycle is supported (otherwise the script
    prunes).
- **Layout**: mirrors the primary keys (`<babyId>/<path>`, `bug-reports/...`), plus `db/` and
  `registers/deletions/`.
- **Three OVH S3 users, least privilege**:

| User | Primary bucket | Backup bucket | Lives in |
|---|---|---|---|
| app (from `s3-storage.md`) | read/write/delete | **`DeleteObject` + `ListBucket` only**, excluding `db/*` and `registers/*` | app container env |
| backup-job | read + list | `PutObject` + list (no delete), plus delete on `db/` only for pruning | VPS root-only env file |
| restore (break-glass) | full | full | password manager only, created/rotated on use |

- **Retention, written in the new doc and the privacy policy** (`saas-polish.md` legal):
  - Live media: until the user deletes it. Deleted media leaves the backup within minutes (the app
    propagates the delete), or at worst at the next weekly orphan cleanup.
  - DB: Supabase 7 days, off-platform dumps 30 days. Deleted accounts persist in DB backups until
    those expire, and are re-deleted if a backup is restored (deletion register below).
- **Deletion register**: one tiny object per hard-deleted account,
  `registers/deletions/<yyyy-mm-dd>-<userId>.json`, holding `{ userId, babyIds, deletedAt }`.
  - No names or emails.
  - It is written by the #13 admin procedure. Until #13 exists, the doc's manual purge steps write
    it.
  - After any DB restore, the runbook replays the register.

## Access and security
- **No new route, action or public endpoint.**
- **App change**: `remove()` and `removePrefix()` in the S3 backend also run against the backup
  bucket when `S3_BACKUP_BUCKET` is set.
  - Callers are unchanged and are already gated (admin or owner checks in each action).
  - A failure on the backup side is logged at `error` (which raises a Sentry alert per
    `monitoring.md`), but it does not fail the user's action, because the primary delete already
    succeeded.
- **New app env vars** (server-only, never logged): `S3_BACKUP_ENDPOINT`, `S3_BACKUP_REGION`,
  `S3_BACKUP_BUCKET`, `S3_BACKUP_ACCESS_KEY_ID`, `S3_BACKUP_SECRET_ACCESS_KEY`. All unset means no
  propagation (self-hosted, dev).
- **The backup job holds the most sensitive secret on the VPS**: a DB connection string with full
  read on every family's data.
  - It lives in `/etc/lpm-backup/env`, mode 600, root.
  - It uses a dedicated read-only Postgres role if Supabase's `db dump` works with one (step 1);
    otherwise the `postgres` role over the session pooler with TLS.
- **Dumps are `age`-encrypted before leaving the VPS.**
  - Only the public key is on the VPS. The private key is in the user's password manager plus one
    offline copy.
  - A stolen backup-bucket key therefore yields only ciphertext for the DB. Media in the backup is
    plaintext, protected by OVH SSE plus the bucket policy, the same as the primary.
- **Service role / break-glass**: restores use the restore user and the Supabase service role from
  the operator's machine, never from the app.

## Steps

### Phase 0: home instance on LXC 136 (do first)

The home stack is the self-hosted Supabase bundle plus the app on LXC 136. Media lives in Supabase
Storage's file backend, which is a directory volume of the bundle; object metadata is in
`storage.objects` in the DB. The DB dump and the volume copy together form a restorable backup.
The app has no delete hook on this backend, so deletes reach the backup through a capped weekly
prune instead.

H1. **Inventory (no code)**:
   - On LXC 136, find the Supabase bundle directory, its Storage volume path (`volumes/storage` in
     the standard bundle), the Postgres version, and free disk.
   - Create the off-host target: a private bucket `lpm-home-backup` with default SSE, in Canada at
     the same provider as the SaaS backup. It gets its own key: put + list, and delete only for
     `db/` pruning and the weekly prune.
   - Generate an `age` key pair for home. The private key goes to the password manager.
   - Record the paths and versions in this plan.
   - Files: this plan
H2. **Backup script with a profile**:
   - `scripts/backup/nightly.sh`, driven by `BACKUP_PROFILE=home|saas` from the env file. This
     phase writes the `home` profile; step 4 adds `saas`.
   - The DB step is shared with the SaaS: `supabase db dump` (roles, schema, data) using a pinned
     image matching the server's Postgres, against the pooler URL
     (`postgres.<POOLER_TENANT_ID>`). Then `tar`, `zstd`, `age`, and upload to `db/<date>/`. Prune
     after 30 days.
   - Home media step: `rclone copy <storage volume> backup:lpm-home-backup/storage/ --checksum`.
     It runs after the dump. Objects are never overwritten (`upsert: false`), so anything newer
     than the dump is just an extra file.
   - `scripts/backup/weekly-prune-home.sh`: `rclone sync <storage volume> backup:.../storage/
     --max-delete 200`, so deletes propagate within a week. If more than 200 deletes are pending,
     the job fails and alerts instead of deleting (protects against a wiped volume).
   - Each job pings its heartbeat on success and the `/fail` URL on failure.
   - Files: `scripts/backup/nightly.sh`, `scripts/backup/weekly-prune-home.sh`,
     `scripts/backup/lpm-backup.{service,timer}`, `scripts/backup/lpm-backup-prune.{service,timer}`,
     `scripts/backup/README.md`
H3. **Install on LXC 136**:
   - Env file at `/etc/lpm-backup/env` (root, 600), plus systemd timers.
   - Heartbeats "home nightly backup" and "home weekly prune" in Better Stack (`monitoring.md`
     step 3).
   - Let it run 3 nights. Check the dumps and the object count against the volume file count.
   - Files: none (ops)
H4. **Home restore test**:
   1. On a scratch LXC or VM (not 136), start a fresh Supabase docker bundle of the same version.
   2. Decrypt and restore the latest dump. Copy `storage/` back into its Storage volume.
   3. Run the app locally (`pnpm dev`) against it. Sign in, then check that the feed, photos, a
      video, the tracker and health all load.
   4. Record the date and timings. Destroy the scratch instance.
   - Files: `docs/guides/Backups and restore.md`
H5. **Docs**:
   - `docs/guides/Backups and restore.md` starts with a "Home instance" section: what is backed up,
     RPO 24 h, deletes reaching the backup within 7 days, and the runbook "LXC 136 lost" (new
     host, bundle, restore dump, copy volume, re-point the app, `portainer_redeploy`).
   - Link it from `docs/Le petit monde.md` → Guides and from `Deploying.md`.
   - Optional extra layer: a Proxmox vzdump schedule of LXC 136 to local storage, for fast
     rollback. It does not replace the off-host copy (same physical host).
   - Files: `docs/guides/Backups and restore.md`, `docs/Le petit monde.md`,
     `docs/guides/Deploying.md`

### Phase 1: SaaS

1. **Verify the platform (no code)**:
   - **Supabase (SaaS project)**:
     - Dashboard → Database → Backups shows daily backups and 7-day retention.
     - Check the plan, the region (`ca-central-1`) and where backups are stored.
     - Check that "restore to a new project" is available on Pro.
     - Check that `supabase db dump` works over the session pooler (IPv4) and, if possible, with a
       read-only role.
   - **OVH**:
     - Is Object Storage available in a second Canadian region, and which storage classes does it
       offer there?
     - Lifecycle support. User policy JSON for delete-only access, and prefix conditions.
   - Record the answers in this plan. If there is no second Canadian region, use another Canadian
     provider for the backup bucket (decision 2026-12-07; e.g. Backblaze B2 `ca-east`, check it
     supports the same policy model, else use one key per role).
   - Files: this plan
2. **Provision**:
   - Create the backup bucket and the backup-job user with their policies.
   - Extend the app user with delete-only access on the backup bucket.
   - Generate the `age` key pair. The private key goes to the password manager.
   - Create the two heartbeat monitors (nightly, weekly) per `monitoring.md`.
   - Files: none (ops)
3. **Delete propagation in the app**:
   - In `src/utils/storage/s3.ts`, add an optional second client for the backup bucket (built from
     `S3_BACKUP_*`, validated like the primary).
   - `remove()` and `removePrefix()` call it after the primary succeeds, catching and logging at
     `error` with `{ bucket, count }` (no paths of other families, no user data).
   - Add the vars, empty by default, to the compose files and `mise.toml.example`.
   - Files: `src/utils/storage/s3.ts`, `src/utils/storage/index.ts`,
     `docker-compose.portainer.yml`, `docker-compose.yml`, `docker-compose.full.yml`,
     `mise.toml.example`
4. **Backup scripts** (add the `saas` profile to the Phase 0 `nightly.sh`, not a new script):

   `scripts/backup/nightly.sh` (POSIX sh, `set -eu`), runs as root on the VPS:
   1. `supabase db dump` three times (`--role-only`, schema, `--data-only --use-copy`) using a
      pinned `supabase/cli` image, so the `pg_dump` version matches the server.
   2. `tar`, then `zstd`, then `age -r <pubkey>`.
   3. `rclone copyto` to `db/<date>/dump.tar.zst.age`.
   4. Prune `db/` older than 30 days, if there is no lifecycle rule.
   5. `rclone copy primary:<bucket> backup:<bucket> --checksum --transfers 8` (no `sync`, no
      deletes).
   6. On success, `curl` the heartbeat URL. On any failure, `curl` its `/fail` variant.

   `scripts/backup/weekly-orphans.sh`:
   - Run `rclone check backup: primary: --one-way --missing-on-dst <file>`, excluding `db/` and
     `registers/`.
   - Ping the heartbeat, and fail it if the orphan count is above 0 (that triggers the alert).

   Also add a `scripts/backup/README.md` with the systemd units and timers to copy, and the env
   file template (names only, no values).

   Files: `scripts/backup/nightly.sh`, `scripts/backup/weekly-orphans.sh`,
   `scripts/backup/lpm-backup.{service,timer}`, `scripts/backup/lpm-backup-orphans.{service,timer}`,
   `scripts/backup/README.md`
5. **Purge primitive for account deletion**:
   - Document in the new doc how #13's procedure purges a baby. `removePrefix(babyId)` covers
     primary + backup when called from app code. Until #13 ships, use the documented
     `rclone purge primary:<bucket>/<babyId>` and `rclone purge backup:<bucket>/<babyId>` with the
     restore user, then write the register entry.
   - Add a line to `saas-polish.md` #13 pointing at this. Edit only that bullet.
   - Files: new doc, `.claude/plans/saas-polish.md`
6. **Docs**: new `docs/guides/Backups and restore.md` (linked from `docs/Le petit monde.md` →
   Guides, and from `Deploying.md`). Contents:
   - What is backed up, where, how often, RPO (24 h for DB and media) and target RTO (about 4 h),
     and the retention list above.
   - Runbooks:
     - **(a) Bad migration or data corruption**:
       - Supabase dashboard restore (in place, causes downtime), or restore a dump into a new
         project and copy the affected rows back.
     - **(b) Supabase project lost**:
       1. Create a new project in `ca-central-1`.
       2. Decrypt the latest dump and restore roles, then schema, then data with `psql`.
       3. Run `supabase db push` for anything newer.
       4. Swap `SUPABASE_URL`, the publishable key and the service role key on the stack, then
          `mise run portainer_redeploy`.
       5. Sessions are invalidated (new JWT secret). Passwords still work (hashes are in
          `auth.users`). API tokens are app-hashed in `public`, so they survive. Push
          subscriptions survive.
     - **(c) BHS media region lost**:
       1. Point `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` and the keys at the backup bucket (with
          the restore user), redeploy, and accept up to 24 h of missing uploads.
       2. Later, `rclone copy` back to a new primary and switch again.
     - **(d) One object deleted by mistake**: not recoverable if the delete was deliberate (by
       design). Recoverable from the backup only if the delete happened outside the app.
     - **After any DB restore**: replay `registers/deletions/` (re-run the purge for each listed
       user and baby).
   - A "last tested" line with date and timings.
   - Self-hosted paragraph.
   - Files: `docs/guides/Backups and restore.md`, `docs/Le petit monde.md`,
     `docs/guides/Deploying.md`
7. **Install on the SaaS VPS and let it run 3 nights.**
   - Confirm 3 dumps and a media copy in the backup bucket, and green heartbeats.
   - Files: none (ops)
8. **Restore test, once before launch** (required to close `saas-pre-launch.md` #3):
   1. Supabase "restore to new project" from a daily backup, and separately restore the latest
      off-platform dump (decrypted with the offline key) into a second scratch project or a local
      `supabase start`.
   2. Run the app locally (`pnpm dev`) against the dump-restored project, with `STORAGE_BACKEND=s3`
      pointed at the **backup** bucket using a temporary read-only key.
   3. Sign in as a test account. Feed, photos, a video, the tracker and health all load.
   4. Record the timings in the doc, then delete the scratch projects and the temporary key.

   Files: `docs/guides/Backups and restore.md`

## Translations
- None.

## Design
No UI change.

## Risks and open questions
- **Irreversible / risky**:
  - The app's key can delete media in the backup bucket, so a leaked app key could erase media in
    both copies. Mitigations:
    - The key can't read the backup.
    - The policy excludes `db/*` and `registers/*` (if OVH supports prefix conditions, step 1), so
      DB dumps survive.
  - The off-platform dump is a full copy of every family's data, and encryption plus key custody
    are what protect it. Losing the `age` private key makes the dumps useless, so step 8 tests
    decryption.
- **The media RPO is 24 h.** A photo uploaded and lost in a BHS site failure the same day is gone
  from the SaaS. Moving the copy to hourly is a timer change, since OVH API calls are free.
- **Race**: an object copied by the nightly job just after the app deleted it becomes an orphan.
  The weekly report catches it, and cleanup is a documented manual `rclone delete --files-from`.
- **The One Zone IA 30-day minimum** means deleted objects are still billed for 30 days. That is a
  cost only; the data is gone.
- ~~Open question (2)~~: resolved 2026-12-07. If needed, use another Canadian provider.
- ~~Open question (3)~~: resolved 2026-12-07. There is no home backup today, so Phase 0 comes
  first.
- **Home weekly prune**: deletes on the home instance reach the backup within 7 days, not right
  away. That is acceptable for the family instance. The `--max-delete` cap turns a mass deletion
  into an alert, not a wipe.

## How to verify
- **Home (Phase 0)**:
  - 3 nightly runs leave `db/<date>/dump.tar.zst.age` and an up-to-date `storage/` in
    `lpm-home-backup`, and the heartbeat is green.
  - Delete a photo in the home app: it is gone from the backup after the next weekly prune.
  - Point the prune at an empty directory in a dry test: it aborts at `--max-delete` and alerts.
  - H4 restore test is recorded.
  - The home backup key can't read or delete outside `lpm-home-backup`.
- 3 consecutive nightly runs:
  - Each leaves `db/<date>/dump.tar.zst.age` in the backup bucket, and the nightly heartbeat is
    green.
  - The media object count in the backup equals the primary (`rclone size` on both).
- Break the DB URL in the env file: the heartbeat goes red and an alert arrives.
- In the app, delete a post with 2 photos. Within a minute, the 4 keys (photos + thumbnails) are
  gone from both buckets.
- Temporarily give the app a wrong backup key and delete a photo:
  - The user action succeeds, a Sentry error is raised, and the next weekly report lists the
    orphan.
  - Clean it with the documented command.
- `removePrefix(<test baby>)` on dev removes every key under that baby in both buckets and nothing
  under any other baby (a sibling baby's count is unchanged).
- **User without access**:
  - The app user's key can't `GetObject` in the backup bucket or touch `db/` (expect
    AccessDenied).
  - The backup-job key can't `DeleteObject` media in the backup bucket.
  - Neither bucket is publicly readable.
- Step 8 restore test is done and recorded in the doc with its date.
