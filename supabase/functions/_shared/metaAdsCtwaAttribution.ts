/**
 * Click-to-WhatsApp (CTWA) buyers on Meta Ads insight rows (campaign, ad set, ad).
 *
 * WhatsApp chats keep the Meta ad id Meta sent with the first message
 * (whatsapp_conversations.ctwa_referral.source_id). The SQL function ctwa_ad_attribution_stats
 * counts chats, buyers, and revenue per ad id for chats that came in during the period.
 * Ad rows match by ad_id; ad set and campaign rows add up their ads.
 *
 * Keys written on each row (null when the row has no chat from its ads):
 *   ctwa_whatsapp_chats, ctwa_buyers, ctwa_revenue, ctwa_cost_per_buyer,
 *   ctwa_real_roas, ctwa_chat_to_buyer_rate
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export type CtwaEntity = "campaign" | "adset" | "ad";

export const CTWA_METRIC_KEYS = [
  "ctwa_whatsapp_chats",
  "ctwa_buyers",
  "ctwa_revenue",
  "ctwa_cost_per_buyer",
  "ctwa_real_roas",
  "ctwa_chat_to_buyer_rate",
] as const;

export type CtwaAdStat = {
  ad_id: string;
  chats: number;
  buyers: number;
  revenue: number;
};

export type AdParents = { adset_id: string | null; campaign_id: string | null };

/** Longest window ctwa_ad_attribution_stats accepts (93 days, end inclusive). */
const MAX_SPAN_DAYS = 93;

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function spanDays(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
}

function rowKey(row: Record<string, unknown>, entity: CtwaEntity): string {
  if (entity === "campaign") return text(row.campaign_id);
  if (entity === "adset") return text(row.adset_id);
  return text(row.ad_id);
}

function clear(row: Record<string, unknown>): void {
  for (const key of CTWA_METRIC_KEYS) row[key] = null;
}

/** Pure: write CTWA metrics on rows from per-ad stats and, for ad set / campaign rows, each ad's parents. */
export function applyCtwaStatsToRows(
  entity: CtwaEntity,
  rows: Record<string, unknown>[],
  stats: CtwaAdStat[],
  parents: Map<string, AdParents>,
): void {
  const totals = new Map<string, { chats: number; buyers: number; revenue: number }>();
  for (const stat of stats) {
    const key = entity === "ad"
      ? stat.ad_id
      : entity === "adset"
      ? parents.get(stat.ad_id)?.adset_id ?? ""
      : parents.get(stat.ad_id)?.campaign_id ?? "";
    if (!key) continue;
    const t = totals.get(key) ?? { chats: 0, buyers: 0, revenue: 0 };
    t.chats += stat.chats;
    t.buyers += stat.buyers;
    t.revenue += stat.revenue;
    totals.set(key, t);
  }
  for (const row of rows) {
    const t = totals.get(rowKey(row, entity));
    if (!t) {
      clear(row);
      continue;
    }
    const spend = num(row.spend);
    row.ctwa_whatsapp_chats = t.chats;
    row.ctwa_buyers = t.buyers;
    row.ctwa_revenue = round(t.revenue, 2);
    row.ctwa_cost_per_buyer = t.buyers > 0 ? round(spend / t.buyers, 2) : null;
    row.ctwa_real_roas = spend > 0 ? round(t.revenue / spend, 2) : null;
    row.ctwa_chat_to_buyer_rate = t.chats > 0 ? round((t.buyers / t.chats) * 100, 2) : null;
  }
}

/**
 * Reads per-ad stats and writes CTWA metrics on rows. Never throws: on any failure the
 * keys are set to null so the Meta table still loads.
 * resolveParents is only called for ad set and campaign rows, with the ad ids that had chats.
 */
export async function maybeEnrichMetaRowsWithCtwa(
  admin: SupabaseClient,
  organizationId: string,
  entity: CtwaEntity,
  dateStart: string,
  dateEnd: string,
  rows: Record<string, unknown>[],
  resolveParents: (adIds: string[]) => Promise<Map<string, AdParents>>,
): Promise<void> {
  if (rows.length === 0) return;
  if (spanDays(dateStart, dateEnd) > MAX_SPAN_DAYS) {
    rows.forEach(clear);
    return;
  }
  try {
    const { data, error } = await admin.rpc("ctwa_ad_attribution_stats", {
      p_organization_id: organizationId,
      p_start: dateStart,
      p_end: dateEnd,
    });
    if (error) throw new Error(error.message);
    const stats: CtwaAdStat[] = (Array.isArray(data) ? data : [])
      .map((r: Record<string, unknown>) => ({
        ad_id: text(r.ad_id),
        chats: num(r.chats),
        buyers: num(r.buyers),
        revenue: num(r.revenue),
      }))
      .filter((s) => s.ad_id);
    let parents = new Map<string, AdParents>();
    if (entity !== "ad" && stats.length > 0) {
      parents = await resolveParents(stats.map((s) => s.ad_id));
    }
    applyCtwaStatsToRows(entity, rows, stats, parents);
  } catch (e) {
    console.warn("maybeEnrichMetaRowsWithCtwa:", e instanceof Error ? e.message : e);
    rows.forEach(clear);
  }
}
