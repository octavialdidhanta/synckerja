-- Talent catalog: one person and their photos. No sections or areas.
-- file_path is the Flow name (foto/talent/...). storage_path is the catalog-media object.

CREATE TABLE public.catalog_talents (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  external_id text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT catalog_talents_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT catalog_talents_org_external_id_key UNIQUE (organization_id, external_id),
  CONSTRAINT catalog_talents_external_id_check CHECK (
    external_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND char_length(external_id) <= 80
  ),
  CONSTRAINT catalog_talents_name_check CHECK (
    char_length(btrim(name)) > 0
    AND char_length(name) <= 200
  )
);

COMMENT ON TABLE public.catalog_talents IS
  'People who can appear in a shot. Expression stays in Gaya talent.';

CREATE INDEX catalog_talents_org_idx
  ON public.catalog_talents (organization_id);

CREATE TRIGGER update_catalog_talents_updated_at
  BEFORE UPDATE ON public.catalog_talents
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.catalog_talent_photos (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  talent_id uuid NOT NULL,
  file_path text NOT NULL,
  label text NOT NULL,
  ref text,
  storage_path text,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT catalog_talent_photos_talent_org_fkey
    FOREIGN KEY (talent_id, organization_id)
    REFERENCES public.catalog_talents (id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT catalog_talent_photos_talent_position UNIQUE (talent_id, position),
  CONSTRAINT catalog_talent_photos_path_check CHECK (
    char_length(btrim(file_path)) > 0
    AND char_length(file_path) <= 500
    AND file_path ~ '^foto/talent/[0-9a-f-]+\.(jpg|png|webp)$'
  ),
  CONSTRAINT catalog_talent_photos_label_check CHECK (
    char_length(btrim(label)) > 0
    AND char_length(label) <= 500
  ),
  CONSTRAINT catalog_talent_photos_ref_check CHECK (ref IS NULL OR char_length(ref) <= 200),
  CONSTRAINT catalog_talent_photos_storage_path_check CHECK (
    storage_path IS NULL
    OR (
      char_length(storage_path) <= 500
      AND storage_path ~ (
        '^' || organization_id::text || '/photos/' || id::text || '\.(jpg|jpeg|png|webp)$'
      )
    )
  ),
  CONSTRAINT catalog_talent_photos_position_check CHECK (position >= 0)
);

COMMENT ON COLUMN public.catalog_talent_photos.ref IS
  'Short place in the frame, such as the man on the left. Not hair or clothes.';
COMMENT ON COLUMN public.catalog_talent_photos.file_path IS
  'Flow file name. Bytes live at storage_path.';

CREATE INDEX catalog_talent_photos_org_talent_idx
  ON public.catalog_talent_photos (organization_id, talent_id);

ALTER TABLE public.catalog_talents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_talent_photos ENABLE ROW LEVEL SECURITY;

CREATE POLICY catalog_talents_org ON public.catalog_talents
  FOR ALL TO authenticated
  USING (organization_id IN (SELECT public.user_organization_ids()))
  WITH CHECK (organization_id IN (SELECT public.user_organization_ids()));

CREATE POLICY catalog_talent_photos_org ON public.catalog_talent_photos
  FOR ALL TO authenticated
  USING (organization_id IN (SELECT public.user_organization_ids()))
  WITH CHECK (organization_id IN (SELECT public.user_organization_ids()));

REVOKE ALL ON TABLE public.catalog_talents FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.catalog_talent_photos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalog_talents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalog_talent_photos TO authenticated;
GRANT ALL ON TABLE public.catalog_talents TO service_role;
GRANT ALL ON TABLE public.catalog_talent_photos TO service_role;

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
        ), '[]'::jsonb)
      ) AS payload
    FROM public.catalog_talents t
    WHERE t.organization_id = p_organization_id
  ) item;

  RETURN jsonb_build_object(
    'total', COALESCE(jsonb_array_length(v_talents), 0),
    'talents', COALESCE(v_talents, '[]'::jsonb)
  );
END;
$list_talents$;

REVOKE ALL ON FUNCTION public.mcp_list_catalog_talents(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mcp_list_catalog_talents(uuid, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_list_catalog_talents(uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.mcp_list_catalog_talents(uuid, uuid) IS
  'MCP catalog.talent.list. Session org only. Photos include file_path and storage_path.';
