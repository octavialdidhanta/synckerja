import { deepStrictEqual as assertEquals } from "node:assert";
import { applyCtwaStatsToRows, maybeEnrichMetaRowsWithCtwa, type AdParents } from "./metaAdsCtwaAttribution.ts";

const stats = [
  { ad_id: "A1", chats: 10, buyers: 3, revenue: 900000 },
  { ad_id: "A2", chats: 5, buyers: 1, revenue: 100000 },
  { ad_id: "A3", chats: 4, buyers: 0, revenue: 0 },
];
const parents = new Map<string, AdParents>([
  ["A1", { adset_id: "S1", campaign_id: "C1" }],
  ["A2", { adset_id: "S1", campaign_id: "C1" }],
  ["A3", { adset_id: "S2", campaign_id: "C2" }],
]);

Deno.test("ad rows match by ad id", () => {
  const rows: Record<string, unknown>[] = [{ ad_id: "A1", spend: "300000" }, { ad_id: "A9", spend: "5000" }];
  applyCtwaStatsToRows("ad", rows, stats, parents);
  assertEquals(rows[0].ctwa_whatsapp_chats, 10);
  assertEquals(rows[0].ctwa_buyers, 3);
  assertEquals(rows[0].ctwa_cost_per_buyer, 100000);
  assertEquals(rows[0].ctwa_real_roas, 3);
  assertEquals(rows[0].ctwa_chat_to_buyer_rate, 30);
  assertEquals(rows[1].ctwa_whatsapp_chats, null);
});

Deno.test("ad set and campaign rows add up their ads", () => {
  const adsets: Record<string, unknown>[] = [{ adset_id: "S1", spend: 400000 }, { adset_id: "S2", spend: 50000 }];
  applyCtwaStatsToRows("adset", adsets, stats, parents);
  assertEquals(adsets[0].ctwa_whatsapp_chats, 15);
  assertEquals(adsets[0].ctwa_buyers, 4);
  assertEquals(adsets[0].ctwa_revenue, 1000000);
  assertEquals(adsets[0].ctwa_cost_per_buyer, 100000);
  assertEquals(adsets[1].ctwa_buyers, 0);
  assertEquals(adsets[1].ctwa_cost_per_buyer, null);

  const campaigns: Record<string, unknown>[] = [{ campaign_id: "C1", spend: 0 }];
  applyCtwaStatsToRows("campaign", campaigns, stats, parents);
  assertEquals(campaigns[0].ctwa_whatsapp_chats, 15);
  assertEquals(campaigns[0].ctwa_real_roas, null);
});

function fakeAdmin(result: { data?: unknown[]; error?: { message: string } }) {
  const calls: Record<string, unknown>[] = [];
  return {
    calls,
    client: { rpc: (_fn: string, args: Record<string, unknown>) => (calls.push(args), Promise.resolve({ data: result.data ?? null, error: result.error ?? null })) } as unknown as Parameters<typeof maybeEnrichMetaRowsWithCtwa>[0],
  };
}

Deno.test("skips parents for ad rows and nulls keys on failure", async () => {
  let parentCalls = 0;
  const resolve = (_ids: string[]) => {
    parentCalls += 1;
    return Promise.resolve(parents);
  };
  const ok = fakeAdmin({ data: stats });
  const adRows: Record<string, unknown>[] = [{ ad_id: "A2", spend: 100000 }];
  await maybeEnrichMetaRowsWithCtwa(ok.client, "org", "ad", "2026-11-23", "2026-11-29", adRows, resolve);
  assertEquals(adRows[0].ctwa_buyers, 1);
  assertEquals(parentCalls, 0);
  assertEquals(ok.calls[0], { p_organization_id: "org", p_start: "2026-11-23", p_end: "2026-11-29" });

  const bad = fakeAdmin({ error: { message: "boom" } });
  const rows: Record<string, unknown>[] = [{ adset_id: "S1", spend: 1 }];
  await maybeEnrichMetaRowsWithCtwa(bad.client, "org", "adset", "2026-11-23", "2026-11-29", rows, resolve);
  assertEquals(rows[0].ctwa_whatsapp_chats, null);
});

Deno.test("periods longer than 93 days are not queried", async () => {
  const admin = fakeAdmin({ data: stats });
  const rows: Record<string, unknown>[] = [{ ad_id: "A1", spend: 1 }];
  await maybeEnrichMetaRowsWithCtwa(admin.client, "org", "ad", "2026-01-01", "2026-11-29", rows, () => Promise.resolve(parents));
  assertEquals(admin.calls.length, 0);
  assertEquals(rows[0].ctwa_buyers, null);
});
