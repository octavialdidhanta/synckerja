-- Agent uploads the images of a reference document (beats, motion graphics, samples, sheet).
--
-- A reference saved through MCP (catalog.reference.upsert) only names its laptop files: thumb, sample and sheet are
-- "_thumbs/<file>.jpg" next to the reference video. Until now the images were put in storage once by
-- scripts/catalog-bank/upload-catalog-reference-media.mjs with the service role, so a new reference stayed without
-- pictures in Content Studio. These two functions let the Agent do it with its own token:
--
--   agent_reference_media_todo  → every image a document names that has no storage path yet, with its storage path
--   agent_reference_media_done  → after the upload, write exactly that storage path into the document
--
-- The storage path is always <org>/thumbs/references/<external_id>/<file>, the same layout the script used, and
-- mcp_preview_catalog_reference_upsert keeps it on a later save as long as the laptop path stays the same.

CREATE OR REPLACE FUNCTION public.agent_reference_image_name(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $name$
  -- "_thumbs/refb_r1_00.jpg" → "refb_r1_00.jpg"; anything else (subfolders, "..", other extensions) → null.
  SELECT CASE
    WHEN p_value ~ '^_thumbs/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(jpg|jpeg)$' AND p_value NOT LIKE '%..%'
      THEN substr(p_value, length('_thumbs/') + 1)
  END;
$name$;

CREATE OR REPLACE FUNCTION public.agent_reference_media_items(p_org uuid, p_external_id text, p_doc jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $items$
DECLARE
  v_out jsonb := '[]'::jsonb;
  v_i integer;
  v_item jsonb;
  v_name text;
  v_base text := p_org::text || '/thumbs/references/' || p_external_id || '/';
BEGIN
  IF jsonb_typeof(p_doc->'beats') = 'array' THEN
    FOR v_i IN 0..jsonb_array_length(p_doc->'beats') - 1 LOOP
      v_item := p_doc->'beats'->v_i;
      CONTINUE WHEN jsonb_typeof(v_item) <> 'object' OR COALESCE(v_item->>'storage_path', '') <> '';
      v_name := public.agent_reference_image_name(v_item->>'thumb');
      CONTINUE WHEN v_name IS NULL;
      v_out := v_out || jsonb_build_object('list', 'beats', 'index', v_i, 'field', 'storage_path', 'file', v_name, 'path', v_base || v_name);
    END LOOP;
  END IF;

  IF jsonb_typeof(p_doc->'mg') = 'array' THEN
    FOR v_i IN 0..jsonb_array_length(p_doc->'mg') - 1 LOOP
      v_item := p_doc->'mg'->v_i;
      CONTINUE WHEN jsonb_typeof(v_item) <> 'object';
      v_name := public.agent_reference_image_name(v_item->>'thumb');
      IF v_name IS NOT NULL AND COALESCE(v_item->>'storage_path', '') = '' THEN
        v_out := v_out || jsonb_build_object('list', 'mg', 'index', v_i, 'field', 'storage_path', 'file', v_name, 'path', v_base || v_name);
      END IF;
      v_name := public.agent_reference_image_name(v_item->>'sample');
      IF v_name IS NOT NULL AND COALESCE(v_item->>'sample_storage_path', '') = '' THEN
        v_out := v_out || jsonb_build_object('list', 'mg', 'index', v_i, 'field', 'sample_storage_path', 'file', v_name, 'path', v_base || v_name);
      END IF;
    END LOOP;
  END IF;

  v_name := public.agent_reference_image_name(p_doc->>'sheet');
  IF v_name IS NOT NULL AND COALESCE(p_doc->>'sheet_storage_path', '') = '' THEN
    v_out := v_out || jsonb_build_object('list', NULL, 'index', NULL, 'field', 'sheet_storage_path', 'file', v_name, 'path', v_base || v_name);
  END IF;

  RETURN v_out;
END;
$items$;

-- Images still to upload, a few references at a time (oldest change first). p_skip: references whose files this
-- laptop does not have, so they do not block the ones after them.
CREATE OR REPLACE FUNCTION public.agent_reference_media_todo(p_token_id uuid, p_limit integer DEFAULT 3, p_skip text[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $todo$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'catalog');
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 3), 1), 10);
BEGIN
  RETURN (
    WITH pending AS (
      SELECT r.external_id, r.document->>'file' AS file, r.updated_at,
             public.agent_reference_media_items(v_org, r.external_id, r.document) AS items
      FROM public.catalog_references r
      WHERE r.organization_id = v_org
        AND NOT (r.external_id = ANY (COALESCE(p_skip, '{}'::text[])))
    )
    SELECT jsonb_build_object(
      'remaining', (SELECT count(*) FROM pending WHERE jsonb_array_length(items) > 0),
      'references', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('external_id', p.external_id, 'file', p.file, 'items', p.items) ORDER BY p.updated_at)
        FROM (SELECT * FROM pending WHERE jsonb_array_length(items) > 0 ORDER BY updated_at LIMIT v_limit) p
      ), '[]'::jsonb)
    )
  );
END;
$todo$;

-- After the uploads: write the storage paths. Only images the document still names, at exactly the path from todo.
CREATE OR REPLACE FUNCTION public.agent_reference_media_done(p_token_id uuid, p_external_id text, p_files text[])
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $done$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'catalog');
  v_doc jsonb;
  v_item jsonb;
  v_linked integer := 0;
BEGIN
  IF p_external_id IS NULL OR p_files IS NULL OR cardinality(p_files) > 200 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;

  SELECT document INTO v_doc
  FROM public.catalog_references
  WHERE organization_id = v_org AND external_id = p_external_id
  FOR UPDATE;
  IF v_doc IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;

  FOR v_item IN
    SELECT i FROM jsonb_array_elements(public.agent_reference_media_items(v_org, p_external_id, v_doc)) i
    WHERE i->>'file' = ANY (p_files)
  LOOP
    IF v_item->>'list' IS NULL THEN
      v_doc := jsonb_set(v_doc, ARRAY[v_item->>'field'], to_jsonb(v_item->>'path'), true);
    ELSE
      v_doc := jsonb_set(v_doc, ARRAY[v_item->>'list', v_item->>'index', v_item->>'field'], to_jsonb(v_item->>'path'), true);
    END IF;
    v_linked := v_linked + 1;
  END LOOP;

  IF v_linked > 0 THEN
    UPDATE public.catalog_references
    SET document = v_doc, updated_at = now()
    WHERE organization_id = v_org AND external_id = p_external_id;
  END IF;

  RETURN jsonb_build_object('external_id', p_external_id, 'linked', v_linked);
END;
$done$;

REVOKE ALL ON FUNCTION public.agent_reference_image_name(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_reference_media_items(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_reference_media_todo(uuid, integer, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_reference_media_todo(uuid, integer, text[]) TO service_role;
REVOKE ALL ON FUNCTION public.agent_reference_media_done(uuid, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_reference_media_done(uuid, text, text[]) TO service_role;
