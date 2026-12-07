-- Contributor role, part 2: editor helper, health policies, invitation role.
-- See .claude/plans/contributor-role.md. Requires 20261206170000_role_add_contributor.sql
-- to be applied first (it adds the enum value used below).

-- ---------------------------------------------------------------------------
-- is_baby_editor: admin OR contributor of the baby
-- ---------------------------------------------------------------------------
-- Same shape as is_baby_admin. is_baby_admin and is_circle_visible are NOT changed: admin-only
-- policies (share links, to-do, circles, ...) and the admin "sees everything" visibility stay
-- admin-only. Not granted to anon: new function, so it doesn't copy the old grant pattern.
CREATE OR REPLACE FUNCTION "public"."is_baby_editor"("target_baby_id" "uuid")
RETURNS boolean
LANGUAGE "sql"
SECURITY DEFINER
STABLE
SET "search_path" = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM "public"."baby_access"
    WHERE "baby_id" = "target_baby_id" AND "user_id" = "auth"."uid"()
      AND "access_level" IN ('admin', 'contributor')
  );
$$;

ALTER FUNCTION "public"."is_baby_editor"("uuid") OWNER TO "postgres";
REVOKE ALL ON FUNCTION "public"."is_baby_editor"("uuid") FROM PUBLIC, "anon";
GRANT EXECUTE ON FUNCTION "public"."is_baby_editor"("uuid") TO "authenticated", "service_role";

-- ---------------------------------------------------------------------------
-- Health entries: editors write, non-admins only their own rows.
-- baby_health_profiles is unchanged (admin only: it is the baby's identity data).
-- ---------------------------------------------------------------------------
DROP POLICY "growth_measurements_insert_admin" ON "public"."growth_measurements";
DROP POLICY "growth_measurements_update_admin" ON "public"."growth_measurements";
DROP POLICY "growth_measurements_delete_admin" ON "public"."growth_measurements";

CREATE POLICY "growth_measurements_insert_editor" ON "public"."growth_measurements"
    FOR INSERT TO "authenticated"
    WITH CHECK ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()
        AND ("updated_by" IS NULL OR "updated_by" = "auth"."uid"()));
CREATE POLICY "growth_measurements_update_editor" ON "public"."growth_measurements"
    FOR UPDATE TO "authenticated"
    USING ("public"."is_baby_admin"("baby_id")
        OR ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()))
    WITH CHECK (("public"."is_baby_admin"("baby_id")
        OR ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()))
        AND "updated_by" = "auth"."uid"());
CREATE POLICY "growth_measurements_delete_editor" ON "public"."growth_measurements"
    FOR DELETE TO "authenticated"
    USING ("public"."is_baby_admin"("baby_id")
        OR ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()));

DROP POLICY "vaccinations_insert_admin" ON "public"."vaccinations";
DROP POLICY "vaccinations_update_admin" ON "public"."vaccinations";
DROP POLICY "vaccinations_delete_admin" ON "public"."vaccinations";

CREATE POLICY "vaccinations_insert_editor" ON "public"."vaccinations"
    FOR INSERT TO "authenticated"
    WITH CHECK ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()
        AND ("updated_by" IS NULL OR "updated_by" = "auth"."uid"()));
CREATE POLICY "vaccinations_update_editor" ON "public"."vaccinations"
    FOR UPDATE TO "authenticated"
    USING ("public"."is_baby_admin"("baby_id")
        OR ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()))
    WITH CHECK (("public"."is_baby_admin"("baby_id")
        OR ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()))
        AND "updated_by" = "auth"."uid"());
CREATE POLICY "vaccinations_delete_editor" ON "public"."vaccinations"
    FOR DELETE TO "authenticated"
    USING ("public"."is_baby_admin"("baby_id")
        OR ("public"."is_baby_editor"("baby_id") AND "created_by" = "auth"."uid"()));

-- ---------------------------------------------------------------------------
-- Invitations carry the role the invitee gets. Existing rows become 'viewer'.
-- Admin is never granted by invitation (promotion on the members list only).
-- ---------------------------------------------------------------------------
ALTER TABLE "public"."invitations"
    ADD COLUMN "role" "public"."role" DEFAULT 'viewer' NOT NULL,
    ADD CONSTRAINT "invitations_role_not_admin" CHECK ("role" IN ('viewer', 'contributor'));
