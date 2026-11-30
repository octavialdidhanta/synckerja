import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { McpAuthContext } from "../src/authz/context";
import { listInboxConversations, readInboxCtwaAds } from "../src/db/inbox";
import { attachCtwaToBreakdown, mergeCtwaIntoBreakdown } from "../src/tools/ads/breakdownCtwa";
import type { AdsBreakdown } from "../src/tools/ads/performanceBreakdown";
import { inboxSummaryResult, type InboxCtwaAdRow, type InboxSummaryRow } from "../src/tools/inbox/inboxQuery";

const owner = {
  userId: "user-1",
  organizationId: "org-session",
  employeeId: "emp-owner",
  roles: ["owner"],
  scopes: ["inbox:read", "ads:read"],
} as McpAuthContext;
const agent = {
  userId: "user-2",
  organizationId: "org-session",
  employeeId: "emp-agent",
  roles: ["employee"],
  scopes: ["inbox:read", "ads:read"],
} as McpAuthContext;

const WA_AD = "a1111111-0000-4000-8000-000000000001";
const WA_ORGANIC = "a1111111-0000-4000-8000-000000000002";
const IG = "a1111111-0000-4000-8000-000000000003";

function admin(handlers: Record<string, { data?: unknown[]; error?: { message: string } }>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    async rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      const h = handlers[fn] ?? { data: [] };
      return { data: h.error ? null : h.data ?? [], error: h.error ?? null };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const conversationQuery = {
  dateStart: "2026-11-23",
  dateEnd: "2026-11-29",
  channel: null,
  awaitingOnly: false,
  limit: 30,
};

const listRows = [
  { conversation_id: WA_AD, channel: "whatsapp", from_ad: true },
  { conversation_id: WA_ORGANIC, channel: "whatsapp", from_ad: false },
  { conversation_id: IG, channel: "instagram", from_ad: false },
];

describe("inbox.conversations.list ad attribution", () => {
  it("adds the ad and purchases to WhatsApp chats from an ad, null to others", async () => {
    const { client, calls } = admin({
      mcp_inbox_conversations: { data: listRows },
      mcp_inbox_ctwa_conversations: {
        data: [{
          conversation_id: WA_AD,
          ad_id: "120252186750950636",
          source_type: "ad",
          headline: "Sate Babi Hidden Gem PIK 1",
          source_url: "https://fb.me/x",
          captured_at: "2026-11-24T03:00:00Z",
          purchases: "1",
          revenue: "210000",
          first_purchase_at: "2026-11-27T05:00:00Z",
        }],
      },
    });
    const rows = await listInboxConversations(client, owner, conversationQuery);
    expect(calls[1]).toEqual({
      fn: "mcp_inbox_ctwa_conversations",
      args: { p_user_id: "user-1", p_organization_id: "org-session", p_employee_id: null, p_conversation_ids: [WA_AD] },
    });
    expect(rows[0].ad).toMatchObject({ ad_id: "120252186750950636", purchases: 1, revenue: 210000 });
    expect(rows[1].ad).toBeNull();
    expect(rows[2].ad).toBeNull();
  });

  it("scopes the ad lookup to the member's own employee row", async () => {
    const { client, calls } = admin({ mcp_inbox_conversations: { data: listRows } });
    await listInboxConversations(client, agent, conversationQuery);
    expect(calls[1]?.args.p_employee_id).toBe("emp-agent");
  });

  it("skips the ad lookup when no chat came from an ad", async () => {
    const { client, calls } = admin({ mcp_inbox_conversations: { data: [listRows[1], listRows[2]] } });
    const rows = await listInboxConversations(client, owner, conversationQuery);
    expect(calls).toHaveLength(1);
    expect(rows.every((r) => r.ad === null)).toBe(true);
  });

  it("keeps the list when the attribution function is not deployed yet", async () => {
    const { client } = admin({
      mcp_inbox_conversations: { data: listRows },
      mcp_inbox_ctwa_conversations: { error: { message: "function does not exist" } },
    });
    const rows = await listInboxConversations(client, owner, conversationQuery);
    expect(rows).toHaveLength(3);
    expect(rows[0].ad).toBeUndefined();
  });
});

describe("readInboxCtwaAds", () => {
  it("passes the period and scope and turns numeric text into numbers", async () => {
    const { client, calls } = admin({
      mcp_inbox_ctwa_ads: {
        data: [{ ad_id: "1", headline: "H", source_url: null, chats: "3", linked_leads: "3", buyers: "2", purchases: "2", revenue: "310000.50" }],
      },
    });
    const rows = await readInboxCtwaAds(client, agent, { dateStart: "2026-11-23", dateEnd: "2026-11-29", channel: null });
    expect(calls[0]).toEqual({
      fn: "mcp_inbox_ctwa_ads",
      args: { p_user_id: "user-2", p_organization_id: "org-session", p_employee_id: "emp-agent", p_start: "2026-11-23", p_end: "2026-11-29" },
    });
    expect(rows[0]).toEqual({ ad_id: "1", headline: "H", source_url: null, chats: 3, linked_leads: 3, buyers: 2, purchases: 2, revenue: 310000.5 });
  });
});

const summaryQuery = { dateStart: "2026-11-23", dateEnd: "2026-11-29", channel: null };
const ads: InboxCtwaAdRow[] = [
  { ad_id: "A", headline: "Hidden Gem", source_url: null, chats: 4, linked_leads: 4, buyers: 1, purchases: 1, revenue: 210000 },
  { ad_id: null, headline: null, source_url: null, chats: 2, linked_leads: 0, buyers: 0, purchases: 0, revenue: 0 },
];
const readChannels = async (): Promise<InboxSummaryRow[]> => [];

describe("inbox.summary ads", () => {
  it("adds ads with the chat to buyer share", async () => {
    const result = await inboxSummaryResult(owner, summaryQuery, readChannels, async () => ads);
    expect(result.ads?.[0]).toMatchObject({ ad_id: "A", buyers: 1, chat_to_buyer_pct: 25 });
    expect(result.ads?.[1].chat_to_buyer_pct).toBe(0);
    expect(result.ads_how_to_read).toContain("ad_id");
  });

  it("leaves ads null for Instagram or Messenger only", async () => {
    let called = false;
    const result = await inboxSummaryResult(owner, { ...summaryQuery, channel: "instagram" }, readChannels, async () => {
      called = true;
      return ads;
    });
    expect(called).toBe(false);
    expect(result.ads).toBeNull();
  });

  it("keeps the summary when ads cannot be read, but not when access is denied", async () => {
    const failed = await inboxSummaryResult(owner, summaryQuery, readChannels, async () => {
      throw new Error("query_failed");
    });
    expect(failed.ads).toBeNull();
    await expect(inboxSummaryResult(owner, summaryQuery, readChannels, async () => {
      throw new Error("forbidden");
    })).rejects.toThrow("forbidden");
  });

  it("leaves ads null when no reader is wired", async () => {
    const result = await inboxSummaryResult(owner, summaryQuery, readChannels);
    expect(result.ads).toBeNull();
  });
});

function breakdown(level: "ad" | "adset", start = "2026-11-23", end = "2026-11-29"): AdsBreakdown {
  const row = (id: string, name: string, spend: number) => ({
    id, name, campaign_id: "c", campaign_name: "C", adset_id: null, adset_name: null, delivery: "Active",
    spend, impressions: 1000, clicks: 10, reach: 800, results: 5, results_label: "messaging conversations started",
    result_value: null, rank: 1, ctr: 1, cpc: 1, cpm: 1, cost_per_result: 1, roas: null, share_of_spend: 50, share_of_results: 50,
  });
  return {
    period: { start, end, clipped: false },
    level,
    how_to_read: "",
    accounts: [{
      platform: "meta", label: "Sate Sultan PIK", account_id: "1", status: "ok", currency: "IDR",
      spend: 1000, impressions: 2000, clicks: 20, reach: 1600, ctr: 1, cpc: 1, cpm: 1,
      rows: [row("A", "Hidden Gem", 600000), row("B", "Sop Sumsum", 400000)],
      rows_truncated: false,
      best: { lowest_cost_per_result: null, most_results: null, highest_ctr: null, lowest_cpm: null },
      note: null, error: null,
    }],
    readings: [],
    notes: [],
  };
}

describe("ads.performance.breakdown WhatsApp buyers", () => {
  it("matches ad rows by Meta ad id and computes cost per buyer and real ROAS", () => {
    const merged = mergeCtwaIntoBreakdown(breakdown("ad"), [
      { ad_id: "A", headline: null, source_url: null, chats: 10, linked_leads: 10, buyers: 3, purchases: 4, revenue: 1200000 },
      { ad_id: "Z", headline: null, source_url: null, chats: 5, linked_leads: 5, buyers: 0, purchases: 0, revenue: 0 },
      { ad_id: null, headline: null, source_url: null, chats: 2, linked_leads: 0, buyers: 0, purchases: 0, revenue: 0 },
    ]);
    const [a, b] = merged.accounts[0].rows;
    expect(a.ctwa).toEqual({
      whatsapp_chats: 10, buyers: 3, purchases: 4, revenue: 1200000,
      cost_per_buyer: 200000, real_roas: 2, chat_to_buyer_pct: 30,
    });
    expect(b.ctwa).toBeNull();
    expect(merged.ctwa.status).toBe("ok");
    expect(merged.ctwa.chats_without_listed_ad).toBe(7);
    expect(merged.ctwa.readings[0]).toContain("Hidden Gem has the lowest cost per WhatsApp buyer at 200000 IDR");
  });

  it("does not attach buyers to ad set rows", () => {
    const merged = mergeCtwaIntoBreakdown(breakdown("adset"), []);
    expect(merged.ctwa.status).toBe("not_for_level");
    expect(merged.accounts[0].rows[0]).not.toHaveProperty("ctwa");
  });

  it("needs inbox:read and a window of at most 93 days", async () => {
    let calls = 0;
    const read = async () => {
      calls += 1;
      return [] as InboxCtwaAdRow[];
    };
    const noInbox = { ...owner, scopes: ["ads:read"] } as McpAuthContext;
    expect((await attachCtwaToBreakdown(noInbox, breakdown("ad"), read)).ctwa.status).toBe("unavailable");
    expect((await attachCtwaToBreakdown(owner, breakdown("ad", "2026-08-01", "2026-11-29"), read)).ctwa.status).toBe("unavailable");
    expect(calls).toBe(0);
    expect((await attachCtwaToBreakdown(owner, breakdown("ad"), read)).ctwa.status).toBe("ok");
    expect(calls).toBe(1);
  });

  it("keeps the breakdown when attribution fails", async () => {
    const merged = await attachCtwaToBreakdown(owner, breakdown("ad"), async () => {
      throw new Error("query_failed");
    });
    expect(merged.ctwa.status).toBe("unavailable");
    expect(merged.accounts[0].rows).toHaveLength(2);
  });
});
