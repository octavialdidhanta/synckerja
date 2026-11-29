import { supabase } from "@/shared/lib/supabaseClient";
import {
  locationPhotoError,
  locationPhotoExtension,
  locationPhotoLabel,
  locationPhotoObjectPath,
  nextPhotoPosition,
} from "../library/locationPhoto";
import { CATALOG_MEDIA_BUCKET } from "../shared/catalogQuery";

// Talent tables arrive with the migration and are not in the generated client types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export { nextPhotoPosition };

/** Flow name. Distinct from product and location files. */
export function talentPhotoFilePath(photoId: string, extension: string): string {
  return `foto/talent/${photoId}.${extension}`;
}

export async function addTalentPhoto(input: {
  organizationId: string;
  talentId: string;
  label: string;
  position: number;
  file: File;
}): Promise<string> {
  const invalid = locationPhotoError(input.file);
  if (invalid) throw new Error(invalid);
  const extension = locationPhotoExtension(input.file.type);
  if (!extension) throw new Error("Pakai foto JPEG, PNG, atau WebP.");
  const id = crypto.randomUUID();
  const storagePath = locationPhotoObjectPath(input.organizationId, id, extension);
  const contentType = input.file.type === "image/jpg" ? "image/jpeg" : input.file.type;
  const { error } = await db.from("catalog_talent_photos").insert({
    id,
    organization_id: input.organizationId,
    talent_id: input.talentId,
    file_path: talentPhotoFilePath(id, extension),
    label: locationPhotoLabel(input.label),
    position: input.position,
  });
  if (error) throw error;
  const uploaded = await supabase.storage.from(CATALOG_MEDIA_BUCKET).upload(storagePath, input.file, {
    upsert: true,
    contentType,
  });
  if (uploaded.error) {
    await db.from("catalog_talent_photos").delete().eq("id", id).eq("organization_id", input.organizationId);
    throw uploaded.error;
  }
  const saved = await db
    .from("catalog_talent_photos")
    .update({ storage_path: storagePath })
    .eq("id", id)
    .eq("organization_id", input.organizationId);
  if (saved.error) {
    await supabase.storage.from(CATALOG_MEDIA_BUCKET).remove([storagePath]);
    await db.from("catalog_talent_photos").delete().eq("id", id).eq("organization_id", input.organizationId);
    throw saved.error;
  }
  return id;
}

export async function saveTalentPhotoRef(organizationId: string, photoId: string, ref: string): Promise<void> {
  const text = ref.trim().slice(0, 200);
  const { error } = await db
    .from("catalog_talent_photos")
    .update({ ref: text || null })
    .eq("id", photoId)
    .eq("organization_id", organizationId);
  if (error) throw error;
}
