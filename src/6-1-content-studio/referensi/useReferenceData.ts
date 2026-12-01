import { useQuery } from "@tanstack/react-query";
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
