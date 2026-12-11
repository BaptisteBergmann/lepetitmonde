-- Second one-off backfill, same inference as 20261211120000 (read that file first), for two
-- groups of old story copies it skipped:
--
-- 1. Copies whose new_story notification has no storyId: before late September 2026 the
--    notification url was just /baby/<id>/feed. copyStoryPhotoToLibrary runs right before
--    publishStory, so the copy's created_at and its story's notification batch are within a
--    second. A copy is matched to the notifications of its baby sent within 2 seconds of it,
--    only when all of them lack a storyId (no mix with another, identifiable story).
-- 2. Stories notified in more than one batch (audience widened by updateStory later). Only
--    the first batch (within 5 seconds of the first notification) is used: the audience at
--    posting time. Approved by the user knowing it is too wide if a circle was later removed.
--
-- Same exclusions as before: copies created once the snapshot trigger existed, copies that
-- already have circles, live stories. Copies with no fully-notified circle stay admin-only.

CREATE TEMP TABLE all_notifs ON COMMIT DROP AS
SELECT (regexp_match(n.url, 'storyId=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'))[1]::uuid AS story_id,
       n.baby_id, n.user_id, n.created_at
FROM public.notifications n
WHERE n.notification_type = 'new_story'
  AND n.url ~ ('^/baby/' || n.baby_id::text || '/feed(\?storyId=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$');

CREATE TEMP TABLE orphan_photos ON COMMIT DROP AS
SELECT ap.id AS photo_id, ap.baby_id, ap.created_at, split_part(ap.storage_path, '/', 3)::uuid AS story_id
FROM public.album_photos ap
WHERE ap.source_story_id IS NULL AND ap.source_post_id IS NULL
  AND ap.created_at < '2026-12-09'
  AND split_part(ap.storage_path, '/', 1) = 'photos'
  AND split_part(ap.storage_path, '/', 2) = ap.baby_id::text
  AND split_part(ap.storage_path, '/', 4) <> ''
  AND split_part(ap.storage_path, '/', 3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND NOT EXISTS (SELECT 1 FROM public.album_photos_circles apc WHERE apc.photo_id = ap.id)
  AND NOT EXISTS (SELECT 1 FROM public.stories s WHERE s.id::text = split_part(ap.storage_path, '/', 3));

-- key: the photo for group 1, the story for group 2. One row per (key, recipient).
CREATE TEMP TABLE story_notifs (key uuid, baby_id uuid, user_id uuid, created_at timestamptz) ON COMMIT DROP;

-- Group 1: by time, story id unknown.
INSERT INTO story_notifs
SELECT op.photo_id, op.baby_id, an.user_id, an.created_at
FROM orphan_photos op
JOIN all_notifs an ON an.baby_id = op.baby_id
  AND an.created_at BETWEEN op.created_at - interval '2 seconds' AND op.created_at + interval '2 seconds'
WHERE NOT EXISTS (SELECT 1 FROM all_notifs x WHERE x.story_id = op.story_id)
  AND NOT EXISTS (
      SELECT 1 FROM all_notifs x
      WHERE x.baby_id = op.baby_id AND x.story_id IS NOT NULL
        AND x.created_at BETWEEN op.created_at - interval '2 seconds' AND op.created_at + interval '2 seconds'
  );

-- Group 2: first batch of stories notified more than once.
WITH multi AS (
    SELECT an.story_id, an.baby_id, min(an.created_at) AS first_at
    FROM all_notifs an
    WHERE an.story_id IN (SELECT story_id FROM orphan_photos)
    GROUP BY 1, 2
    HAVING max(an.created_at) - min(an.created_at) >= interval '1 minute'
)
INSERT INTO story_notifs
SELECT m.story_id, m.baby_id, an.user_id, an.created_at
FROM multi m
JOIN all_notifs an ON an.story_id = m.story_id AND an.created_at < m.first_at + interval '5 seconds';

CREATE TEMP TABLE story_meta ON COMMIT DROP AS
SELECT key, baby_id, min(created_at) AS sent_at FROM story_notifs GROUP BY 1, 2;

CREATE TEMP TABLE circle_tree ON COMMIT DROP AS
WITH RECURSIVE t(root, id) AS (
    SELECT c.id, c.id FROM public.circles c
    UNION ALL
    SELECT t.root, c.id FROM t JOIN public.circles c ON c.parent_circle = t.id
)
SELECT * FROM t;

CREATE TEMP TABLE qualifying ON COMMIT DROP AS
SELECT sm.key, sm.baby_id, c.id AS circle_id, c.name, array_agg(DISTINCT ca.user_id) AS members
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
    SELECT 1 FROM story_notifs sn WHERE sn.key = sm.key AND sn.user_id = ca.user_id
));

CREATE TEMP TABLE inferred (key uuid, baby_id uuid, circle_id uuid) ON COMMIT DROP;

DO $$
DECLARE
    k uuid;
    r record;
    covered uuid[];
BEGIN
    FOR k IN SELECT DISTINCT key FROM qualifying LOOP
        covered := '{}';
        FOR r IN SELECT * FROM qualifying WHERE key = k ORDER BY cardinality(members) DESC, name LOOP
            IF NOT (r.members <@ covered) THEN
                INSERT INTO inferred VALUES (k, r.baby_id, r.circle_id);
                covered := covered || r.members;
            END IF;
        END LOOP;
    END LOOP;
END $$;

INSERT INTO public.album_photos_circles (photo_id, circle_id)
SELECT op.photo_id, i.circle_id
FROM orphan_photos op
JOIN inferred i ON (i.key = op.photo_id OR i.key = op.story_id) AND i.baby_id = op.baby_id
ON CONFLICT DO NOTHING;
