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

const GRACE_MS = 30 * 24 * 60 * 60 * 1000;

export interface HiddenTalentRow {
  kind: "name" | "photo";
  id: string;
  talentId: string;
  label: string;
  deletedAt: string;
}

function hideError(error: { message?: string }, fallback: string): Error {
  if (error.message?.includes("restore_expired")) return new Error("Waktu 30 hari sudah lewat.");
  if (error.message?.includes("duplicate") || error.message?.includes("23505")) {
    return new Error("Nama ini sudah dipakai orang lain.");
  }
  return new Error(error.message || fallback);
}

export async function shotJobDocuments(organizationId: string): Promise<unknown[]> {
  const { data, error } = await db.from("catalog_shot_jobs").select("document").eq("organization_id", organizationId);
  if (error) throw error;
  return (data ?? []).map((row: { document?: unknown }) => row.document);
}

export async function hideTalentPhoto(organizationId: string, photoId: string): Promise<void> {
  const { error } = await db
    .from("catalog_talent_photos")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", photoId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null);
  if (error) throw hideError(error, "Foto belum bisa dihapus.");
}

/** Hide the person and every photo that is still visible. Rows stay for 30 days. */
export async function hideTalentName(organizationId: string, talentId: string): Promise<void> {
  const stamp = new Date().toISOString();
  const photos = await db
    .from("catalog_talent_photos")
    .update({ deleted_at: stamp })
    .eq("organization_id", organizationId)
    .eq("talent_id", talentId)
    .is("deleted_at", null);
  if (photos.error) throw hideError(photos.error, "Foto belum bisa dihapus.");
  const person = await db
    .from("catalog_talents")
    .update({ deleted_at: stamp })
    .eq("id", talentId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null);
  if (person.error) throw hideError(person.error, "Nama belum bisa dihapus.");
}

export async function listHiddenTalent(organizationId: string): Promise<HiddenTalentRow[]> {
  const since = new Date(Date.now() - GRACE_MS).toISOString();
  const [names, photos, everyone] = await Promise.all([
    db
      .from("catalog_talents")
      .select("id, name, deleted_at")
      .eq("organization_id", organizationId)
      .not("deleted_at", "is", null)
      .gte("deleted_at", since),
    db
      .from("catalog_talent_photos")
      .select("id, talent_id, label, deleted_at")
      .eq("organization_id", organizationId)
      .not("deleted_at", "is", null)
      .gte("deleted_at", since),
    db.from("catalog_talents").select("id, name").eq("organization_id", organizationId),
  ]);
  if (names.error) throw hideError(names.error, "Daftar yang dihapus belum bisa dimuat.");
  if (photos.error) throw hideError(photos.error, "Daftar yang dihapus belum bisa dimuat.");
  if (everyone.error) throw hideError(everyone.error, "Daftar yang dihapus belum bisa dimuat.");
  const nameOf = new Map<string, string>();
  for (const row of everyone.data ?? []) nameOf.set(row.id, row.name);
  const people: HiddenTalentRow[] = (names.data ?? []).map((row: { id: string; name: string; deleted_at: string }) => ({
    kind: "name" as const,
    id: row.id,
    talentId: row.id,
    label: row.name,
    deletedAt: row.deleted_at,
  }));
  const loose: HiddenTalentRow[] = (photos.data ?? []).map(
    (row: { id: string; talent_id: string; label: string; deleted_at: string }) => ({
      kind: "photo" as const,
      id: row.id,
      talentId: row.talent_id,
      label: `${nameOf.get(row.talent_id) ?? "Orang"} — ${row.label || "foto"}`,
      deletedAt: row.deleted_at,
    }),
  );
  return [...people, ...loose].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt) || a.label.localeCompare(b.label));
}

async function freePosition(organizationId: string, talentId: string, position: number): Promise<number> {
  const { data, error } = await db
    .from("catalog_talent_photos")
    .select("position")
    .eq("organization_id", organizationId)
    .eq("talent_id", talentId)
    .is("deleted_at", null);
  if (error) throw hideError(error, "Foto belum bisa dikembalikan.");
  const taken = new Set<number>((data ?? []).map((row: { position: number }) => row.position));
  if (!taken.has(position)) return position;
  let next = 0;
  for (const value of taken) if (value >= next) next = value + 1;
  return next;
}

async function restorePhotoRow(organizationId: string, photoId: string): Promise<void> {
  const { data, error } = await db
    .from("catalog_talent_photos")
    .select("id, talent_id, position, deleted_at")
    .eq("id", photoId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw hideError(error, "Foto belum bisa dikembalikan.");
  if (!data?.deleted_at) return;
  const position = await freePosition(organizationId, data.talent_id, data.position);
  const saved = await db
    .from("catalog_talent_photos")
    .update({ deleted_at: null, position })
    .eq("id", photoId)
    .eq("organization_id", organizationId);
  if (saved.error) throw hideError(saved.error, "Foto belum bisa dikembalikan.");
}

async function restorePersonRow(organizationId: string, talentId: string): Promise<string | null> {
  const { data, error } = await db
    .from("catalog_talents")
    .select("id, external_id, deleted_at")
    .eq("id", talentId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw hideError(error, "Nama belum bisa dikembalikan.");
  if (!data?.deleted_at) return null;
  const taken = await db
    .from("catalog_talents")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("external_id", data.external_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (taken.error) throw hideError(taken.error, "Nama belum bisa dikembalikan.");
  if (taken.data) throw new Error("Nama ini sudah dipakai orang lain.");
  const saved = await db
    .from("catalog_talents")
    .update({ deleted_at: null })
    .eq("id", talentId)
    .eq("organization_id", organizationId);
  if (saved.error) throw hideError(saved.error, "Nama belum bisa dikembalikan.");
  return data.deleted_at as string;
}

export async function restoreTalentPhoto(organizationId: string, photoId: string, talentId: string): Promise<void> {
  await restorePersonRow(organizationId, talentId);
  await restorePhotoRow(organizationId, photoId);
}

/** Put the name back, and the photos that were hidden with it or after it. */
export async function restoreTalentName(organizationId: string, talentId: string): Promise<void> {
  const deletedAt = await restorePersonRow(organizationId, talentId);
  if (!deletedAt) return;
  const { data, error } = await db
    .from("catalog_talent_photos")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("talent_id", talentId)
    .gte("deleted_at", deletedAt);
  if (error) throw hideError(error, "Foto belum bisa dikembalikan.");
  for (const row of data ?? []) await restorePhotoRow(organizationId, row.id);
}
