-- Third one-off backfill, for two stories skipped by 20261211120000 (edited after posting)
-- and left admin-only by 20261211130000 (first batch only): stories 773af7aa... (2026-11-21)
-- and a30420f7... (2026-11-18). Each was posted admin-only, then widened to the family a
-- few minutes later, so the user chose the later audience: all of their new_story
-- notifications are used. Same inference as 20261211120000 otherwise.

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
  AND sn.story_id IN ('773af7aa-0790-4259-b390-62cab79a5c41', 'a30420f7-70f0-4946-9973-f6f8b1351cb8')
GROUP BY 1, 2;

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
