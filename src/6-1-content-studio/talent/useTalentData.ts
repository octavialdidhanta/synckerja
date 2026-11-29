import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/shared/lib/supabaseClient";
import { useOrgBootstrapPending } from "@/shared/auth/hooks/useOrgBootstrapPending";
import { readAllOptional, signCatalogMedia } from "../shared/catalogQuery";
import { buildTalents, type TalentItem, type TalentPhotoRow, type TalentRow } from "./talentData";

export function useTalentData() {
  const { organizationId, orgBootstrapPending } = useOrgBootstrapPending();
  return useQuery({
    queryKey: ["content-studio", "talents", organizationId],
    enabled: Boolean(organizationId) && !orgBootstrapPending,
    queryFn: async (): Promise<{ talents: TalentItem[]; photos: Record<string, string> }> => {
      const orgId = organizationId as string;
      const [rows, photos] = await Promise.all([
        readAllOptional<TalentRow>(supabase, "catalog_talents", "id, external_id, name, created_at", orgId),
        readAllOptional<TalentPhotoRow>(
          supabase,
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
