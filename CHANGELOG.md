# Changelog

Every commit on `main`, newest first, grouped by date. Generated from `git log`.

## 2026-12-19

- `eccfb5a` feat(feed): add photos and videos when editing a post

## 2026-12-17

- `c39d8a6` docs(albums): document direct video uploads and poster fallback
- `042414e` fix(albums): show a placeholder and play badge for videos without a poster
- `b58738b` feat(albums): let admins add videos via add and create album modals
- `5fe9736` docs(i18n): mention photos and videos in albums description

## 2026-12-15

- `30e6f66` feat(recaps): stop sending the new recap notification

## 2026-12-11

- `8f38fe5` feat(albums): backfill circles of two widened story photos
- `ca05c52` feat(albums): backfill circles of story photos without story id in notifications
- `6f2db5a` fix(albums): skip taken-back and edited stories in story circle backfill
- `e5d97fe` feat(albums): backfill circles of expired story photos
- `f69ad90` fix(albums): treat expired story copies with circles as story photos

## 2026-12-10

- `8142464` docs(plans): add photo circle labels plan, implemented
- `8306ffe` docs(albums): document photo circle labels
- `c8a23a5` feat(albums): show which circles can see a photo to admins
- `73ff5f2` docs: update CHANGELOG.md for 8341fa2..a48a919
- `a48a919` docs(albums): document circle visibility of unsorted post/story photos
- `fe25639` feat(albums): show unsorted post and story photos to their circles
- `a3a670d` chore(db): regenerate database types for album_photos_circles
- `8341fa2` feat(db): snapshot post/story circles on unsorted album photos

## 2026-12-09

- `f8ee01c` docs(plans): add photo submissions plan
- `cd4d279` chore(db): regenerate database types after photo submissions migrations
- `ff43b74` docs(submissions): document receipts, folder budget and the insert policy
- `36cf214` fix(submissions): verify upload receipts and protect shared files
- `1faea99` feat(upload): sign receipts for submissions and budget the sender folder
- `f568a4e` fix(albums): label each pending tile with its position
- `1d6f22c` fix(submissions): revalidate albums on reject and tolerate cleanup failure on delete
- `72ed539` fix(db): require created_at and unique storage_path on photo_submissions
- `1fcc84e` docs(submissions): document photo submissions
- `ea9bb71` feat(admin): add photo review queue and hub card
- `a0cf59e` fix(albums): keep the send dialog open while files are sending
- `2100259` feat(albums): credit the sender of an approved photo
- `888862c` feat(albums): let members send photos and videos for review
- `5dbfb53` feat(notifications): notify admins of new submissions and senders of approvals
- `a75bdfa` feat(submissions): serve own submissions and export them for admins
- `b8f4738` feat(submissions): add photo submission server actions
- `b9e84d9` feat(upload): expose content hash and duplicates from the upload hook
- `8f08754` feat(upload): accept member submissions with hashing and duplicate detection
- `e707df4` refactor(upload): share size caps and taken-at validation, add submission limits
- `76c0b6c` feat(db): add photo submissions tables and approve function
- `4e48c97` feat(export)!: restrict data export to admins
- `5fe913a` docs(admin): document the admin hub
- `9449a53` feat(notifications): deep-link new-member push to admin members
- `f7fe492` feat(admin): replace admin page with hub
- `5f94256` feat(admin): add hub summary counts
- `d792d2b` feat(admin): add pages sub-page
- `2d219f6` feat(admin): add messages sub-page
- `48b201c` feat(admin): add invitations sub-page
- `9428c92` feat(admin): add circles sub-page
- `417e330` feat(admin): add members sub-page
- `c9812c7` feat(admin): add sub-page header and skeleton
- `304b2e3` feat(admin): add hub and sub-page translations
- `146070e` fix(admin): revalidate admin sub-routes
- `dce914a` feat(media): add download button to lightbox and story viewer

## 2026-12-08

- `5d2e5c0` docs(plan): mark feed visibility plan implemented
- `566780c` perf(feed): select only rendered post photo columns
- `c9c477a` perf(comments): select only display-name columns for user embeds
- `48dc0af` docs(plan): mark albums N+1 plan implemented
- `891a92d` docs(feed): note SQL-side visibility for paginated lists
- `14eba3a` fix(anecdotes): filter visibility in SQL before the page limit
- `0f47185` fix(feed): filter post visibility in SQL before the page limit
- `7f1109f` perf(albums): load album covers and counts in the list query
- `74b1d68` docs(plan): add plans for issues #9, #10, #14, #16
- `e9ebc29` refactor(logging): replace client console calls with Pino child loggers
- `b77b6f5` perf(calendar): check post activity beyond range with limit(1) queries
- `c4fde3e` refactor(types): derive device and anecdote shapes from database types

## 2026-12-07

- `a2102eb` chore(auth): log forgot-password honeypot hits
- `95c63ac` fix(auth): keep forgot password working with Turnstile on, require both keys
- `9e3cae3` feat(auth): add honeypot and Turnstile human check on invite signup
- `4cbe11b` docs(plan): add SaaS launch plans with Baptiste's decisions

## 2026-12-06

- `b8a0c7d` feat(recaps): remove the day-to-day tracker section
- `badb553` docs(plan): mark the contributor role implemented on dev, with deviations
- `73b0544` fix(ui): review polish for the contributor role
- `f5fcbcb` fix(access): require page access for contributor writes
- `0fa9648` docs: document the contributor role
- `84041f2` feat(roles): add the role rank helper
- `3233561` feat(admin): role picker, invite role choice and role badges
- `425775d` feat(ui): contributor controls on health and tracker, own entries only
- `5a96dce` feat(ui): show composers to contributors and edit controls on their own items
- `ed5ea82` fix(export): report the contributor role in the data export
- `6d3a02f` feat(calendar,anecdotes): let contributors add items and edit their own
- `08a7998` feat(invites): role on invitations, three-way role changes and seat checks
- `c1313f1` feat(tracker,health): contributors log entries and change only their own
- `b1ee226` feat(upload): allow contributors to upload their own post and story media
- `3cf97ae` feat(feed): let contributors post, run polls and stories, own items only
- `fb42cf5` feat(roles): add editor guards, contributor circle rule and the seat check
- `bc80875` fix(access): compare roles by rank instead of exact match
- `7965197` feat(roles): add the contributor role (enum, is_baby_editor, health policies, invitation role)
- `6feccec` docs(plan): mark the pediatrician PDF plan implemented with its deviations
- `0f5f1db` fix(report): count the rate limit after validation and bound the render time
- `ad251ae` feat(report): stop the period start at the birth date
- `cb84b93` fix(report): keep chart points within the report period
- `9668221` fix(health): translate the Letter paper option
- `91dbe7a` docs(health): document the pediatrician report
- `901a142` feat(health): add the pediatrician visit report dialog
- `aa355b3` feat(report): add the pediatrician PDF route and defaults action
- `765f846` feat(report): add the PDF document components
- `47391d5` feat(report): assemble the pediatrician report data and default period
- `fc14f5b` build(deps): add @react-pdf/renderer and DM Sans fonts for the pediatrician report
- `b44a8e5` feat(plan): add the pediatrician_pdf plan feature
- `cdb19ca` fix(tracker): read naturally for newborns in the typical ranges intro
- `f51e8c3` docs(tracker): update sleep window docs and plan status after review
- `e879e5c` fix(tracker): judge each range metric on its own logged days and keep exact age to health members
- `252ff03` docs(tracker): describe the sleep window, typical ranges and gestational age
- `553cb85` feat(tracker): add typical ranges to the analytics page
- `a6fc1b4` feat(tracker): compare logged days with the age ranges
- `19d061b` feat(tracker): show next nap and next feed estimates on the Suivi page
- `249f4f4` feat(tracker): add the server read for next nap and next feed estimates
- `bb427aa` feat(tracker): add the pure next nap and next feed forecast
- `a6cc3b4` feat(tracker): add age-based reference ranges and their sources
- `627010f` feat(health): add gestational age for corrected age
- `807aa42` feat(billing): add sleep window plan features and the care ranges flag
- `00d59f2` docs(plans): note data export review follow-ups
- `11a65d9` fix(export): never gate a member's own data on page access
- `001e800` fix(export): reset the rate-limited state on time and focus only after a request
- `afcfb55` fix(export): make a double click return the existing export link
- `7da674c` fix(export): always free the concurrency slot when generation fails
- `1763bda` docs(export): describe the data export and update the plans
- `dd07f69` feat(export): add the export request action and the settings card
- `70d445d` feat(export): stream the export zip from /api/export/[token]
- `ac0e5c3` feat(export): collect a user's account and per-baby data by role and page access
- `0947e72` refactor(storage): read objects through one fetchStorageObject helper
- `707828f` feat(export): add the data_exports table and the client-zip dependency
- `5f84d2e` docs(affiliate): note the empty-body 404 and buy-list rule for /go
- `dec2e72` refactor(affiliate): move item link and disclosure to shared components
- `c81232a` fix(inventory): show server invalid link errors inline and say http(s)://
- `2d30ba5` fix(affiliate): make the partner links label a real label for the switch
- `e1b8183` fix(affiliate): only let non-admins open /go links for items still on the buy list
- `08daa7c` chore(db): regenerate database types after affiliate links migration
- `4304d31` docs(affiliate): describe affiliate links and link them from the docs hub
- `7ff9769` feat(affiliate): add the per-family partner links opt-out
- `8422b79` fix(mcp): remove apostrophes that broke the tool descriptions
- `25f7571` feat(mcp): expose and accept the item shop link
- `d0eba00` feat(affiliate): add /go redirect, partner hrefs and disclosure
- `884f8f9` feat(inventory): add an optional shop link to items
- `bec5844` feat(affiliate): add item url, family opt-out and anonymous click counter
- `e29762e` feat(affiliate): add the affiliate links feature flag and env vars
- `8bd6997` docs(recaps): describe row-by-row recap insert and note review follow-ups
- `60ddad2` docs: document recap identity, birth date changes and plan deviations
- `2ba2709` perf(recaps): load list covers in one pass and fall back to the next recap on the feed
- `27a0676` fix(recaps): use thumbnails, translate tracker units and drop unused keys
- `55486e3` fix(recaps): key recaps by month or year and tidy notification recipients
- `4102bd0` refactor(albums): move ShareModal to shared components and use path aliases in recaps
- `68a3c21` docs: describe recaps and link them from the docs hub
- `2a855ec` feat(recaps): add recap pages, photo picker and share
- `071e49b` feat(albums): let the share modal take a description and a default label
- `2848d70` feat(recaps): add the recap card to the feed
- `1175000` feat(recaps): add recaps translations
- `7fd79e5` feat(recaps): build recap contents per viewer and add recap actions
- `0b812cf` feat(recaps): trigger recap generation from the feed and baby home
- `26c3edb` feat(recaps): generate due recaps lazily and notify members
- `0afbdb6` feat(recaps): add pure period and photo selection helpers
- `43f438f` feat(db): add baby_recaps table and new_recap notification type
- `3b05cf3` fix(upload): read EXIF date inside the sharp concurrency slot
- `45dada2` fix(on-this-day): fall back to the max look-back when no post or birth date
- `f2385fb` fix(on-this-day): respect the albums page access setting
- `fe759c9` docs: describe On this day and note plan-limits in the billing plan
- `8983fca` feat(feed): add the On this day full page with day navigation
- `0099291` fix(feed): render the On this day card outside the try block
- `a1a704b` feat(feed): add On this day card above the posts
- `bfc7458` feat(albums): store the EXIF capture date of album photos at upload
- `d92e4dc` feat(on-this-day): add visibility helper and getOnThisDay loader
- `afeb228` feat(on-this-day): add pure candidate date and free subset helpers
- `e22c8f0` docs(plans): add contributor, affiliate, export, sleep window and PDF plans
- `de365fa` feat(plans): add hasFeature plan gating stub, feature flags and UpgradeNote
- `dd0596d` feat(db): add on this day indexes and album photo taken_at column
- `47bcad4` docs(plans): add early conversion, On this day and recaps plans
- `22886c5` docs(plans): update SaaS costs with checked Canada prices and backup tier
- `8bc887f` docs(plans): host the SaaS in Canada first
- `91ca5c6` docs(plans): launch the SaaS on Cloudflare R2 from day one
- `25f3593` docs(plans): make MCP a paid SaaS feature, free when self-hosted
- `f572dba` docs(plans): fix SaaS fee maths and align roadmap with polish plan

## 2026-12-05

- `e4c97f0` fix(feed): keep media state when going back on the first story
- `b004e03` fix(feed): reset media state when navigating between stories
- `fc80fb9` fix(feed): stop a failed video from playing or advancing early
- `e4947f3` fix(feed): check for a pictureless video at loadeddata, not loadedmetadata
- `a5e4533` docs: describe story viewer loading, timing and expiry rules
- `96840cf` feat(feed): mark stories seen in the tray when the viewer closes
- `9e87263` perf(feed): preload only neighbouring images, not whole videos
- `2637bdd` perf(feed): update video progress without re-rendering the viewer
- `2b9cf04` feat(feed): loading and error states for story media
- `c5b00ba` fix(feed): start the photo timer once the photo has loaded and drive it from the progress bar
- `aaefaaf` fix(feed): cancel stale story view requests
- `336c6d4` fix(feed): make story navigation pure and resilient to refetch
- `08f1474` fix(stories): treat expired stories as not visible
- `5d3b44d` feat(feed): show photo stories for 8 seconds

## 2026-12-04

- `a6068c8` feat(feed): allow changing a story's duration from the edit modal

## 2026-11-30

- `21add38` docs(plans): record the zone label removal
- `c345f9f` docs: update CHANGELOG.md for b1ce094
- `b1ce094` refactor(tracker): drop the zone label from the log and now panel
- `3f6dd3f` docs: update CHANGELOG.md for 82fb54d
- `82fb54d` docs: note Montréal as home zone in comments, plans and tracker docs
- `ab4d9ab` docs: update CHANGELOG.md for f603c36 and 88a01f9
- `88a01f9` docs: document Montréal as the family time zone
- `f603c36` fix(tz)!: make Montréal the family time zone
- `4459656` style(offline): drop the unused catch binding
- `ebda11c` fix(offline): format snapshot and queued entries in their own zone
- `ee2d8be` fix(mcp): default get_digest zone to the baby's latest entry zone
- `c76966c` fix(tracker): fall back to the device zone when the browser lacks a stored zone
- `3c25544` fix(tracker): never let a stored unknown zone throw on server reads
- `5bbf2e0` fix(digest): drop unused tz param from trackerSection
- `09102a4` docs(tracker): document per-entry time zones
- `1b90ec3` feat(tracker): hint the zone on entries logged elsewhere
- `9da2422` feat(tracker): analytics by each entry's local day
- `efa281d` feat(tracker): show and bucket entries in their own zone
- `b229893` fix(tracker): edit entry times in the entry's own zone
- `6f817ef` style(offline): drop the unused catch binding
- `492321e` feat(tracker): send the device zone when logging
- `ea43283` feat(tracker): store the logging zone on new entries
- `16d946c` refactor(tracker): bucket day totals by each entry's zone
- `c4b648b` feat(tracker): add time_zone column to care_events

## 2026-11-26

- `00abfe0` fix(todo): refit checked rows when the Done section opens
- `8306bea` fix(todo): keep the chip strip mounted when switching lists
- `d2407df` fix(todo): scroll only the chip strip to the active list
- `bfd3d40` docs(todo): add the live sync plan
- `699ca76` docs(realtime): fix the todo table cross-reference
- `3bb78ae` fix(db): quote the publication statement the plain way in the todo realtime migration
- `368a198` fix(todo): do not re-apply a stale remote list name over a local rename
- `1c09549` fix(todo): clear grace timers on unmount and keep focus when a focused checkbox row is removed remotely
- `d887f93` fix(todo): re-create a row whose save found it deleted elsewhere
- `85d266d` docs(todo): live sync between devices
- `25d0705` feat(todo): tell the user when the open list was deleted elsewhere
- `c94fa6d` fix(todo): keep the list title editor across remote renames
- `b9211b9` feat(todo): merge remote changes into the open list
- `4439869` feat(todo): live refresh of the lists index
- `be58f11` fix(todo): append new items when the anchor item is gone
- `6192b4f` feat(realtime): admin-only todo bindings in the relay
- `46c4ac9` feat(db): publish todo tables to realtime
- `5c3a5a2` docs(todo): mark to-do lists plan implemented
- `2e36bcb` fix(todo): focus index heading after delete, only refocus title after key rename
- `761f508` fix(todo): clear-done matches server and sink focus skips blank rows
- `5f55a98` fix(todo): total order and logged de-dup for default lists
- `2da5cdb` fix(todo): list header and name dialog focus and reset handling
- `e51fb5b` fix(todo): fix lint dependency in checklist sink settle
- `49d3d18` fix(todo): keep focus when a checked item sinks and tighten checklist edge cases
- `81dd21c` fix(todo): ICU plurals for clear-done strings and French empty hint
- `e3d4bc2` fix(todo): validate item ids, handle position lookup error, stable ordering
- `de5a776` fix(todo): keep digest and MCP list reads from creating rows
- `a4f5272` docs(todo): lists and Notes-style editor
- `f37c267` feat(mcp): list-aware todo tools and digest
- `6e00241` feat(todo): multiple lists
- `a20c710` feat(todo): sink checked items into a Done section
- `91ce130` feat(todo): inline checklist editor
- `fa39a39` feat(todo): list-aware server actions
- `e074756` refactor(todo): list-aware core
- `414b25f` feat(db): add todo_lists and list/done_at on todo_items
- `723ad08` docs(todo): plan Notes-style multiple to-do lists and later follow-ups

## 2026-11-22

- `5222696` docs: update offline tracker for replay hardening and server-stamped online times
- `eb7a056` fix(auth): tell the user when logout fails
- `e481a83` fix(tracker): queue taps on any server-action failure and send plain online times
- `9643d19` fix(tracker): leave the offline page by navigating to the tracker
- `97be561` fix(tracker): harden offline replay against lost stops and poison ops
- `b2ca6c1` docs: document offline tracker logging
- `9e3bb73` feat(auth): clear offline data on logout
- `2cba90b` feat(tracker): capture offline state and drain from the tracker
- `0064a20` feat(tracker): build the offline quick-log page
- `9c4bf09` feat(tracker): add the offline queue

## 2026-11-19

- `7fd8761` fix(tracker): render live durations in Now panel rich messages
- `33439c6` feat(tracker): show live elapsed time on running timer start line
- `7f9c77a` feat(tracker): show time since last sleep and feed on Now tiles
- `a07f608` docs(plans): add pumping-and-reflux plan, marked implemented
- `7aa8ed0` chore(types): regenerate database types after pumping/reflux migrations
- `4f2c4ed` docs(tracker): document pumping and reflux
- `eea649e` feat(tracker): pumping and reflux analytics sections
- `a9031c8` feat(mcp): pumping and reflux tracker entries
- `c6d1de5` fix(tracker): keep pumping and reflux out of sleep and feed analytics
- `23572eb` feat(tracker): pumping and reflux day summary tiles
- `1bfb9b1` feat(tracker): quick log for pumping and reflux
- `990ce54` feat(tracker): pumping and reflux in the entry modal and day log
- `cf73b01` feat(tracker): persist and read pumping and reflux fields
- `c8664cd` feat(tracker): kind config and validation for pumping and reflux
- `ec52b88` feat(tracker): add pumping and reflux kinds to care_events

## 2026-11-17

- `e362f5f` docs(plans): add circle-hierarchy plan
- `742689e` docs(circles): note the multi-row delete caveat of the re-parent trigger
- `33d654d` feat(circles): show audience counts and empty-circle warning in feed and calendar pickers
- `fe01144` fix(admin): translate circle errors, show names in selects, use plain nested lists instead of tree roles
- `765113d` fix(circles): return hierarchy errors as data, restrict member moves to one tree, harden triggers and notifications
- `6e6b281` docs(circles): document circle hierarchy and one-circle-per-tree rule
- `25c4c51` feat(mcp): expose circle hierarchy in list_circles
- `3382c0a` refactor(ui): shared hierarchical circle picker
- `3fbe9b3` feat(admin): manage circle hierarchy (tree, move, sub-circles, inherited members)
- `9adac9a` feat(circles): allow nesting, moving circles and moving members within a tree
- `26a292f` feat(circles): resolve visibility through ancestor and descendant circles
- `0b99bc7` feat(db): circle hierarchy constraints, one-circle-per-tree triggers and recursive visibility helper
- `49e3003` feat(circles): add circle tree helpers

## 2026-11-10

- `9b4f0ed` fix(ui): make Button touch sizing a min-height floor so custom heights survive
- `c60fe7e` docs(plans): mark story-create-resilience implemented
- `a46232a` docs(stories): describe the retry sync and drop the removed published guard
- `0cca8d6` fix(stories): lock the file once createStory was sent and drop the dead published guard
- `7c1bf0d` fix(stories): sync caption and circles when resuming createStory
- `4043d74` fix(storage): detect an existing copy target by status code
- `1349231` feat(stories): resume createStory on retry and split out publishStory
- `4844fb9` refactor(actions): make Photos-page mirrors best-effort

## 2026-11-09

- `fdb17e3` docs(digest): correct canUse comment on page-check errors
- `f5896eb` fix(sw): forward auth, api and share navigations without timeout or fallback
- `3d6fe97` fix(push): stop the subscribe spinner when the service worker never becomes ready
- `02ec343` fix(tracker): compare Origin the way Next does in the sync route
- `3e74959` fix(access): throw a retryable error when an access query fails
- `e9e83b0` fix(pwa): never wrap /auth and /api navigations in the offline fallback
- `0cfbf07` feat(pwa): serve a static fallback when the server is unreachable
- `afaed69` fix(auth): answer 503 instead of redirecting to login when auth is unreachable
- `fdb8bd9` feat(tracker): add the authenticated offline sync route
- `d6a1e0b` feat(tracker): accept client ids and stop times in the care cores
- `a029cd0` docs(realtime): describe reconnect and foreground resync
- `8e0adfa` fix(tracker): tell the user when a timer was already stopped elsewhere
- `48ef968` fix(tracker): refresh when the app returns to the foreground or reconnects
- `28d9d8c` fix(realtime): let consumers resync after the stream reconnects

## 2026-11-08

- `97c94ee` chore(db): regenerate types after diaper migrations
- `3db60a7` fix(tracker): comparison note with diaper trend and comma typos
- `0f6b9e8` fix(tracker): diaper copy, plurals and last-change rich text
- `a6d0a3a` fix(tracker): snapshot diaper details target and tidy strip focus
- `b97791d` docs: document diaper changes in the tracker
- `8882827` feat(mcp): log and report diaper changes
- `6b3f098` feat(tracker): diaper section, tile and history marks in analytics
- `69aede9` feat(tracker): count diapers in analytics without touching sleep and feed days
- `ce3cb43` feat(tracker): diapers tile in the day summary
- `ccd09ac` feat(tracker): one-tap diaper logging and time since last change
- `fc30e66` feat(tracker): diaper fields in the entry modal and day log
- `c7dfbed` feat(tracker): read and write diaper fields in care core
- `61b9b45` feat(tracker): add diaper kind, migrations and validation
- `44ae830` docs(plans): mark tracker analytics implemented
- `39eaf9d` refactor(tracker): share zonedDayBounds between analytics and the day page
- `1abbb3f` fix(tracker): stop announcing chart selection twice
- `65ba665` fix(tracker): keep focus on chart prev/next buttons at the ends
- `c72136f` fix(tracker): compute a real median for weekly feed intervals
- `bf2cbe6` fix(tracker): avoid fractional plurals in weekly analytics readouts
- `de333c1` docs(tracker): document analytics
- `f157c8e` feat(tracker): add 24h history timeline
- `4b36d3b` feat(tracker): add sleep and feed charts
- `7ffd7ea` feat(tracker): add analytics page with range selector
- `a91bf3a` feat(tracker): add analytics chart builders
- `6144dfd` feat(tracker): compute sleep and feed analytics
- `2e7c2c8` feat(tracker): add range fetch for analytics

## 2026-11-07

- `32ad235` docs(notifications): document baby-name prefix and per-baby tag
- `9d5f922` feat(notifications): prefix baby name for members of several babies
- `1ee64e6` fix(notifications): tag pushes per baby so they don't replace each other
- `e7c3d87` docs: split project docs into linked architecture, feature and guide notes

## 2026-11-06

- `742dcff` docs(plans): rewrite SaaS polish plan and dedupe with pre-launch

## 2026-11-04

- `2d7cdb2` docs(plans): add SaaS pre-launch blockers and hardening plan
- `c894b27` fix(logging): replace console.error with pino logger in server actions

## 2026-10-31

- `6b918e2` fix(health): hide the due window on missed vaccine doses
- `1b98c5e` refactor(health): use the generated baby_sex enum type
- `25c022e` fix(health): log only the code and message of database errors
- `fed8942` fix(health): allow saving the profile without a birth date and focus the missing sex field
- `924bfbb` fix(health): keep row content in the accessible name of edit buttons
- `c7716b8` fix(health): type the next dose after the highest-dose lookup
- `a3cd0d2` fix(health): assign the next vaccine dose from the highest recorded dose
- `ddf2e24` fix(health): add a non-alerting missed state for expired vaccine doses
- `5368584` docs(plans): mark health implemented
- `f7a305d` feat(mcp): add health tools
- `11c6c5c` feat(health): vaccinations log and upcoming schedule
- `7651d46` feat(health): WHO growth chart
- `72e5f9e` feat(health): growth measurements log
- `db78d7d` feat(health): birth date, sex and vaccine schedule profile form
- `58575fe` refactor(tracker): share use_online and tz_cookie for the health page
- `4e3d972` feat(health): register health page
- `5c27915` feat(health): add health server actions
- `4160fbf` feat(health): add health validation and server cores
- `fc2fc0d` chore(db): regenerate types for health tables
- `52146a1` feat(health): key vaccine schedules by id and add the Quebec schedule
- `02f4625` feat(db): add vaccine schedule choice to health profiles
- `c50eaf9` feat(health): add French vaccine schedule and status helpers
- `b0c91fa` feat(health): add WHO growth reference data and LMS helpers
- `1f4c5e9` feat(db): create health tables with RLS

## 2026-10-30

- `e44e56f` feat(home): move tracker to second place on baby home page

## 2026-10-28

- `5dcc5fd` fix(oauth): log why token requests fail without logging values
- `5ba74dd` fix(oauth): log token endpoint rejections and issuance

## 2026-10-27

- `760b539` fix(oauth): raise consent action query cap to fit long state
- `9c73b94` fix(oauth): allow long state values on authorize
- `7a80378` fix(oauth): log why authorize requests are rejected
- `9621461` fix(oauth): log which redirect uris were dropped
- `4453fe2` fix(oauth): ignore extra requested scopes on authorize
- `9ca5c0d` fix(oauth): accept up to 10 redirect uris and drop disallowed ones
- `a7904a8` fix(oauth): log rejected client registrations
- `9d4deb2` fix(oauth): hide loopback host on authorize error link
- `85231a9` chore(i18n): remove unused oauth server error keys
- `78d2dd9` docs(oauth): note refresh reuse detection covers one rotation
- `cc9cd8e` fix(oauth): advertise revocation endpoint auth methods
- `16ee9de` fix(oauth): cap request body reads at 8 KB
- `639805a` fix(rate-limit): block at max failures instead of max plus one
- `903c9f7` fix(oauth): stop auto-redirecting on authorize errors
- `fa6e92e` docs(mcp): document oauth connection for claude.ai and gemini cli
- `972d76b` feat(settings): list and disconnect oauth connections
- `5f978da` feat(oauth): token and revocation endpoints
- `931b67e` feat(oauth): add authorize consent page and approve/deny actions
- `ab87fe1` feat(oauth): add dynamic client registration endpoint
- `d3852d8` feat(mcp): advertise oauth protected resource metadata
- `f09ff53` feat(oauth): add oauth helpers for clients, grants and pkce
- `0dbf531` feat(db): add oauth clients and grants
- `54afbab` fix(auth): keep query string in login redirect
- `7bfdeaf` docs(digest): clarify omitted vs failed and that tracker now-state ignores date
- `9b47c99` docs(plans): mark mcp-expansion implemented and move to done
- `219a65f` docs: tidy digest README list and changelog spacing
- `0e21588` docs(readme): add digest tool to the MCP tool list
- `7e708d8` feat(mcp): add get_digest tool
- `f484905` feat(digest): add read-only digest core
- `ee5fb4b` refactor(anecdotes): share CURSOR_RE between core and MCP tool
- `4fbf7bf` fix(mcp): page list_anecdotes with a real cursor
- `af24ff3` feat(mcp): add anecdote tools
- `da5eb32` feat(anecdotes): add client-agnostic anecdotes core
- `85f7077` docs(readme): add anecdote tools to the MCP tool list
- `c6058d5` fix(inventory): log unexpected errors in getInventoryItems
- `e159464` docs(readme): add inventory tools to the MCP tool list
- `ec42a89` feat(mcp): add inventory tools
- `73abc60` feat(inventory): add list and partial quantity update cores
- `80ce626` fix(mcp): default life_stage milestoneType to other like the web
- `e38d545` fix(mcp): default list_events from to 30 days before when only to is given
- `5efd216` fix(calendar): don't log expected access denials as errors in getEvents
- `cce4e9a` docs(readme): list_circles needs no calendar page
- `5b959ac` docs(readme): add calendar tools to the MCP tool list
- `7303872` feat(mcp): add calendar tools
- `8b5624d` feat(calendar): add client-agnostic events core
- `8855b7b` chore(mcp): mark non-destructive write tools with destructiveHint false
- `c65cb2f` fix(buy-list): refresh after failed adjust, surface list errors over MCP, reject owned >= target
- `b2cdc36` docs(readme): add buy list tools to the MCP tool list
- `016d91e` feat(mcp): add buy list tools
- `1bf4fe8` refactor(inventory): move buy list and item actions into inventory-core
- `b1172d9` fix(care-time): cap offset date-times at +14:00 total minutes
- `44e9c9a` docs(readme): add tracker tools to the MCP tool list
- `4c2f128` feat(mcp): surface tracker validation errors as translated tool errors
- `4065ecc` feat(mcp): add tracker tools
- `9c2fc5b` refactor(tracker): turn care event actions into wrappers over care-core
- `0f7c0d2` refactor(tracker): share day totals computation via computeDayTotals
- `0ae9b90` feat(care): add client-agnostic tracker core
- `fdef641` fix(care-time): reject impossible offset date-times and reuse isValidDay
- `1ad251e` docs(readme): update MCP tool list
- `3c01487` feat(mcp): list all memberships with access level and areas in list_babies
- `601e400` feat(mcp): block todo tools when the todo page is disabled
- `9c91480` refactor(mcp): split tools into per-area modules with shared helpers
- `96cfc94` feat(care-time): add strict time zone validation and zoned date-time parsing
- `dd37b23` refactor(access): add client-agnostic member-access helpers
- `56d79db` docs(plans): approve MCP expansion plan with recorded decisions
- `bacfd8e` docs(plans): record todo MCP server as implemented
- `9dbd65b` feat(settings): show MCP server URL when a token is created
- `97ca1dd` fix(settings): hide token create form for users who admin no baby
- `09858ae` refactor(ui): move ChoiceGroup to shared components
- `d1998f8` fix(settings): accessible expiry radio group and reliable focus return
- `61ebb36` fix(mcp): answer 503 on token lookup errors without counting them
- `1a60baa` fix(api-tokens): require baby admin to create and validate revoke id
- `38e4ea6` fix(mcp): log babyId in tool calls
- `ba5fbf4` fix(mcp): disable subscriptions stream
- `bdae362` chore(types): regenerate database types after api_tokens migration
- `0f8e989` docs(mcp): document connecting an MCP client
- `27f1342` feat(settings): add connected apps card to manage API tokens
- `b3a7dc0` feat(mcp): add bearer-authenticated /api/mcp endpoint with todo tools
- `209867f` feat(mcp): add API token helpers and server actions
- `576f9d4` feat(db): add api_tokens table with revoke-on-admin-loss triggers
- `53aa05f` refactor(todo): extract shared todo core with explicit user id

## 2026-10-24

- `441f73a` docs(plans): record bottom nav overflow as implemented
- `7294ed3` fix(nav): restore relative on nav tabs and keep active menu item highlighted
- `2dfe33c` feat(nav): cap mobile bottom bar at 4 tabs plus a More menu
- `bb9a4d3` docs(nav): point NavPage icon note at bottom_nav
- `5eaf9eb` feat(nav): add splitNavPages helper for bottom bar overflow
- `a80964a` docs(plans): record security hardening fixes
- `3127338` docs(plans): record security auth and sharing fixes
- `b29fcfa` fix(auth): require the current password to change it from settings
- `f940f96` feat(admin): show invitation status and allow revoking
- `aab2d95` fix(invite): make invitation links single-use and clamp their lifetime
- `c93ce65` feat(db): track invitation use and revocation

## 2026-10-23

- `d7fed25` fix(logging): redact top-level auth headers
- `3a79b81` fix(upload): report oversized images as too large
- `72c8c26` fix(anecdotes): send the converted content type on photo attach
- `96be1f5` fix(bug-reports): strip token query parameters from stored page urls
- `aa43eaa` fix(share): queue share strips instead of failing fast
- `8710fd3` fix(share): strip originals served for thumbnail requests
- `584cfa1` fix(logging): redact personal fields and stop logging nicknames
- `85868b6` fix(footer): hide changelog when signed out; move dev origins to env
- `bc4ccaa` fix(upload): sniff video signatures, force upsert=false, allowlist paths, generic errors
- `fd01f8a` fix(realtime): strip inventory and membership payloads and recycle streams every 5 minutes
- `e4be9aa` fix(posts): validate getPosts cursor timestamps and clamp limit
- `88c4295` fix(bug-reports): store and link page_url as a same-origin path only
- `b7a2a0a` feat(security): add security headers and a baseline CSP
- `4958adf` fix(cache): evict expired entries and cap TTL cache size
- `69a8511` fix(validation): enforce MIME allowlist on stored media types
- `5585cf1` fix(validation): bound profile, nickname, quiet hours and bug report fields
- `8a65fc7` fix(validation): bound pronostic questions
- `d542bee` fix(validation): bound event, anecdote and circle text
- `9aa6c3e` fix(todo,inventory): build insert and update payloads from picked fields
- `9b90c1f` fix(upload): strip image metadata on upload and on share links
- `60645b8` fix(vitals): disable in production by default and cap the body
- `8a4b4de` fix(storage): enforce circle visibility on the media proxy
- `7688fe1` fix(auth): fail reset when SITE_URL is unset
- `6e46919` fix(auth): count password maximum in bytes
- `a372800` fix(auth): make session cookies HttpOnly, Secure and 30-day
- `b8c2ee8` feat(auth): throttle login and password reset attempts
- `629f9a2` fix(auth): require 10-character passwords
- `9c090e1` fix(vitals): never send or log share tokens in web vitals or bug reports
- `b8224b0` fix(email): escape all template values in emails
- `d8a9fc3` fix(auth): build password reset redirect from SITE_URL
- `2651814` fix(auth): restrict auth/confirm redirects to same-site paths
- `bda5c26` docs(plans): record security access control fixes
- `3cd7a97` fix(security): check membership in getPageSettings and before pruning stories
- `b243174` fix(security): scope addUserToCircle to the admin's baby
- `8c96499` fix(security): scope event and anecdote circle links to their baby
- `cb1639b` fix(security): gate the admin page on admin access
- `a21c648` fix(security): require baby membership in circle reads
- `f32a2cc` fix(security): require baby membership in getUsers and getBaby
- `436ab99` ci: restrict default token and pin actions to commit SHAs
- `f62b72c` build(docker): pin node and cloudflared images by digest
- `812a4d4` build(docker): exclude mise config and .claude from build context
- `ba5f019` build(deps): move shadcn to devDependencies
- `6a2e2eb` fix(deps): upgrade next to 16.4.2 and sharp to 0.35.5
- `a1069b4` fix(security): disable next/image optimizer
- `3b48d1f` fix(security): validate bug report screenshot paths before download
- `f2ea4e9` fix(db): revoke default table-wide grants on share tables
- `4a01b13` docs(plans): move baby-tracker plan to done
- `eec26dc` fix(tracker): freeze ongoing flag when the edit modal opens
- `451e5e1` fix(i18n): use Tète depuis for the running feed title in French
- `6ea120a` fix(tracker): enlarge edit-start and now buttons for touch
- `086c6c1` fix(tracker): return action results instead of throwing, keep running end time, default bottle time server-side
- `c584c06` fix(tracker): announce the disabled next-day control with a real disabled button
- `95daf9b` fix(db): revoke default table-wide grants on care_events
- `b424fc7` docs(plans): mark baby-tracker implemented
- `33a4d6c` feat(tracker): live-refresh tracker across devices
- `dcf3633` feat(tracker): add manual add, edit and delete of entries
- `cfa2ff0` feat(tracker): add now panel with sleep and feed quick actions
- `6cbeb76` feat(tracker): show day log, summary and day navigation
- `3c5a6ac` feat(tracker): add care event server actions
- `015a1ae` feat(tracker): add care time and kind helpers
- `e790631` feat(tracker): register tracker page
- `011093c` refactor(pages): extract hasPageAccess from assertPageAccess
- `e67d601` chore(types): regenerate Supabase types for care_events
- `a68ec14` fix(db): restrict care_events update columns and updated_by
- `0ccd156` feat(db): create care_events table with RLS
- `b706877` docs(plans): approve baby-tracker with device timezone decision
- `a5b8e83` feat(agents): add security subagent for audits and change reviews

## 2026-10-17

- `3f281a4` fix(share): compute last access per share
- `1d9eab9` fix(db): revoke anon privileges on the new share tables
- `eff5434` fix(share): log a hashed share id prefix instead of the raw row id
- `279a91f` fix(share): give link-preview bots no photos on share pages and images
- `6340737` docs(rls): note album_shares now has baby_id and the new share tables have RLS
- `e124218` feat(share): note visit recording on the public share page
- `75955fd` feat(albums): show share links and their access log
- `96ffe1f` feat(albums): select several photos to share as one link
- `940bcec` feat(albums): share an album or a single photo with a one-time link
- `2745791` feat(share): add single-use links consumed atomically on first human open
- `dbf9f43` feat(share): add generic share actions with access stats
- `4c9a3b0` feat(share): record each visit to a share link
- `f27cb0b` feat(share): serve photo selections from a single /share/[token] page
- `97dd4e5` refactor(share): resolve share links by token hash
- `3a7854b` feat(db): add share kinds, hashed tokens and access log tables
- `4a77d21` fix(share): let signed-out visitors open album share links

## 2026-10-07

- `61bf0a5` fix(lightbox): keep the loading thumbnail tappable and zoomable
- `680372e` perf(lightbox): show the cached thumbnail while the original loads
- `7fa38be` perf(cache): share in-flight loads in the TTL cache
- `aecf46e` docs(plans): mark albums review fixes implemented
- `e81437c` fix(albums): make createAlbum safe to retry after a partial failure
- `cfcb7ff` fix(albums): add an Add photos action to the empty album state
- `350739c` fix(i18n): move share link keys back into albums.share and restore invitations.expiresOn
- `f1756f1` fix(i18n): add a zero case to album photo counts
- `0001a20` fix(albums): match loading skeletons and add an album error boundary
- `1df89c9` fix(albums): label album form fields and fix the photo info modal
- `433a81b` feat(albums): move album edit/delete into a More menu
- `665e51c` feat(albums): accessible tabs, responsive header and empty-state actions
- `33c20bd` fix(a11y): make album photo tiles and info buttons usable on touch and keyboard
- `67fb794` fix(albums): keep share links usable when the clipboard fails
- `74e9258` fix(albums): make album uploads retry-safe and report partial failures
- `e0b4818` perf(albums): fetch move-target albums only for admins
- `5468376` fix(share): trim the public album payload and harden the share route
- `9cef3d2` fix(albums): delete DB rows before storage and diff album circles
- `a89e74c` fix(albums): validate share duration on the server
- `717f60e` fix(albums): validate album action inputs on the server
- `3d9f417` fix(albums): scope album actions to the caller's baby
- `526aa0f` docs(claude): add response style rules
- `c30ed5c` chore(agents): run planner/reviewer on opus, designer/builder on sonnet
- `c8feec7` refactor(notifications): read other users' devices with the service role
- `4f1e2e8` refactor(albums): resolve share links with the service role
- `62df30e` refactor(auth): read and redeem invitations with the service role
- `ce1090c` docs(plans): approve RLS plan with recorded decisions
- `ebc2b0b` docs(plans): mark feed cleanup implemented
- `86a4631` feat(feed): tap a reaction pill to react
- `e43f2ea` docs(plans): add feed cleanup plan
- `ac1efe3` fix(i18n): use non-breaking spaces inside French guillemets
- `33acd41` fix(notifications): translate the test-push title
- `3c8b0df` fix(a11y): use useId for the post and story form field ids
- `8e19ea7` fix(feed): format comment times in a hydration-safe time zone
- `12a070f` fix(feed): resync the post reaction picker and catch refetch failures
- `1345096` fix(ui): disable the Dropzone while uploading everywhere and drop it from the tab order
- `44010e1` fix(feed): make createPoll retry-safe after a lost response
- `d8137f5` fix(feed): make createPost retry-safe after a lost response
- `9ddc8b6` fix(security): validate bug report screenshots
- `03dc94d` fix(security): reject unsafe filenames in attach actions
- `1b8c38d` build: add server-only and mark server modules
- `b7e61df` fix(security): drop "use server" from the Supabase server client

## 2026-10-06

- `a6b258d` docs(plans): mark journal UI polish implemented
- `d35c179` fix(ui): show the bottom nav again when the keyboard closes with a field focused
- `4ca5e6b` fix(feed): only roll back a reaction when saving it fails
- `9beb137` fix(feed): reset story reaction state when the story changes
- `06d7df9` fix(feed): keep the story viewer open on Escape while naming a highlight
- `6ffc781` fix(ui): reattach lightbox pinch and pan after the dialog portal mounts
- `6020c47` refactor(feed): copy cleanup and unused keys
- `ec4ec48` feat(feed): card-shaped skeleton, richer empty state and reduced motion
- `261789d` feat(feed): optimistic reactions and visible errors across the feed
- `c4239f1` fix(feed): associate create form labels with their controls
- `46ff001` fix(feed): associate edit form labels and reuse the post's poll
- `83cc2ec` feat(feed): collapse comment threads and hide the bottom nav while typing
- `b7f0b57` feat(feed): replace post admin icons with an actions menu
- `cdbffb9` feat(feed): accessible media tiles, 4-tile grid and post articles
- `b14ae88` refactor(ui): build the story viewer and photo lightbox on Base UI Dialog
- `2d30b4f` feat(feed): story viewer pause, mute and tap-to-play controls
- `e4d0e76` docs(plans): add journal UI polish plan
- `85b3c3d` docs(plans): mark feed follow-ups implemented
- `a44f515` fix(feed): make the whole 0-vote poll row vote
- `ed38b5e` fix(feed): disable the dropzone while a post or story is publishing
- `f7f1e5a` fix(feed): keep publishPost from failing after the push when email fails
- `bf215f5` fix(feed): roll back partial post and poll creates so retries work
- `41cf3f5` fix(security): stop exposing notifyUsers as a server action
- `06ed1b6` fix(security): move post and story photo library helpers out of server actions
- `47dbb69` fix(security): stop exposing storage helpers as server actions
- `d663620` docs(plans): add feed follow-ups plan
- `6597267` docs(plans): mark journal review fixes implemented
- `bf15e0b` chore(types): regenerate database types for poll vote composite FK
- `2c16c91` fix(feed): stop story nav buttons from triggering tap zones
- `e057641` fix(feed): story viewer targets groups by key and pauses during highlight picker
- `9e68f6b` feat(ui): non-dismissible modal and upload progress while publishing
- `bc21cdb` fix(feed): publish post notifications after photos and poll are attached
- `4252003` fix(feed): validate reactions, comments and text lengths server-side
- `cf05d0a` fix(feed): verify ownership in post, story and highlight mutations
- `f9e1eba` fix(db): enforce poll vote option belongs to poll
- `5180513` fix(feed): verify poll ownership and option membership
- `d00e8d2` fix(feed): verify post/comment ownership in comment and reaction actions
- `06eab44` fix(feed): require admin and post ownership for post views and stats
- `969191b` refactor(feed): move batch interaction loaders out of server-action files
- `089c9e5` feat(feed): add feed access helpers
- `61b1018` fix(feed): split poll option row into vote button and voters trigger
- `31d6327` fix(feed): attach reactions and viewed to highlight stories
- `db3d95b` fix(security): stop exposing access helpers as server actions
- `e715838` docs(plans): approve journal review fixes plan with recorded decisions
- `81849c5` docs(claude): add working-with-agents workflow rules
- `09cfd55` docs(plans): note the revised pronostic scoring rules
- `014c5a6` fix(guess): prefill Change answer with the scored day in any timezone
- `febb3e8` feat(guess): score choice pronostics 1 point and keep a full podium after ties
- `8c4f3dd` fix(guess): show date pronostics as the calendar day that was scored
- `fb939f0` docs: document the db_push TLS failure and the --debug workaround
- `fb3412a` docs: document that CI builds the image on every push to main
- `8d4f3c1` docs(plans): mark guess validation and leaderboard plan as implemented
- `1c0dc18` fix(db): restore applied guess resolution migration and drop its duplicate columns
- `d7f9600` fix(guess): cap free-text pronostic answers at 500 characters
- `103b9df` fix(guess): keep the funny toggle's accessible label stable
- `dde08da` fix(guess): report a missing pronostic when re-opening matches nothing
- `73a25ef` fix(guess): keep verdict and funny flags out of the member's own guess data
- `9250a7d` fix(guess): ignore spacing, hyphens and apostrophes when matching text answers
- `a2827ce` fix(guess): compare pronostic distances in days, rounded numbers and wrapped times
- `693a97e` feat(guess): show pronostic result on the member's own card
- `414e3da` feat(guess): add pronostics leaderboard page
- `a8c78eb` feat(guess): let admins resolve pronostics and flag funny answers
- `0ab8a38` refactor(guess): share pronostic answer formatting
- `7b12b4e` feat(guess): add leaderboard data action
- `b45d1fa` fix(guess): block guesses on closed pronostics and restrict all-guesses read to admins
- `391690a` feat(guess): add admin actions to resolve pronostics and flag guesses
- `f681017` feat(guess): add pronostic scoring helpers
- `021369c` feat(guess): add results and funny columns to guesses
- `b6fdf20` feat(deploy): add mise portainer_redeploy task to re-pull and recreate the stack
- `25ac22d` chore(agents): add planner, designer, builder and reviewer subagents

## 2026-09-28

- `b5224c8` feat(feed): show poll votes per option in the post stats modal
- `76a3149` fix(feed): surface failed post uploads instead of silently dropping them
- `f053484` fix(upload): generate thumbnails with sharp so 48-50MP photos get one

## 2026-09-25

- `d491e88` fix(stories): stop story tray thumbnails flickering on scroll back up
- `ec963ec` Add todo page plan, marked implemented
- `4c368ef` Add admin-only todo page
- `7cc02b7` Add todo list, checkbox, modal and row actions
- `8cd555a` Register admin-only todo page and translations
- `e643e1f` Add todo server actions
- `9e78204` Add todo_items table

## 2026-09-22

- `c01cef7` Hide bottom bar on the baby hub page
- `f22edd3` Stop set-state-in-effect errors and lint config leak from stale worktree
- `2abe3a9` Prevent iOS Safari auto-zoom on all text inputs
- `54f02ba` Add story edit modal for caption, group, and circles
- `a965226` Add updateStory action for caption, group, and circles
- `f30a4f3` Notify newly-visible users when an edit adds a circle to a post
- `9264fb8` Add laughing emoji to reaction picker
- `7fc3ed9` Resync story tray and post list state after pull-to-refresh

## 2026-09-21

- `7ae59e0` Tighten the gap above the story tray
- `4ee2c49` Stop the stale story frame flashing on transition
- `0926e85` Preload the next/previous story's media
- `e09f5dc` Stop closing a story from opening a feed photo underneath
- `df7dd5f` Add per-page loading skeletons
- `06cd153` Drop per-page headers duplicated on the baby landing page
- `1cb97a9` Add bottom navigation bar for mobile
- `3e5f1aa` Move the ambient background glow to a single global instance
- `e9e13ab` Add fallback link to the recovery email
- `89ed980` Serve email templates without a session
- `85f0514` Lazy-load and size story tray thumbnails
- `279de02` Stop awaiting the expired-story sweep on feed load

## 2026-09-20

- `d458891` Close the photo lightbox when clicking outside the photo
- `d678830` Deep-link story notifications to the specific story

## 2026-09-19

- `b5e2e82` Dialog semantics and focus handling for viewers
- `be404d1` Move the 16 hand-rolled modals onto a shared Dialog-based Modal
- `95969e9` Add a Light/Dark/System theme selector in settings
- `7627a98` Translate version footer, password toggle, invite placeholder and SW fallback
- `d1125a3` Add autocomplete hints and announce auth messages
- `ed57c0f` Reserve space and placeholders for remaining images
- `d559d74` Raise 9-11px text to the 12px type scale floor
- `bfbd242` Give raw icon-only buttons a 44px touch target
- `7bbd484` Enlarge Button touch targets on touch screens
- `6bbaf1b` Correct main padding-top to match actual fixed header height
- `608ef8e` Enforce accessible names on buttons with jsx-a11y
- `ffe60b3` Add accessible names to icon-only buttons
- `c4c0e59` Replace native alert()/confirm() with toasts and a shared confirm dialog
- `abbf46e` Add loading, error and not-found boundaries
- `fade172` Drop unused Geist Sans and Geist Mono
- `e8f54af` Re-enable pinch-zoom by dropping maximumScale/userScalable
- `9c84df3` Add z-index scale and reference it from README/CLAUDE.md
- `7b240d7` Raise select/dropdown-menu/dialog z-index onto the shared scale
- `f10b508` Raise popover z-index above full-screen overlays
- `e5daf55` Portal all full-screen modals above the fixed header
- `c8bee1b` Portal lightbox and story viewer above the fixed header
- `1461518` Drive the pull-to-refresh gesture with a transform instead of animated height
- `a863a54` Drop unnecessary 'use client' on version_footer
- `98c2eb2` Enforce MIME allowlist and size cap server-side for uploads
- `9dd1c30` Don't relay unfiltered users updates across babies
- `d5930c6` Reject '..' path segments in storage GET and upload routes
- `2e095e2` Lazy-mount lightbox media to the current slide ± 1
- `2bfdd16` Live-update story tray on highlight rename/delete
- `b38c1a4` Mark live-updates, photo-info-modal, and post-story-photos plans as implemented

## 2026-09-18

- `415c97f` Add photo info popup to reassign albums and view details
- `3b8fab1` Use server-generated thumbnails for post and story images
- `ef4649b` Mirror post and story photos onto the Photos page
- `af68e94` Add source_post_id/source_story_id to album_photos
- `6a17e8f` Stop touch jitter from permanently cancelling the pull-to-refresh gesture
- `1b1564d` Stop overfetching for the Albums grid, cache circle lookups
- `883d51d` Generate photo thumbnails server-side instead of in-browser
- `37f174e` Live-update story tray via realtime relay

## 2026-09-17

- `df4f8ae` Mark admin-group-album-access plan as implemented
- `30df7a0` Wire up group access viewer on admin page
- `e62d3aa` Add DisplayCircleAccess component
- `9cb0187` Add i18n keys for group access viewer
- `290228b` Mark albums-mobile-overflow plan as implemented
- `280036e` Prevent page-level horizontal scroll
- `8ad2be1` Allow site title to truncate on narrow viewports
- `077186c` Contain decorative hero blur within page bounds
- `fc5b53d` Resume story viewer at first unseen story, add middle-tap pause
- `5f5a8ba` Expose per-story viewed flag from getActiveStories

## 2026-09-16

- `211014e` Allow uploading photos without an album
- `27b5614` Generate real photo thumbnails on upload
- `3a9d5fc` Pluralize the albums photo count string correctly
- `dd51793` Note that database.types.ts was re-verified against a real regeneration
- `d309cd3` Regenerate database.types.ts for real
- `3e37b5e` Mark albums plan implemented and move to done
- `511a094` Add photo albums page with group visibility and public share links
- `ca769aa` Extract PhotoLightbox into a shared component
- `361f3c8` Stop unthrottled bulk sends from hitting Resend's rate limit
- `8a11af8` Add emoji reactions to stories

## 2026-09-15

- `e1c5b47` Bump pnpm off broken 11.12.0 release
- `89c43b0` Add fallback website link to invite and new-post emails
- `b010b1a` Add website link to broadcast email
- `d426ccb` Deep-link notifications and email to the specific post, add admin share button
- `53cc04f` Add an optional email notification when creating a post
- `6959b8f` Allow Tailscale IP as a Next.js dev origin
- `a3a508e` Scope broadcast email recipients to circles
- `91335c2` Generalize faire-part into a generic broadcast email
- `c046e02` Send a faire-part birth announcement email to journal members

## 2026-08-30

- `a9cacc3` Allow editing a pronostic's title after answers are submitted
- `4d7dc97` Flag posts shared only with empty groups as effectively admin-only
- `5676305` Show existing stock while typing the item name

## 2026-08-26

- `c3f69af` Add emoji reactions on comments

## 2026-08-11

- `8623c85` Translate auth redirect messages and display-name fallbacks
- `489c929` Centralize server action error messages via actionError helper
- `0505890` Translate manifest.ts and Route Handler error messages
- `928b8f1` Translate dropzone, bug report button, reactions, and fix date-fns literal-text bug
- `c2a2f71` Translate transactional emails and push notifications
- `6d39d0c` Translate profile, settings, and onboarding
- `819b3df` Translate buy-list, inventory, and anecdotes sections
- `5925e64` Translate the admin (circles & access) section
- `723e967` Translate the guess (pronostics) section
- `06b5045` Translate the calendar section
- `24b66f8` Translate the feed section
- `ce17e9c` Translate nav labels, notification types, and baby hub page
- `96a1c87` Translate shared chrome, landing page, and auth flow
- `d48f05b` Add locale-aware date/currency formatting, translate login error
- `cf67869` Add next-intl foundations, no routing

## 2026-08-08

- `752e538` Show circle-less members in the admin circles list
- `2e7a333` Queue CI runs on main, cancel superseded PR runs
- `03a1de2` Push the CI-built Docker image to GHCR with build-push-action
- `18a2b52` Disable all pages except Journal and Pronostics by default
- `6775430` Add anecdotes page for family quotes and funny moments
- `21a5027` Let admins set a default month and highlighted date for pronostic date pickers
- `5e8298c` Add cross-author story groups and simplify highlight expiry
- `46f472f` Remove broken manual upload button from post/story dropzone
- `a9d24fe` Let an already-logged-in user redeem an invite to a second baby
- `dbcf24e` Rename project references from babyfeed to lepetitmonde
- `d87a3dc` Add ephemeral stories with custom expiry and highlights

## 2026-08-06

- `056a3b6` Let families add custom article types in the inventory modal
- `73c7a59` Convert inventory item_kind from a fixed enum to free text
- `b668926` Add sub-type grouping to the inventory Par type view
- `f50cd55` Fix: include the Status: implemented section on the inventory plan
- `9612a88` Support non-clothes items in inventory (Repas, Bain, Chambre, etc.)
- `f169d94` Add item_kind enum and rename inventory category to size

## 2026-08-04

- `ac923ad` Fix inventory card title truncation, make title tap-to-expand
- `6d4c251` Add size-grouped view toggle and multi-select size filter to inventory
- `8ad273b` Redesign inventory page: group by garment instead of size
- `4419d4f` Fix same RSC serialization crash on the admin page's Pages & accès card
- `1f8bb02` Fix RSC serialization crash: resolve nav icons client-side, not via props
- `b491c72` Add page-access-settings implementation plan
- `a6c961d` Add "Pages & accès" admin card for per-baby page access settings
- `d4af927` Enforce page access on every protected page via assertPageAccess
- `d7832aa` Retrofit baby landing page to read sections from getPageSettings
- `9a38db6` Retrofit header.tsx + mobile_menu.tsx to read from getPageSettings
- `db1ae4d` Add page_settings Server Actions: get/update settings, assert access
- `c48cbb9` Add page_registry.ts as the single source of truth for app pages
- `6bc4985` Add page_settings table for per-baby page access overrides
- `e560916` Regenerate database.types.ts from the live schema
- `ae0cecd` Add buy-list page UI
- `6ce5f40` Add "Liste d'achats" nav entry, visible to all members
- `841b906` Add inventory_items to the realtime relay
- `010bdf0` Add getBuyListItems and adjustInventoryOwned Server Actions
- `5df1ef5` Scope adjust_inventory_owned by baby_id to close a cross-baby write hole
- `9b7d8b6` Add updated_at/updated_by columns and adjust_inventory_owned RPC
- `05e249d` Add inventory admin page UI
- `0c5c9f1` Add Inventaire nav entry (admin-only for now)
- `65a3e41` Add inventory_items Server Actions (CRUD + category-scoped reorder)
- `7bcac57` Add inventory_items table migration and matching database types
- `e718400` Add implementation plans for inventory and shared buy-list features

## 2026-08-03

- `272699d` Exclude manifest.webmanifest and sw.js from auth middleware redirect
- `58f5ec9` Add explicit No button to notification prompt, only that suppresses re-asking
- `60cba27` Re-prompt notification enrollment every 7 days instead of once ever

## 2026-07-29

- `3a4aaf0` Add docker-compose.full.yml for the whole stack in one command
- `14b6fd0` Fix all pre-existing lint errors so the new CI is green
- `fd47513` Genericize LAN IPs in .env.docker.example
- `ae58009` Add CI, issue templates, CONTRIBUTING.md, and a generic Docker build script
- `e85ce0a` Rewrite README for outside readers
- `a5f09f3` Genericize private-registry IP and hostnames for public release
- `6305d0e` Add tracked example configs for a fresh clone
- `bec6763` Add public-release prep plan
- `11033ef` Fix Android PWA back button exiting to wrong screen after tapping logo

## 2026-07-28

- `8f348ff` Remove CRON_SECRET wiring now that the Gazette cron route is gone
- `61c0d4e` Remove Gazette plan docs
- `1d869a8` Regenerate database types after reverting the Gazette schema
- `ab27be6` Drop Gazette schema additions
- `030d36f` Revert the Gazette feature
- `71f4389` Fix: carry the Status: implemented note into the moved plan file
- `04ff759` Mark Gazette plan implemented, move to .claude/plans/done/
- `c378612` Exclude docker/ from TypeScript's include glob
- `0576800` Enable the Gazette nav entry and add its settings page
- `a9d9d74` Add /api/cron/gazette digest send route
- `4da1ea2` Wire CRON_SECRET as a runtime env var for the Gazette cron route
- `5997f8d` Add gazette_digest label to notification preferences
- `83dce21` Regenerate database types after the Gazette migrations
- `26fb8ec` Add babies.last_gazette_sent_at
- `d75f7b7` Add gazette_digest notification type
- `16a4468` Add Gazette digest email template and sender
- `2edab79` Extract pure post-visibility filter, add session-independent range query
- `b0b239c` Add Gazette and Gazette monetization implementation plans

## 2026-07-26

- `4e8d9ba` Regenerate database types after applying the RLS helper functions migration
- `bbfdcaf` Add RLS helper functions: is_baby_member, is_baby_admin, is_circle_visible, shares_baby_with
- `e5e49fd` Move cross-user notification writes/reads onto the service-role client
- `b1a7a7b` Fix docker_tag_prod: buildx imagetools fails TLS on this HTTP registry
- `a7cb5a9` Rework calendar event types: occasion, life_stage, medical
- `02a0989` Document the :prod tag promotion workflow
- `8b6c24a` Report Core Web Vitals to /api/vitals for Pino logging
- `95c1091` Log server-side timing for feed load, media proxy, and uploads
- `3bfa17f` Cap app container memory/CPU so it can't starve the rest of the stack
- `b8b17a9` Cap HEIC upload size to bound worst-case decode memory
- `eece04b` Cache getAuthUser's GoTrue verification for a few seconds
- `4cbb280` Cache getUserAccess/getNicknamesByBaby for a few seconds
- `e0688ac` Cache post media indefinitely in the browser, not just for an hour
- `df4ff53` Batch per-post comment/reaction/poll/view fetches instead of one-per-card
- `47730b5` Stream media proxy instead of buffering whole files in memory

## 2026-07-24

- `ba5c04a` Fix comment author name showing legal name instead of nickname
- `0de25ff` Add user settings: edit profile/email/password, per-baby nickname/relation/notifications
- `98c3718` Move nickname from users to baby_access (per-baby nicknames)
- `58e8566` Note next/image tradeoffs on the image-priority idea
- `b424260` Note idea: prioritize loading images closest to the viewport
- `0d2c892` Mark quirk 1 fixed, flag unverified realtime publication membership
- `81321be` Fix realtime users list never updating live (wrong filter column)
- `89fc4d3` Mark quirk 4 fixed: invite-by-email now sends an email
- `b80a148` Send an actual email when inviting a member by email
- `fbd50e5` Mark quirks 0, 2, 5, 6 fixed; document the proxy.ts location bug
- `263c6b8` Redirect back to the originating page after login
- `73315e6` Exclude /api from the proxy matcher, keep route handlers as the auth gate
- `ac24aa1` Remove dead isAdmin field from getBaby()
- `cd20877` Archive shipped doudou-reactions and polls plans to done/
- `e581f93` Update CHANGELOG.md for 4aac6e1 and 888680c
- `888680c` Add project overview documentation
- `08c76e8` Update CHANGELOG.md for 882ff1a
- `ebf8ecf` Update CHANGELOG.md for aec8faa
- `4aac6e1` Mark fixed findings in the security review and quirks plans
- `882ff1a` Reject expired invitation links at signup
- `aec8faa` Require baby membership before commenting, reacting, viewing, or voting
- `c566e4d` Require a CHANGELOG.md update after every commit
- `f31cb88` Include the commenter's name in new comment notifications
- `c300be0` Notify only admins on new comments, not all circle members
- `8b98f77` Let admins review bug reports and notify reporters when fixed
- `429671e` Show submitted bug reports on the admin page
- `038bf96` Truncate long name lists in reaction/view popovers
- `3d8f25d` Add a per-post statistics modal for admins
- `7888971` Restrict the seen-by report to admins
- `d3f8196` Track and display per-post view counts on the journal
- `9c51c05` Trim landing page to 3 pages and add a how-it-works section
- `bd5f55d` Notify members when added to a circle, show pending state on journal
- `c173286` Regenerate CHANGELOG.md after the LICENSE root-commit rebase
- `1459d05` Add license section to README
- `d9be73a` Move welcome-email from-address to an env var
- `2dcf9da` Show commit changelog in a dialog from the version footer
- `7164e61` Document self-hosted Supabase setup instead of vendoring docker/
- `6dbaacb` Read VAPID contact email from env instead of hardcoding it

## 2026-07-23

- `d5ec0fe` Add poll voting UI and server actions to feed posts
- `2c213a3` Add polls schema for post-level sondages
- `a52b074` Prefer nickname over first/last name for comment and reaction authors
- `37ad200` Show member info and device-aware notify control on admin members list
- `d1895da` Add prev/next month indicators for events and posts outside the visible range
- `a28c2b1` Fix image glitch on fast scroll in feed by using thumbnails and paint containment
- `78c10e4` Add circle badges to posts for admins
- `92f85d2` Add show/hide toggle to password fields
- `d840eb8` Make the iOS install instructions explicit, step by step
- `87158f8` Show the install-app card wherever push isn't supported yet
- `fa5c4d0` Add a notification opt-in step to onboarding
- `c07ff24` Split quiet hours into two rows to stop popover horizontal scroll
- `5a556a6` Reuse the pronostic time picker for quiet hours
- `d91a620` Nudge users to enable push notifications via a sonner toast
- `7a27104` Fix Docker build failing on module-load web-push VAPID configuration
- `f7c6ec8` Mark the notification system plan as implemented
- `de72d37` Require a shared admin relationship to push-notify another user
- `6bf3ee1` Wire notification triggers into activity that generates them
- `4d35994` Add the notification bell popup panel to the header
- `68b6f09` Add in-app notification inbox and the central send pipeline
- `9d8f6e5` Add notification preferences and quiet hours
- `1f3a3e4` Fix push_subscriptions for real multi-device support
- `6ec2b99` Add implementation plan for the notification system
- `9583e6f` Send welcome email from a reply-able root-domain address
- `352269e` Fix Docker build failing on module-load Resend construction
- `b5dbc13` Restyle auth email templates to match the app's landing branding
- `4655710` Send a welcome email via Resend after signup

## 2026-07-22

- `8560fd6` Rename "carnet" to "journal" throughout the app copy
- `9a043f7` Show per-emoji reaction breakdown with reactor names on posts
- `a1a0848` Fix auth confirm redirects and log verifyOtp failures
- `8e63bd2` Add French templates for the remaining Supabase Auth email types
- `080017d` Build the recovery email link against the app's own domain
- `ff15b88` Add French password-recovery email template for Supabase Auth
- `0da9f0c` Switch app logo to SVG and drop unused Next.js template assets
- `e1764da` Add custom Doudou emoji reactions to replace the single like heart
- `6ce0678` Let users edit or delete their own comments
- `53d276c` gitignore
- `87ef89c` gitignore
- `e22992c` Add a bug report button with automatic screenshot capture
- `77ca668` Zoom the PWA/app icons and match their background to the site
- `5badcbe` Use video poster for calendar day-cell thumbnails
- `17fac7e` Generate a poster thumbnail for uploaded videos
- `8547527` Let admins edit a post's caption, date, and visibility
- `e863785` Add docker-compose file for the cloudflared tunnel
- `e7ef540` Document plan lifecycle and archive shipped plans to done/
- `c98f462` Let admins set answer type when reviewing a proposed pronostic
- `70d78c1` Show "propose a pronostic" action in the all-guessed empty state
- `44f4226` Rebuild guess time picker with 24h hour/minute dropdowns
- `f5dd93b` Show a count badge on calendar days with multiple publications
- `b279f05` Add ability to reorder pronostics in admin view
- `33e7b9e` Fix favicon.ico to use RGBA PNG frames
- `9c024f6` Update PWA icons and app name to Le petit monde
- `4206dda` Close modals when clicking outside their content panel
- `d3983c6` Sort journal posts by the photo date instead of upload timestamp
- `a33379e` Fix pronostic creation modal backdrop not covering the full page
- `07a7b3f` Merge journal posts into the calendar day view
- `832d5d7` Add onboarding flow for new baby journal members
- `bfae924` Fix color seam between landing background and page background
- `8f5e7c9` Reorder the header nav to Journal, Calendrier, Pronostics, Administration
- `fa76a9d` Truly center the page-selector nav in the header
- `7182f16` Apply the landing background to the /profile stub page
- `4cd4ef8` Restyle the settings page to match the book theme
- `9ea6f43` Restyle the pronostics admin page to match the book theme
- `62d75fe` Restyle the journal (feed) page to match the book theme
- `817e5e2` Restyle the calendar page to match the book theme
- `1d0fc54` Restyle the admin (circles & access) page to match the book theme
- `97872e1` Restyle the forgot/reset-password pages to match the book theme
- `fdd8da4` Restyle the signup page and fix its broken placeholder image
- `200398f` Finish login page redesign: shared auth layout and card
- `f196391` Restyle the pronostics page to match the book theme
- `f9dd071` Rename chapter to page across the book-themed pages
- `9a6fd15` Fix mismatched copy on the baby-picker page
- `15fc182` Restyle the baby-picker page to match the book theme
- `9b83f19` Redesign the per-baby menu page around the book/chapter theme
- `d001e66` Fix logo transparency lost through Next's image optimizer
- `1649ba8` Show the logo mark in the site header
- `53c9129` Fix login page scroll and mismatched background
- `3682f1a` Add public landing page for logged-out visitors, built around the new logo

## 2026-07-21

- `0b157ee` Update favicon and app icons from new design
- `c6276b6` Add pull-to-refresh gesture to the app (Facebook/Instagram style)
- `6a04802` Allow pinch-to-zoom and double-tap zoom on lightbox photos
- `8420314` Disable pinch/double-tap zoom on pages
- `a1c61e8` Render videos in the journal feed and lightbox
- `3321819` Add mime_type to post_photos for video support
- `10a0ac8` Add full-screen photo lightbox with carousel navigation
- `06b9140` Fix post_photos rows not being created after upload
- `7ab6609` Convert HEIC/HEIF photo uploads to JPEG for cross-browser compatibility
- `a1a855d` Fix calendar month navigation showing wrong month behind UTC timezones
- `c5df22c` Fix mixed-content image loading by proxying storage downloads through the app
- `de2194a` Add pronostic editing and number calibration/precision options
- `e9793b8` Fix storage RLS blocking photo upload, read, and delete
- `74cbff8` Stream post uploads through a route handler to support 500MB videos
- `92c0636` Raise Server Action body size limit for photo uploads
- `2324eab` Fix baby bucket creation failing RLS policy
- `418da43` Fix single-choice question labeling and let admins delete unanswered questions
- `ca951b4` Add feed feature: server actions, pages, and components
- `57f83a6` Add posts/post_photos/post_reactions/post_comments migration
- `8bb2385` Add calendar link to baby landing page
- `de26916` Add error feedback and delete confirmation to calendar modals
- `27f4a9c` Mark calendar plan as implemented, document deviations
- `9dea02b` Add calendar page and enable nav entry
- `65dc6aa` Add event server actions
- `4904789` Add events and events_circles tables
- `07d1a92` Add typecheck script
- `9e8ef6d` Document mise exec requirement for ad hoc database commands
- `d2a34d3` Document calendar plan prerequisites checklist
- `e270472` Plan calendar and feed features, document plan storage convention
- `4ef743c` Add Supabase CLI-based database migration workflow
- `2d1d8f7` Allow non-admins to propose guess questions for admin review
- `ef2fb11` Remove baby selector from header
- `da26c6d` Switch guess questions layout to CSS masonry grid
- `ac4910c` Translate remaining UI text to French
- `c042192` Fix broken PWA service worker, notification icons, and add install prompt
- `ec5bd30` Rename app title from Journal de Bébé to Le petit monde
- `a1f43ad` Allow admins to change a member's access level in the admin page
- `e23a81c` Rename circles page to admin and add circle membership management
- `a3ec2ce` Add "option" pronostic type with admin-defined predefined choices
- `bedf6bc` Remove type badge from pronostic cards
- `57dcdd5` Restyle pronostics page header to match baby landing page
- `9fc3b44` Dedupe auth.getUser() calls per request with React cache()
- `817de6d` Move Storage uploads to a Server Action
- `416ca15` Relay Realtime updates through the Next.js server via SSE
- `8d26915` Stop shipping Supabase URL/key to the browser bundle
- `aa318f9` Add mise docker_build_push task and show build commit in footer
- `2e8d831` Show everyone's answers per pronostic on the admin page
- `7fb5f70` Add admin page to manage pronostics, drop the button from the main page

## 2026-07-20

- `26474db` Capitalize baby name in header title and drop the selector's duplicate label
- `030c43f` Build a real landing page for a selected baby
- `6e91009` Rebuild home page in the Veille visual identity
- `e3f3d61` Retint the app to the warm Veille palette
- `6c5ce14` Hide baby selector on the landing page
- `242f09b` Build styled home/landing page listing accessible babies
- `f2a4d7f` Rewrite baby selector on Shadcn Select and fix crash/label bugs
- `12de81e` Fix baby-selector redirecting away from non-baby routes
- `6958714` Build styled settings page with account, notifications and install sections
- `68b2090` Enforce admin-only access on circles page and add invite link history
- `acb6623` Fix mobile menu crash and admin-only 404 on Calendrier link
- `aae6f93` Make header and modal responsive on mobile
- `3fa19c1` Wire up dark theme support
- `b640151` Claude docker
- `9f0ee04` Fix calendar hydration mismatch on data-day attribute
- `a8bac90` Document mise usage and git workflow in CLAUDE.md
- `f1840bc` Claude type
- `04ad2bd` Claude slider
- `d04ce03` Claude multiple guess
- `12a1536` Claude autorization issues
- `31cc69c` Claude resetpwd
- `68bb5bc` Claude auth

## 2026-07-16

- `5dfc139` asd
- `65b9dd0` testing

## 2026-07-14

- `bd74908` page selector

## 2026-07-12

- `1951ba9` ui circles
- `7beba5d` testing
- `29f5147` update pronostic ui
- `89d73ad` before ai

## 2026-07-11

- `42a4bb2` guess ish
- `eaf845d` notification
- `beb3641` start notif

## 2026-07-10

- `0baea04` bordel

## 2026-07-09

- `3e4fe55` rename
- `94e1639` moving

## 2026-07-05

- `bddb127` init
- `1cc030d` Add PolyForm Noncommercial License
