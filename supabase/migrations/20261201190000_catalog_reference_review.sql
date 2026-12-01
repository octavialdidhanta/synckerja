-- Reference documents: review status kept by the server (task "auto-analisa referensi", step 5).
--
-- document.status    'draft' (written by AI, not checked yet) or 'approved'. Missing = an older document, treated as
--                    approved.
-- document.file_hash sha256 of the video the document describes (from the Agent's referensi report).
-- document.analisa   facts about the analysis (approved_at/by, reanalyze_requested_at, later model/tokens/job).
--
-- These three keys are not part of what a writer sends. catalog.reference.upsert replaces the whole document, and
-- Content Studio may write the table directly (RLS: org members), so a trigger keeps them unless the write comes from
-- one of the functions below (transaction setting synckerja.reference_review = on):
--   * a new document starts as draft, linked to the file_hash of the Agent's job for the same file name;
--   * an update keeps status, file_hash and analisa of the saved document.
-- Approve and "Analisa ulang" are RPCs for org members. No new column on catalog_references.

-- ── 1. Trigger: status, file_hash and analisa only change through the review functions.
CREATE OR REPLACE FUNCTION public.catalog_references_guard_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $guard$
DECLARE
  v_hash text;
BEGIN
  IF COALESCE(current_setting('synckerja.reference_review', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.document IS NULL OR jsonb_typeof(NEW.document) <> 'object' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT j.spec->>'file_hash' INTO v_hash
    FROM public.agent_jobs j
    WHERE j.organization_id = NEW.organization_id
      AND j.kind = 'reference_analysis'
      AND lower(j.spec->>'file') = lower(COALESCE(NEW.document->>'file', ''))
    ORDER BY j.created_at DESC
    LIMIT 1;
    NEW.document := (NEW.document - 'status' - 'file_hash' - 'analisa')
      || jsonb_build_object('status', 'draft')
      || CASE WHEN v_hash IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('file_hash', v_hash) END;
  ELSE
    NEW.document := (NEW.document - 'status' - 'file_hash' - 'analisa')
      || jsonb_strip_nulls(jsonb_build_object(
        'status', OLD.document->'status',
        'file_hash', OLD.document->'file_hash',
        'analisa', OLD.document->'analisa'
      ));
  END IF;
  RETURN NEW;
END;
$guard$;

REVOKE ALL ON FUNCTION public.catalog_references_guard_review() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS catalog_references_guard_review ON public.catalog_references;
CREATE TRIGGER catalog_references_guard_review
  BEFORE INSERT OR UPDATE OF document ON public.catalog_references
  FOR EACH ROW EXECUTE FUNCTION public.catalog_references_guard_review();

-- ── 2. MCP upsert preview shows the same document that will be saved: the review keys of the saved document stay,
--       and any sent by the caller are dropped. The image-path logic is unchanged (renamed, not rewritten).
ALTER FUNCTION public.mcp_catalog_reference_keep_paths(jsonb, jsonb) RENAME TO mcp_catalog_reference_keep_images;

CREATE OR REPLACE FUNCTION public.mcp_catalog_reference_keep_paths(p_fresh jsonb, p_existing jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $keep$
DECLARE
  v_merged jsonb := public.mcp_catalog_reference_keep_images(p_fresh - 'status' - 'file_hash' - 'analisa', p_existing);
  v_review jsonb := '{}'::jsonb;
BEGIN
  IF p_existing IS NOT NULL AND jsonb_typeof(p_existing) = 'object' THEN
    v_review := jsonb_strip_nulls(jsonb_build_object(
      'status', p_existing->'status',
      'file_hash', p_existing->'file_hash',
      'analisa', p_existing->'analisa'
    ));
  END IF;
  RETURN jsonb_set(v_merged, '{document}', (v_merged->'document') || v_review, false);
END;
$keep$;

REVOKE ALL ON FUNCTION public.mcp_catalog_reference_keep_paths(jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- ── 3. Approve (Content Studio). Any active member of the organization, like the table's own RLS.
CREATE OR REPLACE FUNCTION public.catalog_reference_approve(p_organization_id uuid, p_external_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $approve$
DECLARE
  v_row public.catalog_references%ROWTYPE;
BEGIN
  PERFORM public.mcp_catalog_require_member(auth.uid(), p_organization_id);
  SELECT * INTO v_row FROM public.catalog_references
  WHERE organization_id = p_organization_id AND external_id = p_external_id
  FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('synckerja.reference_review', 'on', true);
  UPDATE public.catalog_references SET
    document = document
      || jsonb_build_object('status', 'approved')
      || jsonb_build_object('analisa',
           COALESCE(CASE WHEN jsonb_typeof(document->'analisa') = 'object' THEN document->'analisa' END, '{}'::jsonb)
           || jsonb_build_object('approved_at', now(), 'approved_by', auth.uid()))
  WHERE id = v_row.id;
  PERFORM set_config('synckerja.reference_review', 'off', true);

  RETURN jsonb_build_object('external_id', p_external_id, 'status', 'approved');
END;
$approve$;

REVOKE ALL ON FUNCTION public.catalog_reference_approve(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.catalog_reference_approve(uuid, text) TO authenticated;

-- ── 4. "Analisa ulang": queue the document's video for analysis again (needs file_hash, i.e. the Agent reported the
--       file). The saved document stays until the new result arrives.
CREATE OR REPLACE FUNCTION public.catalog_reference_reanalyze(p_organization_id uuid, p_external_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $reanalyze$
DECLARE
  v_row public.catalog_references%ROWTYPE;
  v_hash text;
  v_file text;
  v_job public.agent_jobs%ROWTYPE;
BEGIN
  PERFORM public.mcp_catalog_require_member(auth.uid(), p_organization_id);
  SELECT * INTO v_row FROM public.catalog_references
  WHERE organization_id = p_organization_id AND external_id = p_external_id
  FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  v_hash := v_row.document->>'file_hash';
  v_file := btrim(COALESCE(v_row.document->>'file', ''));
  IF COALESCE(v_hash, '') !~ '^[0-9a-f]{64}$' OR char_length(v_file) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'not_reported: Agent belum melaporkan file video referensi ini' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_job FROM public.agent_jobs
  WHERE organization_id = p_organization_id AND kind = 'reference_analysis' AND spec->>'file_hash' = v_hash
  FOR UPDATE;

  IF v_job.id IS NULL THEN
    INSERT INTO public.agent_jobs (organization_id, kind, title, spec, status, stage, max_attempts, created_by)
    VALUES (
      p_organization_id, 'reference_analysis', left('Analisa ulang: ' || v_file, 200),
      jsonb_build_object('file', v_file, 'file_hash', v_hash, 'external_id', p_external_id),
      'queued', 'antri', 2, auth.uid()
    )
    RETURNING * INTO v_job;
  ELSIF v_job.status IN ('queued', 'running') THEN
    RETURN jsonb_build_object('external_id', p_external_id, 'job_id', v_job.id, 'status', v_job.status);
  ELSE
    UPDATE public.agent_jobs SET
      status = 'queued',
      stage = 'antri',
      progress = 0,
      attempts = 0,
      error = NULL,
      next_attempt_at = now(),
      claim_token = NULL,
      claimed_at = NULL,
      heartbeat_at = NULL,
      finished_at = NULL,
      title = left('Analisa ulang: ' || v_file, 200),
      spec = spec || jsonb_build_object('file', v_file, 'external_id', p_external_id),
      updated_at = now()
    WHERE id = v_job.id
    RETURNING * INTO v_job;
  END IF;

  PERFORM set_config('synckerja.reference_review', 'on', true);
  UPDATE public.catalog_references SET
    document = document || jsonb_build_object('analisa',
      COALESCE(CASE WHEN jsonb_typeof(document->'analisa') = 'object' THEN document->'analisa' END, '{}'::jsonb)
      || jsonb_build_object('reanalyze_requested_at', now(), 'reanalyze_requested_by', auth.uid()))
  WHERE id = v_row.id;
  PERFORM set_config('synckerja.reference_review', 'off', true);

  RETURN jsonb_build_object('external_id', p_external_id, 'job_id', v_job.id, 'status', v_job.status);
END;
$reanalyze$;

REVOKE ALL ON FUNCTION public.catalog_reference_reanalyze(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.catalog_reference_reanalyze(uuid, text) TO authenticated;

-- ── 5. Agent register: a video that already has a document also gives that document its file_hash (once), so
--       "Analisa ulang" works for documents saved by hand. Same function as 20261201140000 plus that step.
CREATE OR REPLACE FUNCTION public.agent_reference_register(p_token_id uuid, p_files jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public'
AS $register$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'catalog');
  v_out jsonb := '[]'::jsonb;
  v_item jsonb;
  v_file text;
  v_hash text;
  v_size bigint;
  v_ref text;
  v_ref_id uuid;
  v_ref_hash text;
  v_job public.agent_jobs%ROWTYPE;
BEGIN
  IF jsonb_typeof(p_files) <> 'array' OR jsonb_array_length(p_files) > 100 THEN
    RAISE EXCEPTION 'invalid_input: files must be an array of at most 100' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_files) LOOP
    v_file := btrim(COALESCE(v_item->>'file', ''));
    v_hash := lower(COALESCE(v_item->>'hash', ''));
    v_size := CASE WHEN jsonb_typeof(v_item->'size') = 'number' THEN (v_item->>'size')::numeric::bigint END;
    v_ref := NULL;
    v_ref_id := NULL;
    v_ref_hash := NULL;

    IF char_length(v_file) NOT BETWEEN 1 AND 200
       OR v_file ~ '[/\\]' OR v_file LIKE '%..%'
       OR v_file !~* '\.(mp4|mov|m4v|webm|mkv)$' THEN
      v_out := v_out || jsonb_build_object('file', left(v_file, 200), 'state', 'invalid', 'reason', 'file');
      CONTINUE;
    END IF;
    IF v_hash !~ '^[0-9a-f]{64}$' THEN
      v_out := v_out || jsonb_build_object('file', v_file, 'state', 'invalid', 'reason', 'hash');
      CONTINUE;
    END IF;

    -- Already analysed (by hand or by the Agent): same file name, or the same content saved with its hash.
    SELECT r.external_id, r.id, r.document->>'file_hash' INTO v_ref, v_ref_id, v_ref_hash
    FROM public.catalog_references r
    WHERE r.organization_id = v_org
      AND (lower(r.document->>'file') = lower(v_file) OR r.document->>'file_hash' = v_hash)
    ORDER BY r.updated_at DESC
    LIMIT 1;
    IF v_ref IS NOT NULL THEN
      IF v_ref_hash IS NULL THEN
        PERFORM set_config('synckerja.reference_review', 'on', true);
        UPDATE public.catalog_references SET document = document || jsonb_build_object('file_hash', v_hash)
        WHERE id = v_ref_id;
        PERFORM set_config('synckerja.reference_review', 'off', true);
      END IF;
      v_out := v_out || jsonb_build_object('file', v_file, 'hash', v_hash, 'state', 'analyzed', 'external_id', v_ref);
      CONTINUE;
    END IF;

    SELECT * INTO v_job
    FROM public.agent_jobs j
    WHERE j.organization_id = v_org AND j.kind = 'reference_analysis' AND j.spec->>'file_hash' = v_hash
    FOR UPDATE;

    IF v_job.id IS NULL THEN
      INSERT INTO public.agent_jobs (organization_id, kind, title, spec, status, stage, max_attempts)
      VALUES (
        v_org,
        'reference_analysis',
        left('Analisa referensi: ' || v_file, 200),
        jsonb_build_object('file', v_file, 'file_hash', v_hash, 'size_bytes', v_size),
        'queued',
        'antri',
        2
      )
      ON CONFLICT DO NOTHING
      RETURNING * INTO v_job;
      IF v_job.id IS NULL THEN
        -- Another report of the same content won the race.
        SELECT * INTO v_job FROM public.agent_jobs j
        WHERE j.organization_id = v_org AND j.kind = 'reference_analysis' AND j.spec->>'file_hash' = v_hash;
      END IF;
    ELSIF v_job.spec->>'file' IS DISTINCT FROM v_file AND v_job.status IN ('queued', 'failed', 'cancelled') THEN
      -- Renamed on the laptop before analysis: follow the new name, keep the one job.
      UPDATE public.agent_jobs SET
        spec = spec || jsonb_build_object('file', v_file),
        title = left('Analisa referensi: ' || v_file, 200),
        updated_at = now()
      WHERE id = v_job.id
      RETURNING * INTO v_job;
    END IF;

    v_out := v_out || jsonb_build_object(
      'file', v_file, 'hash', v_hash, 'state', v_job.status, 'job_id', v_job.id, 'error', v_job.error
    );
  END LOOP;

  RETURN jsonb_build_object('files', v_out);
END;
$register$;

-- ── 6. MCP catalog.references.list: review status per reference (missing = approved, an older document).
CREATE OR REPLACE FUNCTION public.mcp_list_catalog_references(
  p_user_id uuid,
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $list_refs$
DECLARE
  v_rows jsonb;
  v_pending jsonb;
BEGIN
  PERFORM public.mcp_catalog_require_member(p_user_id, p_organization_id);

  SELECT COALESCE(jsonb_agg(item.payload ORDER BY item.external_id), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      r.external_id,
      jsonb_build_object(
        'id', r.external_id,
        'title', r.document->>'judul',
        'file', r.document->>'file',
        'creator', r.document->>'kreator',
        'status', CASE WHEN r.document->>'status' = 'draft' THEN 'draft' ELSE 'approved' END,
        'has_voice', CASE WHEN jsonb_typeof(r.document->'ada_vo') = 'boolean' THEN r.document->'ada_vo' ELSE 'false'::jsonb END,
        'beat_count', CASE
          WHEN jsonb_typeof(r.document->'beats') = 'array' THEN jsonb_array_length(r.document->'beats')
          ELSE 0
        END,
        'motion_count', CASE
          WHEN jsonb_typeof(r.document->'mg') = 'array' THEN jsonb_array_length(r.document->'mg')
          ELSE 0
        END
      ) AS payload
    FROM public.catalog_references r
    WHERE r.organization_id = p_organization_id
  ) item;

  -- Files the Agent reported that have no reference document yet.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'file', j.spec->>'file',
      'status', j.status,
      'error', j.error,
      'job_id', j.id,
      'reported_at', j.created_at
    ) ORDER BY j.created_at), '[]'::jsonb)
  INTO v_pending
  FROM public.agent_jobs j
  WHERE j.organization_id = p_organization_id
    AND j.kind = 'reference_analysis'
    AND j.status <> 'cancelled'
    AND NOT EXISTS (
      SELECT 1 FROM public.catalog_references r
      WHERE r.organization_id = j.organization_id
        AND (lower(r.document->>'file') = lower(j.spec->>'file') OR r.document->>'file_hash' = j.spec->>'file_hash')
    );

  RETURN jsonb_build_object(
    'total', COALESCE(jsonb_array_length(v_rows), 0),
    'references', COALESCE(v_rows, '[]'::jsonb),
    'pending_total', jsonb_array_length(v_pending),
    'pending', v_pending
  );
END;
$list_refs$;

COMMENT ON FUNCTION public.catalog_reference_approve(uuid, text) IS
  'Content Studio: mark one reference document approved (document.status). Org members.';
COMMENT ON FUNCTION public.catalog_reference_reanalyze(uuid, text) IS
  'Content Studio "Analisa ulang": queue the reference video for analysis again (needs document.file_hash). Org members.';
COMMENT ON FUNCTION public.catalog_references_guard_review() IS
  'Keeps document.status, file_hash and analisa unless the write comes from the review functions; new documents start as draft.';
