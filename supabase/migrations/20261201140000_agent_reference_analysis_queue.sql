-- Synckerja Agent: queue for new reference videos (task "auto-analisa referensi", steps 1 + 6).
--
-- The Agent watches each organization's referensi folder. Every new video is reported here with its sha256, and
-- becomes one agent_jobs row of kind 'reference_analysis' (status queued → running → done/failed, like a render).
-- The same file content is never queued twice, even under another name, so it is never analysed (paid for) twice.
-- A file that already has a reference document (same file name) is reported back as analysed and gets no job.
--
-- Until now the only list of new files was the laptop's own folder listing (Content Studio asked the local Agent),
-- so MCP catalog.references.list answered "0 new" while files waited on the laptop. The list now also returns the
-- queued files with their status.
--
-- Render code reads agent_jobs too. The render claim and render.jobs.list now only see kind 'render', so an older
-- Agent never picks up a reference job as a render.

-- ── 1. Allow the new kind; one job per file content per organization.
ALTER TABLE public.agent_jobs DROP CONSTRAINT agent_jobs_kind_check;
ALTER TABLE public.agent_jobs
  ADD CONSTRAINT agent_jobs_kind_check CHECK (kind IN ('render', 'reference_analysis'));

ALTER TABLE public.agent_jobs
  ADD CONSTRAINT agent_jobs_reference_spec_check CHECK (
    kind <> 'reference_analysis'
    OR (
      COALESCE(spec->>'file_hash', '') ~ '^[0-9a-f]{64}$'
      AND char_length(COALESCE(spec->>'file', '')) BETWEEN 1 AND 200
    )
  );

CREATE UNIQUE INDEX agent_jobs_reference_hash_uidx
  ON public.agent_jobs (organization_id, (spec->>'file_hash'))
  WHERE kind = 'reference_analysis';

-- ── 2. Render paths only see render jobs.
CREATE OR REPLACE FUNCTION public.agent_job_claim(p_token_id uuid, p_device_key uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $claim$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'render');
  v_device uuid;
  v_job public.agent_jobs%ROWTYPE;
BEGIN
  SELECT id INTO v_device FROM public.agent_devices WHERE device_key = p_device_key;

  SELECT * INTO v_job
  FROM public.agent_jobs j
  WHERE j.organization_id = v_org
    AND j.kind = 'render'
    AND (
      (j.status = 'queued' AND j.next_attempt_at <= now())
      OR (j.status = 'running' AND COALESCE(j.heartbeat_at, j.claimed_at) < now() - public.agent_job_stale_after())
    )
  ORDER BY j.created_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_job.id IS NULL THEN
    RETURN jsonb_build_object('job', NULL);
  END IF;

  UPDATE public.agent_jobs SET
    status = 'running',
    attempts = attempts + 1,
    claim_token = gen_random_uuid(),
    claimed_by_device = v_device,
    claimed_at = now(),
    heartbeat_at = now(),
    progress = 0,
    stage = 'mulai',
    error = NULL,
    updated_at = now()
  WHERE id = v_job.id
  RETURNING * INTO v_job;

  RETURN jsonb_build_object('job', jsonb_build_object(
    'id', v_job.id,
    'claim_token', v_job.claim_token,
    'title', v_job.title,
    'plan_id', v_job.social_media_plan_id,
    'spec', v_job.spec,
    'attempt', v_job.attempts,
    'max_attempts', v_job.max_attempts
  ));
END;
$claim$;

CREATE OR REPLACE FUNCTION public.mcp_list_render_jobs(p_user_id uuid, p_organization_id uuid, p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $list_jobs$
BEGIN
  PERFORM public.mcp_footage_require_member(p_user_id, p_organization_id);
  RETURN jsonb_build_object('jobs', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'job_id', j.id, 'title', j.title, 'plan_id', j.social_media_plan_id, 'status', j.status,
      'stage', j.stage, 'progress', j.progress, 'attempts', j.attempts, 'error', j.error,
      'result', j.result, 'created_at', j.created_at, 'finished_at', j.finished_at
    ) ORDER BY j.created_at DESC)
    FROM (SELECT * FROM public.agent_jobs WHERE organization_id = p_organization_id AND kind = 'render'
          ORDER BY created_at DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50)) j
  ), '[]'::jsonb));
END;
$list_jobs$;

-- ── 3. Agent: report the videos in the referensi folder (scope "catalog").
--
-- p_files: [{ "file": "<name.mp4>", "hash": "<sha256 hex>", "size": <bytes> }, ...] (at most 100).
-- Answer per file: state 'analyzed' (a reference document has this file name; external_id given), or the job's
-- status ('queued', 'running', 'done', 'failed', 'cancelled') with job_id, or 'invalid' with a reason.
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
  v_job public.agent_jobs%ROWTYPE;
BEGIN
  IF jsonb_typeof(p_files) <> 'array' OR jsonb_array_length(p_files) > 100 THEN
    RAISE EXCEPTION 'invalid_input: files must be an array of at most 100' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_files) LOOP
    v_file := btrim(COALESCE(v_item->>'file', ''));
    v_hash := lower(COALESCE(v_item->>'hash', ''));
    v_size := CASE WHEN jsonb_typeof(v_item->'size') = 'number' THEN (v_item->>'size')::numeric::bigint END;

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
    SELECT r.external_id INTO v_ref
    FROM public.catalog_references r
    WHERE r.organization_id = v_org
      AND (lower(r.document->>'file') = lower(v_file) OR r.document->>'file_hash' = v_hash)
    ORDER BY r.updated_at DESC
    LIMIT 1;
    IF v_ref IS NOT NULL THEN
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

REVOKE ALL ON FUNCTION public.agent_reference_register(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_reference_register(uuid, jsonb) TO service_role;

-- ── 4. MCP catalog.references.list: also the files that are waiting, with their status.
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

COMMENT ON FUNCTION public.mcp_list_catalog_references(uuid, uuid) IS
  'MCP catalog.references.list. Session org only. Omits beats and motion graphics. pending: files the Agent reported that have no reference document yet.';
COMMENT ON FUNCTION public.agent_reference_register(uuid, jsonb) IS
  'Agent (scope catalog): report videos in the referensi folder; queues one reference_analysis job per new file content.';
