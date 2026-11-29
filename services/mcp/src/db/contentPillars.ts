import type { SupabaseClient } from "@supabase/supabase-js";

type Session = { userId: string; organizationId: string };

export type FunnelStage = "top" | "middle" | "bottom";

export type PillarBalanceRow = {
  content_pillar_id: string;
  name: string;
  category: string | null;
  funnel_stage: FunnelStage;
  is_default: boolean;
  description: string | null;
  count: number;
};

export type PillarBalanceStored = {
  month: string;
  pillars: PillarBalanceRow[];
  plans_without_pillar: number;
};

export type PlanPillarSet = {
  id: string;
  title: string;
  content_pillar_id: string;
  pillar_name: string;
};

function rpcError(message: string): Error {
  for (const code of ["not_a_member", "forbidden", "not_found"]) {
    if (message.includes(code)) return new Error(code);
  }
  if (message.includes("invalid_input")) return new Error("invalid_input");
  return new Error("request_failed");
}

function funnelOf(value: unknown): FunnelStage {
  return value === "middle" || value === "bottom" ? value : "top";
}

/** The Content Pillar Tracker numbers for one month (YYYY-MM), counted like the dashboard. */
export async function listContentPillarBalance(
  admin: SupabaseClient,
  ctx: Session,
  month: string,
): Promise<PillarBalanceStored> {
  const { data, error } = await admin.rpc("mcp_list_content_pillar_balance", {
    p_user_id: ctx.userId,
    p_organization_id: ctx.organizationId,
    p_month: month,
  });
  if (error) throw rpcError(error.message ?? "");
  const row = (data ?? {}) as Partial<PillarBalanceStored>;
  return {
    month: typeof row.month === "string" ? row.month : month,
    pillars: (Array.isArray(row.pillars) ? row.pillars : []).map((pillar) => ({
      ...pillar,
      funnel_stage: funnelOf(pillar.funnel_stage),
      count: typeof pillar.count === "number" ? pillar.count : 0,
    })),
    plans_without_pillar: typeof row.plans_without_pillar === "number" ? row.plans_without_pillar : 0,
  };
}

export async function setContentPlanPillar(
  admin: SupabaseClient,
  ctx: Session,
  input: { id: string; contentPillarId: string },
): Promise<PlanPillarSet> {
  const { data, error } = await admin.rpc("mcp_set_content_plan_pillar", {
    p_user_id: ctx.userId,
    p_organization_id: ctx.organizationId,
    p_id: input.id,
    p_content_pillar_id: input.contentPillarId,
  });
  if (error) throw rpcError(error.message ?? "");
  if (!data) throw new Error("not_found");
  return data as PlanPillarSet;
}
