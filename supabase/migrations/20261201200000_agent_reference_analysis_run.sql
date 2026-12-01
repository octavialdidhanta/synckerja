-- Synckerja Agent runs reference analyses (task "auto-analisa referensi", steps 4 + 7).
--
-- The Agent claims a queued reference_analysis job (scope "catalog"), gets the organization's context with it
-- (products, locations with areas, approved claims), analyses the video on the laptop with the owner's Anthropic key,
-- and sends the reference document back. The server saves it as a draft (document.status), with file_hash and the
-- analysis facts (model, tokens, cost) in document.analisa; the same usage stays on agent_jobs.result so it can be
-- summed per organization. No new column.
--
-- external_id: the one the job names ("Analisa ulang"), else the document already saved for this file (same name or
-- hash), else the next free r<n>.

-- ── 1. Claim (oldest queued, or a running one whose heartbeat stopped).
CREATE OR REPLACE FUNCTION public.agent_reference_job_claim(p_token_id uuid, p_device_key uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $claim$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'catalog');
  v_device uuid;
  v_job public.agent_jobs%ROWTYPE;
  v_context jsonb;
BEGIN
  SELECT id INTO v_device FROM public.agent_devices WHERE device_key = p_device_key;

  SELECT * INTO v_job
  FROM public.agent_jobs j
  WHERE j.organization_id = v_org
    AND j.kind = 'reference_analysis'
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

  SELECT jsonb_build_object(
    'organization', (SELECT jsonb_build_object('name', o.company_name, 'industry', o.industry) FROM public.organizations o WHERE o.id = v_org),
    'products', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', m.external_id, 'name', m.name, 'aliases', COALESCE(to_jsonb(m.aliases), '[]'::jsonb)) ORDER BY m.name)
      FROM public.catalog_menus m WHERE m.organization_id = v_org
    ), '[]'::jsonb),
    'locations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.external_id, 'name', l.name, 'label', l.label,
        'areas', COALESCE((SELECT jsonb_agg(a.name ORDER BY a.position) FROM public.catalog_location_areas a WHERE a.location_id = l.id), '[]'::jsonb)
      ) ORDER BY l.name)
      FROM public.catalog_locations l WHERE l.organization_id = v_org
    ), '[]'::jsonb),
    'claims', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('code', c.code, 'text', c.text) ORDER BY c.seq)
      FROM public.product_claims c
      WHERE c.organization_id = v_org AND c.status = 'approved' AND (c.valid_until IS NULL OR c.valid_until >= current_date)
    ), '[]'::jsonb)
  ) INTO v_context;

  RETURN jsonb_build_object(
    'job', jsonb_build_object(
      'id', v_job.id,
      'claim_token', v_job.claim_token,
      'spec', v_job.spec,
      'attempt', v_job.attempts,
      'max_attempts', v_job.max_attempts
    ),
    'context', v_context
  );
END;
$claim$;

-- ── 2. Heartbeat / progress. continue=false when the job was cancelled or taken over.
CREATE OR REPLACE FUNCTION public.agent_reference_job_progress(
  p_token_id uuid, p_job_id uuid, p_claim_token uuid, p_progress integer, p_stage text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $progress$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'catalog');
  v_status text;
BEGIN
  UPDATE public.agent_jobs SET
    progress = LEAST(GREATEST(COALESCE(p_progress, progress), 0), 100),
    stage = COALESCE(left(p_stage, 80), stage),
    heartbeat_at = now(),
    updated_at = now()
  WHERE id = p_job_id AND organization_id = v_org AND kind = 'reference_analysis'
    AND claim_token = p_claim_token AND status = 'running'
  RETURNING status INTO v_status;
  RETURN jsonb_build_object('continue', v_status IS NOT NULL);
END;
$progress$;

-- ── 3. Finish: ok → document saved as draft + job done; not ok → retry once (10 min) unless final, else failed.
CREATE OR REPLACE FUNCTION public.agent_reference_job_finish(
  p_token_id uuid, p_job_id uuid, p_claim_token uuid, p_ok boolean,
  p_document jsonb, p_usage jsonb, p_error text, p_final boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $finish$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'catalog');
  v_job public.agent_jobs%ROWTYPE;
  v_usage jsonb;
  v_id text;
  v_existing public.catalog_references%ROWTYPE;
  v_doc jsonb;
  v_retry boolean;
BEGIN
  SELECT * INTO v_job FROM public.agent_jobs
  WHERE id = p_job_id AND organization_id = v_org AND kind = 'reference_analysis'
    AND claim_token = p_claim_token AND status = 'running'
  FOR UPDATE;
  IF v_job.id IS NULL THEN
    RETURN jsonb_build_object('accepted', false);
  END IF;

  v_usage := CASE WHEN jsonb_typeof(p_usage) = 'object' AND octet_length(p_usage::text) <= 4000 THEN p_usage ELSE '{}'::jsonb END;

  IF NOT COALESCE(p_ok, false) THEN
    v_retry := NOT COALESCE(p_final, false) AND v_job.attempts < v_job.max_attempts;
    UPDATE public.agent_jobs SET
      status = CASE WHEN v_retry THEN 'queued' ELSE 'failed' END,
      stage = CASE WHEN v_retry THEN 'menunggu coba lagi' ELSE 'gagal' END,
      next_attempt_at = now() + interval '10 minutes',
      claim_token = NULL,
      finished_at = CASE WHEN v_retry THEN NULL ELSE now() END,
      result = COALESCE(result, '{}'::jsonb) || jsonb_build_object('usage', v_usage),
      error = left(COALESCE(p_error, 'gagal'), 2000),
      updated_at = now()
    WHERE id = v_job.id
    RETURNING * INTO v_job;
    RETURN jsonb_build_object('accepted', true, 'status', v_job.status);
  END IF;

  IF p_document IS NULL OR jsonb_typeof(p_document) <> 'object' THEN
    RAISE EXCEPTION 'invalid_input: document' USING ERRCODE = '22023';
  END IF;

  -- Which reference this is.
  v_id := NULLIF(v_job.spec->>'external_id', '');
  IF v_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.catalog_references
    WHERE organization_id = v_org AND external_id = v_id FOR UPDATE;
  END IF;
  IF v_existing.id IS NULL THEN
    SELECT * INTO v_existing FROM public.catalog_references r
    WHERE r.organization_id = v_org
      AND (r.document->>'file_hash' = v_job.spec->>'file_hash' OR lower(r.document->>'file') = lower(v_job.spec->>'file'))
    ORDER BY r.updated_at DESC LIMIT 1
    FOR UPDATE;
  END IF;
  IF v_existing.id IS NOT NULL THEN
    v_id := v_existing.external_id;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('catalog_reference_next:' || v_org::text, 0));
    SELECT 'r' || (COALESCE(max((substring(external_id FROM '^r([0-9]+)$'))::int), 0) + 1)::text INTO v_id
    FROM public.catalog_references WHERE organization_id = v_org;
  END IF;

  -- Same checks as catalog.reference.upsert (judul, beats/mg arrays, size); stored paths are dropped.
  v_doc := public.mcp_catalog_normalize_reference(jsonb_build_object(
    'external_id', v_id,
    'document', (p_document - 'id' - 'status' - 'file_hash' - 'analisa') || jsonb_build_object('file', v_job.spec->>'file')
  ))->'document';

  IF v_existing.id IS NOT NULL THEN
    v_doc := public.mcp_catalog_reference_keep_images(v_doc, v_existing.document)->'document';
  END IF;

  v_doc := v_doc || jsonb_build_object(
    'status', 'draft',
    'file_hash', v_job.spec->>'file_hash',
    'analisa', COALESCE(CASE WHEN jsonb_typeof(v_existing.document->'analisa') = 'object' THEN v_existing.document->'analisa' END, '{}'::jsonb)
      - 'approved_at' - 'approved_by'
      || jsonb_build_object('job_id', v_job.id, 'at', now(), 'oleh', 'agent') || v_usage
  );

  PERFORM set_config('synckerja.reference_review', 'on', true);
  IF v_existing.id IS NOT NULL THEN
    UPDATE public.catalog_references SET document = v_doc WHERE id = v_existing.id;
  ELSE
    INSERT INTO public.catalog_references (organization_id, external_id, document) VALUES (v_org, v_id, v_doc);
  END IF;
  PERFORM set_config('synckerja.reference_review', 'off', true);

  UPDATE public.agent_jobs SET
    status = 'done',
    stage = 'selesai',
    progress = 100,
    claim_token = NULL,
    finished_at = now(),
    error = NULL,
    result = jsonb_build_object('external_id', v_id, 'usage', v_usage),
    spec = spec || jsonb_build_object('external_id', v_id),
    updated_at = now()
  WHERE id = v_job.id;

  RETURN jsonb_build_object('accepted', true, 'status', 'done', 'external_id', v_id);
END;
$finish$;

REVOKE ALL ON FUNCTION public.agent_reference_job_claim(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_reference_job_claim(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.agent_reference_job_progress(uuid, uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_reference_job_progress(uuid, uuid, uuid, integer, text) TO service_role;
REVOKE ALL ON FUNCTION public.agent_reference_job_finish(uuid, uuid, uuid, boolean, jsonb, jsonb, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_reference_job_finish(uuid, uuid, uuid, boolean, jsonb, jsonb, text, boolean) TO service_role;

COMMENT ON FUNCTION public.agent_reference_job_claim(uuid, uuid) IS
  'Agent (scope catalog): take the oldest queued reference_analysis job, with products, locations and approved claims.';
COMMENT ON FUNCTION public.agent_reference_job_finish(uuid, uuid, uuid, boolean, jsonb, jsonb, text, boolean) IS
  'Agent (scope catalog): save the analysed reference as a draft (file_hash, analisa with usage) or fail/retry the job.';
