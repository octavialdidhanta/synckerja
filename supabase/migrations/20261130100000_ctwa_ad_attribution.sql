-- Atribusi iklan Click-to-WhatsApp (CTWA): chat WA -> ID iklan -> lead -> pembelian.
--
-- Sumber ID iklan: whatsapp_conversations.ctwa_referral (diisi whatsapp-webhook, first touch).
-- Bukan leads.attribution, karena trigger leads_guard_pos_checkout_update mengunci kolom itu.
-- Pembelian: sales_activities 'Lead Conversion' (konversi livechat) atau 'Store Checkout' (POS)
-- milik lead yang sama, dibuat sejak chat masuk sampai p_window_days hari setelahnya,
-- bukan refund penuh. Lead yang sudah di-merge diikuti ke lead tujuannya.
--
-- Fungsi lama mcp_inbox_* dan trigger leads tidak diubah.

-- 1) Dasar: satu baris per chat WA dari iklan CTWA, tanpa cek akses. Hanya service_role.
CREATE OR REPLACE FUNCTION public.ctwa_attribution_rows(
  p_organization_id uuid,
  p_window_days integer DEFAULT 30
)
RETURNS TABLE (
  conversation_id uuid,
  assignee_id uuid,
  ad_id text,
  source_type text,
  headline text,
  source_url text,
  captured_at timestamptz,
  lead_id uuid,
  purchases integer,
  revenue numeric,
  first_purchase_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH conv AS (
    SELECT
      c.id,
      c.assignee_id,
      c.ticket_id,
      NULLIF(btrim(c.ctwa_referral ->> 'source_id'), '') AS ad_id,
      NULLIF(btrim(c.ctwa_referral ->> 'source_type'), '') AS source_type,
      NULLIF(btrim(c.ctwa_referral ->> 'headline'), '') AS headline,
      NULLIF(btrim(c.ctwa_referral ->> 'source_url'), '') AS source_url,
      COALESCE(c.ctwa_captured_at, c.first_inbound_at, c.created_at) AS captured_at
    FROM public.whatsapp_conversations c
    WHERE c.organization_id = p_organization_id
      AND COALESCE(c.channel, 'whatsapp') = 'whatsapp'
      AND (c.ctwa_clid IS NOT NULL OR c.ctwa_referral IS NOT NULL)
  ),
  linked AS (
    SELECT
      conv.*,
      -- Ikuti merge maksimal dua langkah ke lead tujuan.
      COALESCE(l2.merged_into_lead_id, l1.merged_into_lead_id, l.merged_into_lead_id, l.id) AS lead_id
    FROM conv
    LEFT JOIN public.leads l
      ON l.organization_id = p_organization_id
     AND l.ticket_id = conv.ticket_id
    LEFT JOIN public.leads l1
      ON l1.id = l.merged_into_lead_id
    LEFT JOIN public.leads l2
      ON l2.id = l1.merged_into_lead_id
  )
  SELECT
    linked.id,
    linked.assignee_id,
    linked.ad_id,
    linked.source_type,
    linked.headline,
    linked.source_url,
    linked.captured_at,
    linked.lead_id,
    COALESCE(p.purchases, 0)::integer,
    COALESCE(p.revenue, 0)::numeric,
    p.first_purchase_at
  FROM linked
  LEFT JOIN LATERAL (
    SELECT
      count(*) AS purchases,
      sum(GREATEST(COALESCE(s.total_amount, s.amount, 0) - COALESCE(s.refund_amount, 0), 0)) AS revenue,
      min(s.created_at) AS first_purchase_at
    FROM public.sales_activities s
    WHERE linked.lead_id IS NOT NULL
      AND s.organization_id = p_organization_id
      AND s.lead_id = linked.lead_id
      AND s.activity_type IN ('Lead Conversion', 'Store Checkout')
      AND COALESCE(s.refund_status, 'none') <> 'full'
      AND s.created_at >= linked.captured_at
      AND s.created_at < linked.captured_at
        + make_interval(days => LEAST(GREATEST(COALESCE(p_window_days, 30), 1), 90))
  ) p ON true;
$$;

COMMENT ON FUNCTION public.ctwa_attribution_rows(uuid, integer) IS
  'Satu baris per chat WA dari iklan CTWA: ID iklan (ctwa_referral.source_id), lead (ikut merge), dan pembelian (Lead Conversion / Store Checkout) dalam p_window_days hari sejak chat masuk. Tanpa cek akses: hanya service_role.';

-- 2) Rekap per iklan untuk satu periode (kohort: chat yang masuk di periode). Hanya service_role.
CREATE OR REPLACE FUNCTION public.ctwa_ad_attribution_stats(
  p_organization_id uuid,
  p_start date,
  p_end date,
  p_window_days integer DEFAULT 30,
  p_employee_id uuid DEFAULT NULL
)
RETURNS TABLE (
  ad_id text,
  headline text,
  source_url text,
  chats integer,
  linked_leads integer,
  buyers integer,
  purchases integer,
  revenue numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_from timestamptz;
  v_to timestamptz;
BEGIN
  SELECT b.v_from, b.v_to INTO v_from, v_to FROM public.mcp_inbox_bounds(p_start, p_end) b;

  RETURN QUERY
  SELECT
    r.ad_id,
    (array_agg(r.headline ORDER BY r.captured_at DESC) FILTER (WHERE r.headline IS NOT NULL))[1],
    (array_agg(r.source_url ORDER BY r.captured_at DESC) FILTER (WHERE r.source_url IS NOT NULL))[1],
    count(*)::integer,
    count(DISTINCT r.lead_id)::integer,
    count(DISTINCT r.lead_id) FILTER (WHERE r.purchases > 0)::integer,
    COALESCE(sum(r.purchases), 0)::integer,
    COALESCE(sum(r.revenue), 0)::numeric
  FROM public.ctwa_attribution_rows(p_organization_id, p_window_days) r
  WHERE r.captured_at >= v_from
    AND r.captured_at < v_to
    AND (p_employee_id IS NULL OR r.assignee_id = p_employee_id)
  GROUP BY r.ad_id
  ORDER BY count(*) DESC, r.ad_id NULLS LAST;
END;
$$;

COMMENT ON FUNCTION public.ctwa_ad_attribution_stats(uuid, date, date, integer, uuid) IS
  'Rekap per ID iklan CTWA untuk chat yang masuk di periode (Asia/Jakarta): chat, lead, pembeli, transaksi, omzet. ad_id NULL = chat dari iklan tanpa source_id. Tanpa cek akses: hanya service_role.';

-- 3) Versi MCP: cek anggota org dan cakupan karyawan, lalu rekap per iklan.
CREATE OR REPLACE FUNCTION public.mcp_inbox_ctwa_ads(
  p_user_id uuid,
  p_organization_id uuid,
  p_employee_id uuid,
  p_start date,
  p_end date
)
RETURNS TABLE (
  ad_id text,
  headline text,
  source_url text,
  chats integer,
  linked_leads integer,
  buyers integer,
  purchases integer,
  revenue numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public.mcp_inbox_assert_member(p_user_id, p_organization_id);
  RETURN QUERY
  SELECT s.*
  FROM public.ctwa_ad_attribution_stats(p_organization_id, p_start, p_end, 30, p_employee_id) s;
END;
$$;

-- 4) Versi MCP: info iklan + pembelian untuk daftar chat tertentu (melengkapi inbox.conversations.list).
CREATE OR REPLACE FUNCTION public.mcp_inbox_ctwa_conversations(
  p_user_id uuid,
  p_organization_id uuid,
  p_employee_id uuid,
  p_conversation_ids uuid[]
)
RETURNS TABLE (
  conversation_id uuid,
  ad_id text,
  source_type text,
  headline text,
  source_url text,
  captured_at timestamptz,
  purchases integer,
  revenue numeric,
  first_purchase_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public.mcp_inbox_assert_member(p_user_id, p_organization_id);
  IF p_conversation_ids IS NULL OR cardinality(p_conversation_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_conversation_ids) > 200 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    r.conversation_id,
    r.ad_id,
    r.source_type,
    r.headline,
    r.source_url,
    r.captured_at,
    r.purchases,
    r.revenue,
    r.first_purchase_at
  FROM public.ctwa_attribution_rows(p_organization_id, 30) r
  WHERE r.conversation_id = ANY (p_conversation_ids)
    AND (p_employee_id IS NULL OR r.assignee_id = p_employee_id);
END;
$$;

-- Hak akses: hanya service_role (MCP server dan edge function), sama seperti fungsi mcp_inbox_*.
DO $$
DECLARE
  sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.ctwa_attribution_rows(uuid, integer)',
    'public.ctwa_ad_attribution_stats(uuid, date, date, integer, uuid)',
    'public.mcp_inbox_ctwa_ads(uuid, uuid, uuid, date, date)',
    'public.mcp_inbox_ctwa_conversations(uuid, uuid, uuid, uuid[])'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', sig);
  END LOOP;
END;
$$;

-- Tanpa index baru: idx_whatsapp_conversations_org_ctwa_clid, idx_sales_activities_lead_id,
-- dan idx_leads_organization_id yang sudah ada cukup, dan migrasi ini tidak mengunci tabel.
