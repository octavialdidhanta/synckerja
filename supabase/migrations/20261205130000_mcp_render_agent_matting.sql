-- render.jobs.draft: can the organization's Agent put text behind a person? Read only.
-- The laptop seen most recently decides (it is the one that will most likely take the job): its Agent version and
-- whether its selfcheck reports the person models (onnxruntime, sam2, rvm) as ok. The draft drops behind_person
-- when not, so the video renders with the text in front instead of an Agent older than 0.1.51 failing the job.
CREATE OR REPLACE FUNCTION public.mcp_render_agent_matting(p_user_id uuid, p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $agent_matting$
DECLARE
  v_dev record;
BEGIN
  PERFORM public.mcp_footage_require_member(p_user_id, p_organization_id);
  SELECT d.agent_version, d.tools, o.last_seen_at INTO v_dev
  FROM public.agent_device_orgs o
  JOIN public.agent_devices d ON d.id = o.device_id
  WHERE o.organization_id = p_organization_id
  ORDER BY o.last_seen_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'agent_version', v_dev.agent_version,
    'last_seen_at', v_dev.last_seen_at,
    'models_ready', COALESCE((v_dev.tools -> 'onnxruntime' ->> 'ok')::boolean, false)
      AND COALESCE((v_dev.tools -> 'sam2' ->> 'ok')::boolean, false)
      AND COALESCE((v_dev.tools -> 'rvm' ->> 'ok')::boolean, false)
  );
END;
$agent_matting$;

REVOKE ALL ON FUNCTION public.mcp_render_agent_matting(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_render_agent_matting(uuid, uuid) TO service_role;
