import { z } from "zod";
import type { McpAuthContext } from "../../authz/context";
import type { FunnelStage, PillarBalanceRow, PillarBalanceStored } from "../../db/contentPillars";
import { monthPattern } from "../inputs";

export const pillarsBalanceInput = z.object({
  month: z.string().regex(monthPattern).optional(),
}).strict();

export type ListPillarBalance = (ctx: McpAuthContext, month: string) => Promise<PillarBalanceStored>;

const FUNNEL_LABEL: Record<FunnelStage, string> = {
  top: "Awareness",
  middle: "Consideration",
  bottom: "Conversion",
};

/** YYYY-MM of today in Asia/Jakarta, the month the dashboard opens on. */
export function jakartaMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit" })
    .formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

/** The month a new plan counts in: its post_date month, or this month when it has none. */
export function monthOfPostDate(postDate: string | undefined, now: Date = new Date()): string {
  return postDate && monthPattern.test(postDate.slice(0, 7)) ? postDate.slice(0, 7) : jakartaMonth(now);
}

export type FunnelTotal = { funnel_stage: FunnelStage; label: string; count: number; share_pct: number };

export function funnelTotals(pillars: PillarBalanceRow[]): FunnelTotal[] {
  const total = pillars.reduce((sum, pillar) => sum + pillar.count, 0);
  return (["top", "middle", "bottom"] as FunnelStage[]).map((stage) => {
    const count = pillars.filter((pillar) => pillar.funnel_stage === stage).reduce((sum, pillar) => sum + pillar.count, 0);
    return {
      funnel_stage: stage,
      label: FUNNEL_LABEL[stage],
      count,
      share_pct: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  });
}

/** The funnel stage with the fewest plans this month; ties go to the lower funnel (closer to a sale). */
export function shortestFunnel(totals: FunnelTotal[]): FunnelStage {
  const order: FunnelStage[] = ["bottom", "middle", "top"];
  return order.reduce((best, stage) => {
    const count = totals.find((row) => row.funnel_stage === stage)?.count ?? 0;
    const bestCount = totals.find((row) => row.funnel_stage === best)?.count ?? 0;
    return count < bestCount ? stage : best;
  }, order[0]);
}

const HOW_TO_READ =
  "These are the Content Pillar Tracker numbers on the Synckerja dashboard for the month: every active pillar of the "
  + "organization plus the default pillars, one per name, with how many content plans in that month use it (by post date). "
  + "funnel_stage is top (Awareness), middle (Consideration) or bottom (Conversion). funnel lists the totals and share. "
  + "shortest_funnel is the stage with the fewest plans: steer the next concepts there unless the user asks for another stage, "
  + "and pick a pillar of that stage that fits the idea, preferring pillars with a low count. plans_without_pillar counts plans "
  + "in the month with no pillar; they are not in the tracker. Pass the chosen content_pillar_id to content.briefs.create.preview, "
  + "or set an existing plan with content.plans.update.";

export async function pillarsBalanceResult(
  ctx: McpAuthContext,
  month: string | undefined,
  list: ListPillarBalance,
) {
  const stored = await list(ctx, month ?? jakartaMonth());
  const funnel = funnelTotals(stored.pillars);
  return {
    month: stored.month,
    total: funnel.reduce((sum, row) => sum + row.count, 0),
    funnel,
    shortest_funnel: shortestFunnel(funnel),
    plans_without_pillar: stored.plans_without_pillar,
    pillars: stored.pillars,
    how_to_read: HOW_TO_READ,
  };
}

/** For gate 2: the chosen pillar as the user will see it, or null when it is not an active pillar of this org. */
export function chosenPillar(
  stored: PillarBalanceStored,
  contentPillarId: string,
): { content_pillar_id: string; name: string; funnel_stage: FunnelStage; funnel: string; count_this_month: number } | null {
  const pillar = stored.pillars.find((row) => row.content_pillar_id === contentPillarId);
  if (!pillar) return null;
  return {
    content_pillar_id: pillar.content_pillar_id,
    name: pillar.name,
    funnel_stage: pillar.funnel_stage,
    funnel: FUNNEL_LABEL[pillar.funnel_stage],
    count_this_month: pillar.count,
  };
}
