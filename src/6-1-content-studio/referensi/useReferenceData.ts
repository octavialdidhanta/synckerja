import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/shared/lib/supabaseClient";
import { useOrgBootstrapPending } from "@/shared/auth/hooks/useOrgBootstrapPending";
import { readAll, signCatalogMedia } from "../shared/catalogQuery";
import { parseReference, type Reference, type ReferenceJob } from "./referenceData";

export interface ReferenceData {
  refs: Reference[];
  /** signed URLs of reference images, keyed by storage path */
  images: Record<string, string>;
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

export function useReferenceData() {
  const { organizationId } = useOrgBootstrapPending();
  return useQuery<ReferenceData>({
    queryKey: ["content-studio", "references", organizationId],
    enabled: Boolean(organizationId),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const rows = await readAll<{ external_id: string; document: Record<string, unknown> }>(
        supabase,
        "catalog_references",
        "id,external_id,document",
        organizationId as string,
      );
      const refs = rows.sort((a, b) => natural(a.external_id, b.external_id)).map((r) => parseReference(r.external_id, r.document));
      const paths = refs.flatMap((r) => [
        ...r.beats.map((b) => b.thumbPath),
        ...r.mg.flatMap((m) => [m.thumbPath, m.samplePath]),
      ]);
      const images = await signCatalogMedia(supabase, paths.filter((p): p is string => Boolean(p)));
      return { refs, images };
    },
  });
}

/** Videos the Agent reported from the referensi folder, with their analysis status. Refreshes every 30 s. */
export function useReferenceJobs() {
  const { organizationId } = useOrgBootstrapPending();
  return useQuery<ReferenceJob[]>({
    queryKey: ["content-studio", "reference-jobs", organizationId],
    enabled: Boolean(organizationId),
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("agent_jobs")
        .select("spec,status,error")
        .eq("organization_id", organizationId as string)
        .eq("kind", "reference_analysis")
        .order("created_at", { ascending: true })
        .limit(200);
      if (error) throw error;
      return (data ?? []).flatMap((row) => {
        const spec = (row.spec ?? {}) as Record<string, unknown>;
        return typeof spec.file === "string" ? [{ file: spec.file, status: String(row.status), error: row.error ?? null }] : [];
      });
    },
  });
}

type ReviewRpc = (
  fn: "catalog_reference_approve" | "catalog_reference_reanalyze",
  args: { p_organization_id: string; p_external_id: string },
) => Promise<{ error: { message: string } | null }>;

/** Approve a reference document or queue it for analysis again. Both refresh the reference list and jobs. */
export function useReferenceReview() {
  const { organizationId } = useOrgBootstrapPending();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (fn: "catalog_reference_approve" | "catalog_reference_reanalyze", externalId: string) => {
    if (!organizationId) throw new Error("Organisasi belum siap.");
    setBusy(externalId);
    try {
      const rpc = (supabase as unknown as { rpc: ReviewRpc }).rpc.bind(supabase);
      const { error } = await rpc(fn, { p_organization_id: organizationId, p_external_id: externalId });
      if (error) throw new Error(error.message);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["content-studio", "references", organizationId] }),
        qc.invalidateQueries({ queryKey: ["content-studio", "reference-jobs", organizationId] }),
      ]);
    } finally {
      setBusy(null);
    }
  };
  return {
    busy,
    approve: (externalId: string) => run("catalog_reference_approve", externalId),
    reanalyze: (externalId: string) => run("catalog_reference_reanalyze", externalId),
  };
}
