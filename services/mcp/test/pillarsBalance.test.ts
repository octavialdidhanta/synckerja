import { describe, expect, it } from "vitest";
import {
  chosenPillar,
  funnelTotals,
  jakartaMonth,
  monthOfPostDate,
  pillarsBalanceInput,
  pillarsBalanceResult,
  shortestFunnel,
} from "../src/tools/content/pillarsBalance";
import { updatePlanInput } from "../src/tools/content/plansUpdate";
import type { PillarBalanceRow } from "../src/db/contentPillars";

const pillar = (id: string, funnel_stage: PillarBalanceRow["funnel_stage"], count: number): PillarBalanceRow => ({
  content_pillar_id: id,
  name: `Pillar ${id}`,
  category: null,
  funnel_stage,
  is_default: true,
  description: null,
  count,
});

// November 2026 on the Sate Sultan PIK dashboard: 14 Awareness, 4 Consideration, 1 Conversion.
const november = [pillar("a", "top", 10), pillar("b", "top", 4), pillar("c", "middle", 4), pillar("d", "bottom", 1), pillar("e", "bottom", 0)];

describe("content.pillars.balance", () => {
  it("adds up the funnel like the dashboard", () => {
    expect(funnelTotals(november)).toEqual([
      { funnel_stage: "top", label: "Awareness", count: 14, share_pct: 74 },
      { funnel_stage: "middle", label: "Consideration", count: 4, share_pct: 21 },
      { funnel_stage: "bottom", label: "Conversion", count: 1, share_pct: 5 },
    ]);
    expect(shortestFunnel(funnelTotals(november))).toBe("bottom");
  });

  it("sends an empty month to the bottom of the funnel first", () => {
    expect(shortestFunnel(funnelTotals([]))).toBe("bottom");
    expect(shortestFunnel(funnelTotals([pillar("x", "bottom", 3), pillar("y", "top", 3)]))).toBe("middle");
  });

  it("uses the Jakarta month and the post date month", () => {
    expect(jakartaMonth(new Date("2026-11-30T18:00:00Z"))).toBe("2026-12");
    expect(monthOfPostDate("2026-12-02", new Date("2026-11-29T00:00:00Z"))).toBe("2026-12");
    expect(monthOfPostDate(undefined, new Date("2026-11-29T00:00:00Z"))).toBe("2026-11");
  });

  it("shows the chosen pillar at gate 2, or nothing when it is not active here", () => {
    const stored = { month: "2026-11", pillars: november, plans_without_pillar: 2 };
    expect(chosenPillar(stored, "c")).toEqual({
      content_pillar_id: "c",
      name: "Pillar c",
      funnel_stage: "middle",
      funnel: "Consideration",
      count_this_month: 4,
    });
    expect(chosenPillar(stored, "zzz")).toBeNull();
  });

  it("returns totals, the short stage, and the month asked", async () => {
    const result = await pillarsBalanceResult(
      { userId: "u", organizationId: "o" } as never,
      "2026-11",
      async (_ctx, month) => ({ month, pillars: november, plans_without_pillar: 2 }),
    );
    expect(result.month).toBe("2026-11");
    expect(result.total).toBe(19);
    expect(result.shortest_funnel).toBe("bottom");
    expect(result.plans_without_pillar).toBe(2);
  });

  it("checks its inputs", () => {
    expect(pillarsBalanceInput.safeParse({}).success).toBe(true);
    expect(pillarsBalanceInput.safeParse({ month: "2026-11" }).success).toBe(true);
    expect(pillarsBalanceInput.safeParse({ month: "2026-13" }).success).toBe(false);
  });
});

describe("content.plans.update pillar", () => {
  it("accepts a pillar alone", () => {
    const id = "85b2c2c4-ec7c-49a4-9d63-3ce27f2bd53b";
    expect(updatePlanInput.safeParse({ id, content_pillar_id: "3e61cfaf-74cc-45da-8afc-12284a4bfbba" }).success).toBe(true);
    expect(updatePlanInput.safeParse({ id }).success).toBe(false);
    expect(updatePlanInput.safeParse({ id, content_pillar_id: "nope" }).success).toBe(false);
  });
});
