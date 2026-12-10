-- Circles of a Photos-page entry that is not in an album: the circles of the post or story
-- it came from. Without them an unsorted photo is admin-only, so a viewer never saw the
-- photos of posts and stories shared with their circle in "All photos".
--
-- A snapshot rather than a live join because a story's Photos-page copy outlives the story
-- (source_story_id is ON DELETE SET NULL): once the story row is gone, its stories_circles
-- rows are too. The triggers below keep the snapshot in step while the source exists and
-- leave it alone when the source is deleted. Photos in an album follow the album's circles
-- instead (albums_circles); these rows are ignored for them.
CREATE TABLE IF NOT EXISTS "public"."album_photos_circles" (
    "photo_id" uuid NOT NULL,
    "circle_id" uuid NOT NULL,
    CONSTRAINT "album_photos_circles_pkey" PRIMARY KEY ("photo_id", "circle_id"),
    CONSTRAINT "album_photos_circles_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "public"."album_photos"("id") ON DELETE CASCADE,
    CONSTRAINT "album_photos_circles_circle_id_fkey" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "album_photos_circles_circle_id_idx"
    ON "public"."album_photos_circles" ("circle_id");

ALTER TABLE "public"."album_photos_circles" OWNER TO "postgres";
ALTER TABLE "public"."album_photos_circles" ENABLE ROW LEVEL SECURITY;

-- Written only by the SECURITY DEFINER triggers below: the app just reads it.
REVOKE ALL ON TABLE "public"."album_photos_circles" FROM "anon", "authenticated";
GRANT SELECT ON TABLE "public"."album_photos_circles" TO "authenticated";
GRANT ALL ON TABLE "public"."album_photos_circles" TO "service_role";

CREATE POLICY "album_photos_circles_select_member" ON "public"."album_photos_circles"
    FOR SELECT TO "authenticated"
    USING (EXISTS (
        SELECT 1 FROM "public"."album_photos" ap
        WHERE ap."id" = "photo_id" AND "public"."is_baby_member"(ap."baby_id")
    ));

-- New Photos-page entry: copy the circles of its source (same baby only). createStory and
-- attachPostPhotos link circles before mirroring, so they are already there. The app never
-- changes source_post_id/source_story_id after insert, so there is no UPDATE trigger; the
-- SET NULL when a story is deleted is meant to leave the snapshot alone.
CREATE OR REPLACE FUNCTION "public"."album_photo_circles_from_source"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.source_story_id IS NOT NULL THEN
        INSERT INTO public.album_photos_circles (photo_id, circle_id)
        SELECT NEW.id, sc.circle_id
        FROM public.stories_circles sc
        JOIN public.stories s ON s.id = sc.story_id
        WHERE sc.story_id = NEW.source_story_id AND s.baby_id = NEW.baby_id
        ON CONFLICT DO NOTHING;
    END IF;
    IF NEW.source_post_id IS NOT NULL THEN
        INSERT INTO public.album_photos_circles (photo_id, circle_id)
        SELECT NEW.id, pc.circle_id
        FROM public.posts_circles pc
        JOIN public.posts p ON p.id = pc.post_id
        WHERE pc.post_id = NEW.source_post_id AND p.baby_id = NEW.baby_id
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END;
$$;

-- A story's circles changed: follow them. A delete cascading from the story itself is
-- skipped (the story row is already gone), so the copy of an expired story keeps the
-- circles it had. Deleting a story on purpose clears them first (forget_story_photo_circles).
CREATE OR REPLACE FUNCTION "public"."album_photo_circles_sync_story"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.album_photos_circles (photo_id, circle_id)
        SELECT ap.id, NEW.circle_id FROM public.album_photos ap WHERE ap.source_story_id = NEW.story_id
        ON CONFLICT DO NOTHING;
    ELSIF EXISTS (SELECT 1 FROM public.stories s WHERE s.id = OLD.story_id) THEN
        DELETE FROM public.album_photos_circles apc
        USING public.album_photos ap
        WHERE apc.photo_id = ap.id AND ap.source_story_id = OLD.story_id AND apc.circle_id = OLD.circle_id;
    END IF;
    RETURN NULL;
END;
$$;

-- Same for posts. Deleting a post deletes its Photos-page rows (ON DELETE CASCADE), so the
-- cascade case needs no special handling.
CREATE OR REPLACE FUNCTION "public"."album_photo_circles_sync_post"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.album_photos_circles (photo_id, circle_id)
        SELECT ap.id, NEW.circle_id FROM public.album_photos ap WHERE ap.source_post_id = NEW.post_id
        ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM public.album_photos_circles apc
        USING public.album_photos ap
        WHERE apc.photo_id = ap.id AND ap.source_post_id = OLD.post_id AND apc.circle_id = OLD.circle_id;
    END IF;
    RETURN NULL;
END;
$$;

ALTER FUNCTION "public"."album_photo_circles_from_source"() OWNER TO "postgres";
ALTER FUNCTION "public"."album_photo_circles_sync_story"() OWNER TO "postgres";
ALTER FUNCTION "public"."album_photo_circles_sync_post"() OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."album_photo_circles_from_source"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."album_photo_circles_sync_story"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."album_photo_circles_sync_post"() FROM PUBLIC, "anon", "authenticated";

DROP TRIGGER IF EXISTS "album_photos_circles_from_source" ON "public"."album_photos";
CREATE TRIGGER "album_photos_circles_from_source"
    AFTER INSERT ON "public"."album_photos"
    FOR EACH ROW EXECUTE FUNCTION "public"."album_photo_circles_from_source"();

DROP TRIGGER IF EXISTS "stories_circles_sync_album_photos" ON "public"."stories_circles";
CREATE TRIGGER "stories_circles_sync_album_photos"
    AFTER INSERT OR DELETE ON "public"."stories_circles"
    FOR EACH ROW EXECUTE FUNCTION "public"."album_photo_circles_sync_story"();

DROP TRIGGER IF EXISTS "posts_circles_sync_album_photos" ON "public"."posts_circles";
CREATE TRIGGER "posts_circles_sync_album_photos"
    AFTER INSERT OR DELETE ON "public"."posts_circles"
    FOR EACH ROW EXECUTE FUNCTION "public"."album_photo_circles_sync_post"();

-- deleteStory calls this before deleting a story: taking a story back hides its Photos-page
-- copy from the story's circles (admin-only again, like before this table existed), while an
-- expired story's copy stays visible. Same rule as deleteStory: an admin, or the contributor
-- who created the story.
CREATE OR REPLACE FUNCTION "public"."forget_story_photo_circles"("p_baby_id" uuid, "p_story_id" uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.stories s
        WHERE s.id = p_story_id AND s.baby_id = p_baby_id
          AND (public.is_baby_admin(p_baby_id) OR (public.is_baby_editor(p_baby_id) AND s.created_by = auth.uid()))
    ) THEN
        RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
    END IF;

    DELETE FROM public.album_photos_circles apc
    USING public.album_photos ap
    WHERE apc.photo_id = ap.id AND ap.baby_id = p_baby_id AND ap.source_story_id = p_story_id;
END;
$$;

ALTER FUNCTION "public"."forget_story_photo_circles"(uuid, uuid) OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."forget_story_photo_circles"(uuid, uuid) FROM PUBLIC, "anon";
GRANT EXECUTE ON FUNCTION "public"."forget_story_photo_circles"(uuid, uuid) TO "authenticated", "service_role";

-- Backfill every existing post and story photo whose source is still there.
INSERT INTO "public"."album_photos_circles" ("photo_id", "circle_id")
SELECT ap."id", sc."circle_id"
FROM "public"."album_photos" ap
JOIN "public"."stories" s ON s."id" = ap."source_story_id" AND s."baby_id" = ap."baby_id"
JOIN "public"."stories_circles" sc ON sc."story_id" = s."id"
ON CONFLICT DO NOTHING;

INSERT INTO "public"."album_photos_circles" ("photo_id", "circle_id")
SELECT ap."id", pc."circle_id"
FROM "public"."album_photos" ap
JOIN "public"."posts" p ON p."id" = ap."source_post_id" AND p."baby_id" = ap."baby_id"
JOIN "public"."posts_circles" pc ON pc."post_id" = p."id"
ON CONFLICT DO NOTHING;
