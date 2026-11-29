import type { LibraryPhoto } from "../library/libraryData";

export interface TalentItem {
  id: string;
  externalId: string;
  nama: string;
  fotos: LibraryPhoto[];
}

export interface TalentRow {
  id: string;
  external_id: string;
  name: string;
  created_at: string;
}

export interface TalentPhotoRow {
  id: string;
  talent_id: string;
  file_path: string;
  label: string;
  storage_path: string | null;
  ref?: string | null;
  position: number;
}

const byPos = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

export function talentSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "orang";
}

/** Next free slug. `budi` stays, the next person with the same name becomes `budi-2`. */
export function nextTalentSlug(name: string, taken: string[]): string {
  const base = talentSlug(name);
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base}-${n}`)) n += 1;
  return `${base}-${n}`.slice(0, 80);
}

export function buildTalents(rows: TalentRow[], photos: TalentPhotoRow[]): TalentItem[] {
  return rows
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.external_id.localeCompare(b.external_id))
    .map((row) => ({
      id: row.id,
      externalId: row.external_id,
      nama: row.name,
      fotos: photos
        .filter((photo) => photo.talent_id === row.id)
        .sort(byPos)
        .map((photo) => ({
          id: photo.id,
          file: photo.file_path,
          label: photo.label,
          storagePath: photo.storage_path,
          ref: photo.ref ?? "",
          position: photo.position,
        })),
    }));
}
