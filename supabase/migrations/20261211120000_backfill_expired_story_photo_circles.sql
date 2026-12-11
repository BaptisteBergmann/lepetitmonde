-- One-off backfill: give the Photos-page copies of stories that expired before
-- album_photos_circles existed (20261209120000) the circles their story had.
--
-- Those stories were deleted by pruneExpiredStories, so source_story_id is NULL and
-- stories_circles is gone. Two traces survive: the copy's storage path
-- (photos/<baby>/<story id>/<file>, see copyStoryPhotoToLibrary) and the new_story
-- notifications (url ...?storyId=<id>, one row per recipient, see publishStory).
--
-- The circles are inferred from who was notified: a circle qualifies when every non-admin
-- member it had at send time (itself + sub-circles, minus people who muted new_story) got
-- the notification; then circles are picked largest first, skipping any whose members are
-- already covered, so a sub-circle or a one-person circle inside a picked one is dropped.
-- Checked against the 17 stories still live: same audience for all 17. Copies with no
-- fully-notified circle get nothing and stay admin-only. Copies that already have
-- snapshot rows are left alone.
--
-- Excluded on purpose:
-- - copies created once the album_photos_circles trigger existed (2026-12-09): with no
--   snapshot, their story was taken back (forget_story_photo_circles) or had no circles;
-- - stories notified in more than one batch: updateStory notifies newly added people but
--   never removes notifications, so the recipients may be a wider, older audience.
-- Stories deleted on purpose before 2026-12-09 cannot be told apart from expired ones.

CREATE TEMP TABLE story_notifs ON COMMIT DROP AS
SELECT (regexp_match(n.url, 'storyId=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'))[1]::uuid AS story_id, n.baby_id, n.user_id, n.created_at
FROM public.notifications n
WHERE n.notification_type = 'new_story'
  AND n.url ~ ('^/baby/' || n.baby_id::text || '/feed\?storyId=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}');

CREATE TEMP TABLE orphan_photos ON COMMIT DROP AS
SELECT ap.id AS photo_id, ap.baby_id, split_part(ap.storage_path, '/', 3)::uuid AS story_id
FROM public.album_photos ap
WHERE ap.source_story_id IS NULL AND ap.source_post_id IS NULL
  AND ap.created_at < '2026-12-09'
  AND split_part(ap.storage_path, '/', 1) = 'photos'
  AND split_part(ap.storage_path, '/', 2) = ap.baby_id::text
  AND split_part(ap.storage_path, '/', 4) <> ''
  AND split_part(ap.storage_path, '/', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND NOT EXISTS (SELECT 1 FROM public.album_photos_circles apc WHERE apc.photo_id = ap.id)
  AND NOT EXISTS (SELECT 1 FROM public.stories s WHERE s.id::text = split_part(ap.storage_path, '/', 3));

CREATE TEMP TABLE story_meta ON COMMIT DROP AS
SELECT sn.story_id, sn.baby_id, min(sn.created_at) AS sent_at
FROM story_notifs sn
WHERE sn.story_id IN (SELECT story_id FROM orphan_photos)
GROUP BY 1, 2
HAVING max(sn.created_at) - min(sn.created_at) < interval '1 minute';

CREATE TEMP TABLE circle_tree ON COMMIT DROP AS
WITH RECURSIVE t(root, id) AS (
    SELECT c.id, c.id FROM public.circles c
    UNION ALL
    SELECT t.root, c.id FROM t JOIN public.circles c ON c.parent_circle = t.id
)
SELECT * FROM t;

CREATE TEMP TABLE qualifying ON COMMIT DROP AS
SELECT sm.story_id, sm.baby_id, c.id AS circle_id, c.name, array_agg(DISTINCT ca.user_id) AS members
FROM story_meta sm
JOIN public.circles c ON c.baby_id = sm.baby_id AND c.created_at <= sm.sent_at
JOIN circle_tree ct ON ct.root = c.id
JOIN public.circles_access ca ON ca.circle_id = ct.id AND ca.created_at <= sm.sent_at
JOIN public.baby_access ba ON ba.baby_id = sm.baby_id AND ba.user_id = ca.user_id AND ba.access_level <> 'admin'
WHERE NOT EXISTS (
    SELECT 1 FROM public.notification_preferences np
    WHERE np.baby_id = sm.baby_id AND np.user_id = ca.user_id AND np.notification_type = 'new_story'
)
GROUP BY 1, 2, 3, 4
HAVING bool_and(EXISTS (
    SELECT 1 FROM story_notifs sn WHERE sn.story_id = sm.story_id AND sn.user_id = ca.user_id
));

CREATE TEMP TABLE inferred (story_id uuid, baby_id uuid, circle_id uuid) ON COMMIT DROP;

DO $$
DECLARE
    s uuid;
    r record;
    covered uuid[];
BEGIN
    FOR s IN SELECT DISTINCT story_id FROM qualifying LOOP
        covered := '{}';
        FOR r IN SELECT * FROM qualifying WHERE story_id = s ORDER BY cardinality(members) DESC, name LOOP
            IF NOT (r.members <@ covered) THEN
                INSERT INTO inferred VALUES (s, r.baby_id, r.circle_id);
                covered := covered || r.members;
            END IF;
        END LOOP;
    END LOOP;
END $$;

INSERT INTO public.album_photos_circles (photo_id, circle_id)
SELECT op.photo_id, i.circle_id
FROM orphan_photos op
JOIN inferred i ON i.story_id = op.story_id AND i.baby_id = op.baby_id
ON CONFLICT DO NOTHING;
