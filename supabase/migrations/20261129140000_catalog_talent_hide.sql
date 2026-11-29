-- Hide a talent name or photo for 30 days. Storage stays until the existing purge script.

ALTER TABLE public.catalog_talents
  ADD COLUMN deleted_at timestamptz;

ALTER TABLE public.catalog_talent_photos
  ADD COLUMN deleted_at timestamptz;

COMMENT ON COLUMN public.catalog_talents.deleted_at IS
  'Hidden from the talent list. Restorable for 30 days. The row is removed only after its photos are purged.';
COMMENT ON COLUMN public.catalog_talent_photos.deleted_at IS
  'Hidden from the talent list. The catalog-media object stays until purge.';

-- A hidden name must not block a new person with the same slug.
ALTER TABLE public.catalog_talents
  DROP CONSTRAINT catalog_talents_org_external_id_key;

CREATE UNIQUE INDEX catalog_talents_org_external_live_idx
  ON public.catalog_talents (organization_id, external_id)
  WHERE deleted_at IS NULL;

-- A hidden photo keeps its position. A new photo may reuse that number.
ALTER TABLE public.catalog_talent_photos
  DROP CONSTRAINT catalog_talent_photos_talent_position;

CREATE UNIQUE INDEX catalog_talent_photos_live_position_idx
  ON public.catalog_talent_photos (talent_id, position)
  WHERE deleted_at IS NULL;

CREATE INDEX catalog_talents_hidden_idx
  ON public.catalog_talents (organization_id, deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX catalog_talent_photos_hidden_idx
  ON public.catalog_talent_photos (organization_id, deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.catalog_talent_guard_restore()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $guard$
BEGIN
  IF OLD.deleted_at IS NOT NULL
     AND NEW.deleted_at IS NULL
     AND OLD.deleted_at <= now() - make_interval(secs => 2592000) THEN
    RAISE EXCEPTION 'restore_expired' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$guard$;

REVOKE ALL ON FUNCTION public.catalog_talent_guard_restore() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER catalog_talents_guard_restore
  BEFORE UPDATE ON public.catalog_talents
  FOR EACH ROW
  EXECUTE FUNCTION public.catalog_talent_guard_restore();

CREATE TRIGGER catalog_talent_photos_guard_restore
  BEFORE UPDATE ON public.catalog_talent_photos
  FOR EACH ROW
  EXECUTE FUNCTION public.catalog_talent_guard_restore();

-- Members can hide and restore. They cannot hard-delete a person.
-- A photo row may be deleted only before its file is stored (a failed upload).
DROP POLICY catalog_talents_org ON public.catalog_talents;
DROP POLICY catalog_talent_photos_org ON public.catalog_talent_photos;

CREATE POLICY catalog_talents_select ON public.catalog_talents
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.user_organization_ids()));

CREATE POLICY catalog_talents_insert ON public.catalog_talents
  FOR INSERT TO authenticated
  WITH CHECK (organization_id IN (SELECT public.user_organization_ids()));

CREATE POLICY catalog_talents_update ON public.catalog_talents
  FOR UPDATE TO authenticated
  USING (organization_id IN (SELECT public.user_organization_ids()))
  WITH CHECK (organization_id IN (SELECT public.user_organization_ids()));

REVOKE DELETE ON TABLE public.catalog_talents FROM authenticated;

CREATE POLICY catalog_talent_photos_select ON public.catalog_talent_photos
  FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.user_organization_ids()));

CREATE POLICY catalog_talent_photos_insert ON public.catalog_talent_photos
  FOR INSERT TO authenticated
  WITH CHECK (organization_id IN (SELECT public.user_organization_ids()));

CREATE POLICY catalog_talent_photos_update ON public.catalog_talent_photos
  FOR UPDATE TO authenticated
  USING (organization_id IN (SELECT public.user_organization_ids()))
  WITH CHECK (organization_id IN (SELECT public.user_organization_ids()));

CREATE POLICY catalog_talent_photos_delete_unfinished ON public.catalog_talent_photos
  FOR DELETE TO authenticated
  USING (
    organization_id IN (SELECT public.user_organization_ids())
    AND storage_path IS NULL
  );

CREATE OR REPLACE FUNCTION public.mcp_list_catalog_talents(
  p_user_id uuid,
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $list_talents$
DECLARE
  v_talents jsonb;
BEGIN
  PERFORM public.mcp_catalog_require_member(p_user_id, p_organization_id);

  SELECT COALESCE(jsonb_agg(item.payload ORDER BY item.name), '[]'::jsonb)
  INTO v_talents
  FROM (
    SELECT
      t.name,
      jsonb_build_object(
        'id', t.external_id,
        'name', t.name,
        'photos', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'file_path', p.file_path,
              'label', p.label,
              'ref', p.ref,
              'storage_path', p.storage_path,
              'position', p.position
            )
            ORDER BY p.position
          )
          FROM public.catalog_talent_photos p
          WHERE p.talent_id = t.id
            AND p.organization_id = t.organization_id
            AND p.deleted_at IS NULL
        ), '[]'::jsonb)
      ) AS payload
    FROM public.catalog_talents t
    WHERE t.organization_id = p_organization_id
      AND t.deleted_at IS NULL
  ) item;

  RETURN jsonb_build_object(
    'total', COALESCE(jsonb_array_length(v_talents), 0),
    'talents', COALESCE(v_talents, '[]'::jsonb)
  );
END;
$list_talents$;

COMMENT ON FUNCTION public.mcp_list_catalog_talents(uuid, uuid) IS
  'MCP catalog.talent.list. Session org only. Hidden names and photos are left out.';

-- Purge lists rows and then deletes those rows. It does not delete storage.
CREATE OR REPLACE FUNCTION public.mcp_catalog_media_purge_plan(p_grace_seconds integer DEFAULT 2592000)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $purge_plan$
DECLARE
  v_grace interval;
  v_footage jsonb;
  v_menu jsonb;
  v_location jsonb;
  v_talent jsonb;
  v_references jsonb;
BEGIN
  IF p_grace_seconds IS NULL OR p_grace_seconds < 0 OR p_grace_seconds > 31622400 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;
  v_grace := make_interval(secs => p_grace_seconds);

  SELECT COALESCE(jsonb_agg(item.obj), '[]'::jsonb)
  INTO v_footage
  FROM (
    SELECT jsonb_build_object(
      'id', a.id,
      'organization_id', a.organization_id,
      'paths', public.catalog_footage_storage_paths(a.id, a.organization_id)
    ) AS obj
    FROM public.footage_assets a
    WHERE a.deleted_at IS NOT NULL
      AND a.deleted_at <= now() - v_grace
    ORDER BY a.deleted_at
    LIMIT 200
  ) item;

  SELECT COALESCE(jsonb_agg(item.obj), '[]'::jsonb)
  INTO v_menu
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'organization_id', p.organization_id,
      'paths', CASE
        WHEN p.storage_path IS NULL THEN '[]'::jsonb
        ELSE jsonb_build_array(p.storage_path)
      END
    ) AS obj
    FROM public.catalog_menu_photos p
    WHERE p.deleted_at IS NOT NULL
      AND p.deleted_at <= now() - v_grace
    ORDER BY p.deleted_at
    LIMIT 200
  ) item;

  SELECT COALESCE(jsonb_agg(item.obj), '[]'::jsonb)
  INTO v_location
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'organization_id', p.organization_id,
      'paths', CASE
        WHEN p.storage_path IS NULL THEN '[]'::jsonb
        ELSE jsonb_build_array(p.storage_path)
      END
    ) AS obj
    FROM public.catalog_location_photos p
    WHERE p.deleted_at IS NOT NULL
      AND p.deleted_at <= now() - v_grace
    ORDER BY p.deleted_at
    LIMIT 200
  ) item;

  SELECT COALESCE(jsonb_agg(item.obj), '[]'::jsonb)
  INTO v_talent
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'organization_id', p.organization_id,
      'paths', CASE
        WHEN p.storage_path IS NULL THEN '[]'::jsonb
        ELSE jsonb_build_array(p.storage_path)
      END
    ) AS obj
    FROM public.catalog_talent_photos p
    WHERE p.deleted_at IS NOT NULL
      AND p.deleted_at <= now() - v_grace
    ORDER BY p.deleted_at
    LIMIT 200
  ) item;

  SELECT COALESCE(jsonb_agg(item.obj), '[]'::jsonb)
  INTO v_references
  FROM (
    SELECT jsonb_build_object(
      'id', t.id,
      'organization_id', t.organization_id,
      'paths', to_jsonb(t.object_paths)
    ) AS obj
    FROM public.catalog_media_tombstones t
    WHERE t.restored_at IS NULL
      AND t.purged_at IS NULL
      AND t.deleted_at <= now() - v_grace
    ORDER BY t.deleted_at
    LIMIT 200
  ) item;

  RETURN jsonb_build_object(
    'footage', v_footage,
    'menu_photos', v_menu,
    'location_photos', v_location,
    'talent_photos', v_talent,
    'reference_images', v_references
  );
END;
$purge_plan$;

CREATE OR REPLACE FUNCTION public.mcp_catalog_media_purge_commit(
  p_ids jsonb,
  p_grace_seconds integer DEFAULT 2592000
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $purge_commit$
DECLARE
  v_grace interval;
  v_footage integer := 0;
  v_menu integer := 0;
  v_location integer := 0;
  v_talent integer := 0;
  v_names integer := 0;
  v_references integer := 0;
BEGIN
  IF p_ids IS NULL OR jsonb_typeof(p_ids) <> 'object'
     OR p_grace_seconds IS NULL OR p_grace_seconds < 0 OR p_grace_seconds > 31622400 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;
  v_grace := make_interval(secs => p_grace_seconds);

  DELETE FROM public.footage_assets a
  WHERE a.deleted_at IS NOT NULL
    AND a.deleted_at <= now() - v_grace
    AND a.id IN (
      SELECT value::uuid
      FROM jsonb_array_elements_text(COALESCE(p_ids->'footage', '[]'::jsonb))
    );
  GET DIAGNOSTICS v_footage = ROW_COUNT;

  DELETE FROM public.catalog_menu_photos p
  WHERE p.deleted_at IS NOT NULL
    AND p.deleted_at <= now() - v_grace
    AND p.id IN (
      SELECT value::uuid
      FROM jsonb_array_elements_text(COALESCE(p_ids->'menu_photos', '[]'::jsonb))
    );
  GET DIAGNOSTICS v_menu = ROW_COUNT;

  DELETE FROM public.catalog_location_photos p
  WHERE p.deleted_at IS NOT NULL
    AND p.deleted_at <= now() - v_grace
    AND p.id IN (
      SELECT value::uuid
      FROM jsonb_array_elements_text(COALESCE(p_ids->'location_photos', '[]'::jsonb))
    );
  GET DIAGNOSTICS v_location = ROW_COUNT;

  DELETE FROM public.catalog_talent_photos p
  WHERE p.deleted_at IS NOT NULL
    AND p.deleted_at <= now() - v_grace
    AND p.id IN (
      SELECT value::uuid
      FROM jsonb_array_elements_text(COALESCE(p_ids->'talent_photos', '[]'::jsonb))
    );
  GET DIAGNOSTICS v_talent = ROW_COUNT;

  -- A hidden name goes only after every photo row is gone, so its files were already removed.
  DELETE FROM public.catalog_talents t
  WHERE t.deleted_at IS NOT NULL
    AND t.deleted_at <= now() - v_grace
    AND NOT EXISTS (
      SELECT 1
      FROM public.catalog_talent_photos p
      WHERE p.talent_id = t.id
        AND p.organization_id = t.organization_id
    );
  GET DIAGNOSTICS v_names = ROW_COUNT;

  UPDATE public.catalog_media_tombstones t
  SET purged_at = now()
  WHERE t.restored_at IS NULL
    AND t.purged_at IS NULL
    AND t.deleted_at <= now() - v_grace
    AND t.id IN (
      SELECT value::uuid
      FROM jsonb_array_elements_text(COALESCE(p_ids->'reference_images', '[]'::jsonb))
    );
  GET DIAGNOSTICS v_references = ROW_COUNT;

  RETURN jsonb_build_object(
    'footage', v_footage,
    'menu_photos', v_menu,
    'location_photos', v_location,
    'talent_photos', v_talent,
    'talent_names', v_names,
    'reference_images', v_references
  );
END;
$purge_commit$;

COMMENT ON FUNCTION public.mcp_catalog_media_purge_plan(integer) IS
  'Lists soft-deleted catalog media past the grace period, including talent photos. Does not delete rows or storage objects.';
COMMENT ON FUNCTION public.mcp_catalog_media_purge_commit(jsonb, integer) IS
  'Deletes rows that are still past the grace period, then a hidden talent name with no photo rows left. Does not delete storage objects.';
