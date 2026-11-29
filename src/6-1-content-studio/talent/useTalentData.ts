import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/shared/lib/supabaseClient";
import { useOrgBootstrapPending } from "@/shared/auth/hooks/useOrgBootstrapPending";
import { isMissingRelationError, readAll, readAllOptional, signCatalogMedia } from "../shared/catalogQuery";
import { buildTalents, type TalentItem, type TalentPhotoRow, type TalentRow } from "./talentData";

/** The hide column arrives with the migration. Until then, read every row. */
function missingDeletedAt(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const row = error as { code?: string; message?: string; details?: string; hint?: string };
  const blob = `${row.code ?? ""} ${row.message ?? ""} ${row.details ?? ""} ${row.hint ?? ""}`.toLowerCase();
  return blob.includes("deleted_at");
}

async function readTalentTable<T>(table: string, columns: string, orgId: string): Promise<T[]> {
  const live = (query: { is: (column: string, value: null) => unknown }) => query.is("deleted_at", null);
  try {
    return await readAll<T>(supabase, table, columns, orgId, live);
  } catch (error) {
    if (missingDeletedAt(error)) return readAllOptional<T>(supabase, table, columns, orgId);
    if (isMissingRelationError(error)) return [];
    throw error;
  }
}

export function useTalentData() {
  const { organizationId, orgBootstrapPending } = useOrgBootstrapPending();
  return useQuery({
    queryKey: ["content-studio", "talents", organizationId],
    enabled: Boolean(organizationId) && !orgBootstrapPending,
    queryFn: async (): Promise<{ talents: TalentItem[]; photos: Record<string, string> }> => {
      const orgId = organizationId as string;
      const [rows, photos] = await Promise.all([
        readTalentTable<TalentRow>("catalog_talents", "id, external_id, name, created_at", orgId),
        readTalentTable<TalentPhotoRow>(
          "catalog_talent_photos",
          "id, talent_id, file_path, label, storage_path, ref, position",
          orgId,
        ),
      ]);
      const talents = buildTalents(rows, photos);
      const signed = await signCatalogMedia(
        supabase,
        photos.map((photo) => photo.storage_path).filter((path): path is string => Boolean(path)),
      );
      return { talents, photos: signed };
    },
  });
}
