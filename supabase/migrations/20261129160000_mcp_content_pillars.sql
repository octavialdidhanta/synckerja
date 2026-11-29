-- Content pillars through MCP:
-- 1. content.pillars.balance reads the Content Pillar Tracker numbers for one month (same rules as the
--    dashboard: active pillars of the org plus default pillars, one per name, plans counted by post_date).
-- 2. content.briefs.create saves the chosen pillar with the brief and the shot list in the same yes.
-- 3. content.plans.update can set the pillar of an existing plan.

-- 1. Pillar balance for one month ------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mcp_list_content_pillar_balance(
  p_user_id uuid,
  p_organization_id uuid,
  p_month text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $pillar_balance$
DECLARE
  v_start date;
  v_end date;
  v_pillars jsonb;
  v_unassigned integer;
BEGIN
  IF p_user_id IS NULL OR p_organization_id IS NULL
     OR p_month IS NULL OR btrim(p_month) !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_organizations uo
    WHERE uo.user_id = p_user_id
      AND uo.organization_id = p_organization_id
      AND COALESCE(uo.is_active, true) = true
  ) THEN
    RAISE EXCEPTION 'not_a_member' USING ERRCODE = '42501';
  END IF;

  v_start := (btrim(p_month) || '-01')::date;
  v_end := (v_start + interval '1 month')::date;

  -- The dashboard reads post_date as its UTC calendar day; count the same way so both show one number.
  WITH pillars AS (
    SELECT DISTINCT ON (cp.name)
      cp.id, cp.name, cp.category, cp.funnel_stage, cp.is_default, cp.description
    FROM public.content_pillars cp
    WHERE cp.is_active = true
      AND (cp.is_default = true OR cp.organization_id = p_organization_id)
    ORDER BY cp.name, cp.id
  ),
  usage AS (
    SELECT plan.content_pillar_id, count(*)::integer AS n
    FROM public.social_media_plans plan
    WHERE plan.organization_id = p_organization_id
      AND plan.content_pillar_id IS NOT NULL
      AND plan.post_date IS NOT NULL
      AND (plan.post_date AT TIME ZONE 'UTC')::date >= v_start
      AND (plan.post_date AT TIME ZONE 'UTC')::date < v_end
    GROUP BY plan.content_pillar_id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'content_pillar_id', p.id,
      'name', p.name,
      'category', p.category,
      'funnel_stage', COALESCE(NULLIF(p.funnel_stage, ''), 'top'),
      'is_default', p.is_default,
      'description', p.description,
      'count', COALESCE(u.n, 0)
    ) ORDER BY COALESCE(u.n, 0) DESC, p.name), '[]'::jsonb)
  INTO v_pillars
  FROM pillars p
  LEFT JOIN usage u ON u.content_pillar_id = p.id;

  SELECT count(*)::integer
  INTO v_unassigned
  FROM public.social_media_plans plan
  WHERE plan.organization_id = p_organization_id
    AND plan.content_pillar_id IS NULL
    AND plan.post_date IS NOT NULL
    AND (plan.post_date AT TIME ZONE 'UTC')::date >= v_start
    AND (plan.post_date AT TIME ZONE 'UTC')::date < v_end;

  RETURN jsonb_build_object(
    'month', btrim(p_month),
    'pillars', v_pillars,
    'plans_without_pillar', v_unassigned
  );
END;
$pillar_balance$;

REVOKE ALL ON FUNCTION public.mcp_list_content_pillar_balance(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_list_content_pillar_balance(uuid, uuid, text) TO service_role;

-- Shared check: an active pillar of this org or a default pillar. Returns its name, or raises.
CREATE OR REPLACE FUNCTION public.mcp_content_pillar_name(p_organization_id uuid, p_content_pillar_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $pillar_name$
DECLARE
  v_name text;
BEGIN
  SELECT cp.name
  INTO v_name
  FROM public.content_pillars cp
  WHERE cp.id = p_content_pillar_id
    AND cp.is_active = true
    AND (cp.is_default = true OR cp.organization_id = p_organization_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', DETAIL = 'content_pillar_id';
  END IF;
  RETURN v_name;
END;
$pillar_name$;

REVOKE ALL ON FUNCTION public.mcp_content_pillar_name(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_content_pillar_name(uuid, uuid) TO service_role;

-- 2. Gate 2 save with the pillar -------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.mcp_create_content_brief_confirmed(
  uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, text, text, text, text, jsonb
);

CREATE OR REPLACE FUNCTION public.mcp_create_content_brief_confirmed(
  p_user_id uuid,
  p_organization_id uuid,
  p_confirm_id uuid,
  p_title text,
  p_post_date text,
  p_content_type_id uuid,
  p_service_id uuid,
  p_sub_service_id uuid,
  p_feature_id uuid,
  p_brief text,
  p_concept text,
  p_caption text,
  p_post_aspect text,
  p_shotlist jsonb,
  p_content_pillar_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $create_confirmed$
DECLARE
  v_plan record;
  v_external_id text;
  v_job jsonb;
  v_shotlist jsonb := NULL;
  v_pillar_name text := NULL;
BEGIN
  IF p_confirm_id IS NULL THEN
    RAISE EXCEPTION 'confirmation_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_shotlist IS NOT NULL AND jsonb_typeof(p_shotlist) <> 'object' THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;
  IF p_content_pillar_id IS NOT NULL THEN
    v_pillar_name := public.mcp_content_pillar_name(p_organization_id, p_content_pillar_id);
  END IF;

  -- One confirm_token creates one content plan.
  BEGIN
    INSERT INTO public.mcp_tool_confirmations (id, organization_id, user_id, tool)
    VALUES (p_confirm_id, p_organization_id, p_user_id, 'content.briefs.create');
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'confirmation_used' USING ERRCODE = 'P0001';
  END;

  SELECT * INTO v_plan
  FROM public.mcp_create_content_brief(
    p_user_id, p_organization_id, p_title, p_post_date, p_content_type_id,
    p_service_id, p_sub_service_id, p_feature_id, p_brief, p_concept, p_caption, p_post_aspect
  );

  IF p_content_pillar_id IS NOT NULL THEN
    UPDATE public.social_media_plans plan
    SET content_pillar_id = p_content_pillar_id
    WHERE plan.id = v_plan.id
      AND plan.organization_id = p_organization_id;
  END IF;

  IF p_shotlist IS NOT NULL THEN
    -- The ContentID convention is the first 8 characters; the full id when that prefix is not unique.
    v_external_id := left(v_plan.id::text, 8);
    IF public.catalog_shot_job_plan_for(p_organization_id, v_external_id) IS DISTINCT FROM v_plan.id
       OR EXISTS (
         SELECT 1 FROM public.catalog_shot_jobs j
         WHERE j.organization_id = p_organization_id AND j.external_id = v_external_id
       ) THEN
      v_external_id := v_plan.id::text;
    END IF;

    v_job := public.mcp_catalog_normalize_shot_job(jsonb_build_object(
      'external_id', v_external_id,
      'document', p_shotlist - 'job_id'
    ));

    -- The link trigger sets social_media_plan_id from external_id.
    INSERT INTO public.catalog_shot_jobs (organization_id, external_id, document)
    VALUES (p_organization_id, v_external_id, v_job->'document');

    v_shotlist := jsonb_build_object(
      'external_id', v_external_id,
      'judul', v_job->'document'->>'judul',
      'shots', public.mcp_catalog_list_len(v_job->'document'->'shots')
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_plan.id,
    'title', v_plan.title,
    'content_type_name', v_plan.content_type_name,
    'service_name', v_plan.service_name,
    'sub_service_name', v_plan.sub_service_name,
    'feature_name', v_plan.feature_name,
    'pillar_name', v_pillar_name,
    'shot_count', v_plan.shot_count,
    'shotlist', v_shotlist
  );
END;
$create_confirmed$;

REVOKE ALL ON FUNCTION public.mcp_create_content_brief_confirmed(
  uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, text, text, text, text, jsonb, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_create_content_brief_confirmed(
  uuid, uuid, uuid, text, text, uuid, uuid, uuid, uuid, text, text, text, text, jsonb, uuid
) TO service_role;

-- 3. Set the pillar of an existing plan --------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mcp_set_content_plan_pillar(
  p_user_id uuid,
  p_organization_id uuid,
  p_id uuid,
  p_content_pillar_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $set_pillar$
DECLARE
  v_name text;
  v_title text;
BEGIN
  IF p_user_id IS NULL OR p_organization_id IS NULL OR p_id IS NULL OR p_content_pillar_id IS NULL THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_organizations uo
    WHERE uo.user_id = p_user_id
      AND uo.organization_id = p_organization_id
      AND COALESCE(uo.is_active, true) = true
  ) THEN
    RAISE EXCEPTION 'not_a_member' USING ERRCODE = '42501';
  END IF;

  v_name := public.mcp_content_pillar_name(p_organization_id, p_content_pillar_id);

  UPDATE public.social_media_plans plan
  SET content_pillar_id = p_content_pillar_id,
      updated_at = now()
  WHERE plan.id = p_id
    AND plan.organization_id = p_organization_id
  RETURNING plan.title INTO v_title;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', p_id,
    'title', v_title,
    'content_pillar_id', p_content_pillar_id,
    'pillar_name', v_name
  );
END;
$set_pillar$;

REVOKE ALL ON FUNCTION public.mcp_set_content_plan_pillar(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_set_content_plan_pillar(uuid, uuid, uuid, uuid) TO service_role;
