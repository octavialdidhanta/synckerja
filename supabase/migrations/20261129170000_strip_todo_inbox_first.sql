-- Strips for new inbox footage first (task: Perbaikan alur video Synckerja, step 2).
-- Same function as 20261127100000_footage_scene_strips.sql; only the order of the clips changes.

-- Next clips whose video scenes still need a strip. Inbox clips come first, newest first: a fresh shoot for one
-- content needs its strips before anyone picks scenes for the draft (playbook video_edit), and short scenes of new
-- footage used to wait behind the bank backlog of long scenes. In the backlog, clips with a long scene come first.
-- Clips the laptop no longer has (missing) and hidden/deleted clips are skipped; a scene that failed is tried again
-- after 7 days.
CREATE OR REPLACE FUNCTION public.agent_footage_strip_todo(p_token_id uuid, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $strip_todo$
DECLARE
  v_org uuid := public.agent_token_org(p_token_id, 'catalog');
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 3), 1), 20);
BEGIN
  RETURN (
    WITH todo AS (
      SELECT s.*
      FROM public.footage_scenes s
      WHERE s.organization_id = v_org
        AND s.strip_storage_path IS NULL
        AND s.end_seconds IS NOT NULL
        AND s.end_seconds > s.start_seconds
        AND (s.strip_meta IS NULL OR NOT (s.strip_meta ? 'failed_at')
             OR (s.strip_meta->>'failed_at')::timestamptz < now() - interval '7 days')
    ),
    assets AS (
      SELECT a.id, a.file_key, a.storage_status,
             max(t.end_seconds - t.start_seconds) AS longest, a.created_at
      FROM public.footage_assets a
      JOIN todo t ON t.asset_id = a.id
      WHERE a.organization_id = v_org
        AND a.deleted_at IS NULL
        AND a.media_type = 'video'
        AND a.storage_status IN ('inbox', 'bank')
      GROUP BY a.id
    ),
    picked AS (
      SELECT * FROM assets
      ORDER BY (storage_status = 'inbox') DESC, CASE WHEN storage_status = 'inbox' THEN created_at END DESC NULLS LAST, (longest >= 5) DESC, created_at DESC
      LIMIT v_limit
    )
    SELECT jsonb_build_object(
      'remaining', (SELECT count(*) FROM assets),
      'assets', COALESCE(jsonb_agg(jsonb_build_object(
        'asset_id', p.id,
        'file_key', p.file_key,
        'storage_status', p.storage_status,
        'scenes', (
          SELECT jsonb_agg(jsonb_build_object(
            'scene_id', t.id,
            'scene_index', t.scene_index,
            'start_seconds', t.start_seconds,
            'end_seconds', t.end_seconds,
            'strip_path', v_org::text || '/strips/' || t.id::text || '.jpg'
          ) ORDER BY t.scene_index)
          FROM todo t WHERE t.asset_id = p.id
        )
      ) ORDER BY (p.storage_status = 'inbox') DESC, CASE WHEN p.storage_status = 'inbox' THEN p.created_at END DESC NULLS LAST, (p.longest >= 5) DESC, p.created_at DESC), '[]'::jsonb)
    )
    FROM picked p
  );
END;
$strip_todo$;
