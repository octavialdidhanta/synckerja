import type { SupabaseClient } from "@supabase/supabase-js";
import type { McpAuthContext } from "../authz/context";
import type {
  InboxConversationAd,
  InboxConversationRow,
  InboxCtwaAdRow,
  InboxConversationsQuery,
  InboxMessageRow,
  InboxMessagesQuery,
  InboxSummaryQuery,
  InboxSummaryRow,
} from "../tools/inbox/inboxQuery";
import { inboxEmployeeScope } from "../tools/inbox/inboxQuery";

function rpcError(message: string): Error {
  if (message.includes("not_a_member")) return new Error("forbidden");
  if (message.includes("not_found")) return new Error("not_found");
  if (message.includes("invalid_input")) return new Error("invalid_input");
  return new Error("query_failed");
}

async function callRpc<T>(admin: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T[]> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw rpcError(error.message ?? "");
  return (Array.isArray(data) ? data : []) as T[];
}

export async function listInboxConversations(
  admin: SupabaseClient,
  ctx: McpAuthContext,
  query: InboxConversationsQuery,
): Promise<InboxConversationRow[]> {
  const employeeId = inboxEmployeeScope(ctx);
  const rows = await callRpc<InboxConversationRow>(admin, "mcp_inbox_conversations", {
    p_user_id: ctx.userId,
    p_organization_id: ctx.organizationId,
    p_employee_id: employeeId,
    p_channel: query.channel,
    p_start: query.dateStart,
    p_end: query.dateEnd,
    p_awaiting_only: query.awaitingOnly,
    p_limit: query.limit,
  });
  return attachConversationAds(admin, ctx, employeeId, rows);
}

type CtwaConversationDbRow = {
  conversation_id: string;
  ad_id: string | null;
  source_type: string | null;
  headline: string | null;
  source_url: string | null;
  captured_at: string | null;
  purchases: number | string | null;
  revenue: number | string | null;
  first_purchase_at: string | null;
};

function toNumber(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Adds the click-to-WhatsApp ad (ID, headline, link) and purchases to WhatsApp chats that came from an ad.
 * Other rows get ad null. If the attribution function is not deployed yet, rows keep ad undefined instead of failing.
 */
async function attachConversationAds(
  admin: SupabaseClient,
  ctx: McpAuthContext,
  employeeId: string | null,
  rows: InboxConversationRow[],
): Promise<InboxConversationRow[]> {
  const ids = rows.filter((r) => r.channel === "whatsapp" && r.from_ad).map((r) => r.conversation_id);
  if (ids.length === 0) return rows.map((r) => (r.channel === "whatsapp" && r.from_ad ? r : { ...r, ad: null }));
  let adRows: CtwaConversationDbRow[];
  try {
    adRows = await callRpc<CtwaConversationDbRow>(admin, "mcp_inbox_ctwa_conversations", {
      p_user_id: ctx.userId,
      p_organization_id: ctx.organizationId,
      p_employee_id: employeeId,
      p_conversation_ids: ids,
    });
  } catch {
    return rows;
  }
  const byId = new Map<string, InboxConversationAd>();
  for (const a of adRows) {
    byId.set(a.conversation_id, {
      ad_id: a.ad_id,
      source_type: a.source_type,
      headline: a.headline,
      source_url: a.source_url,
      captured_at: a.captured_at,
      purchases: toNumber(a.purchases),
      revenue: toNumber(a.revenue),
      first_purchase_at: a.first_purchase_at,
    });
  }
  return rows.map((r) => ({ ...r, ad: byId.get(r.conversation_id) ?? null }));
}

type CtwaAdDbRow = {
  ad_id: string | null;
  headline: string | null;
  source_url: string | null;
  chats: number | string;
  linked_leads: number | string;
  buyers: number | string;
  purchases: number | string;
  revenue: number | string | null;
};

/** Click-to-WhatsApp chats per ad for chats that started in the period, with buyers and revenue. */
export async function readInboxCtwaAds(
  admin: SupabaseClient,
  ctx: McpAuthContext,
  query: InboxSummaryQuery,
): Promise<InboxCtwaAdRow[]> {
  const rows = await callRpc<CtwaAdDbRow>(admin, "mcp_inbox_ctwa_ads", {
    p_user_id: ctx.userId,
    p_organization_id: ctx.organizationId,
    p_employee_id: inboxEmployeeScope(ctx),
    p_start: query.dateStart,
    p_end: query.dateEnd,
  });
  return rows.map((r) => ({
    ad_id: r.ad_id,
    headline: r.headline,
    source_url: r.source_url,
    chats: toNumber(r.chats),
    linked_leads: toNumber(r.linked_leads),
    buyers: toNumber(r.buyers),
    purchases: toNumber(r.purchases),
    revenue: toNumber(r.revenue),
  }));
}

export async function listInboxMessages(
  admin: SupabaseClient,
  ctx: McpAuthContext,
  query: InboxMessagesQuery,
): Promise<InboxMessageRow[]> {
  return callRpc<InboxMessageRow>(admin, "mcp_inbox_messages", {
    p_user_id: ctx.userId,
    p_organization_id: ctx.organizationId,
    p_employee_id: inboxEmployeeScope(ctx),
    p_channel: query.channel,
    p_conversation_id: query.conversationId,
    p_limit: query.limit,
  });
}

export async function readInboxSummary(
  admin: SupabaseClient,
  ctx: McpAuthContext,
  query: InboxSummaryQuery,
): Promise<InboxSummaryRow[]> {
  return callRpc<InboxSummaryRow>(admin, "mcp_inbox_summary", {
    p_user_id: ctx.userId,
    p_organization_id: ctx.organizationId,
    p_employee_id: inboxEmployeeScope(ctx),
    p_channel: query.channel,
    p_start: query.dateStart,
    p_end: query.dateEnd,
  });
}
