import { supabase } from "@/shared/lib/supabaseClient";
import { buildLocations, buildMenus, type LocationPhotoRow, type LocationRow, type LocationSectionRow, type MenuFieldRow, type MenuPhotoRow, type MenuRow } from "@/6-1-content-studio/library/libraryData";
import { parseShotJob, type ShotJob } from "@/6-1-content-studio/shots/shotData";
import { readAll, readAllOptional, signCatalogMedia } from "@/6-1-content-studio/shared/catalogQuery";
import { buildTalents, type TalentPhotoRow, type TalentRow } from "@/6-1-content-studio/talent/talentData";
import { parseToneBody, type Tone } from "@/6-1-content-studio/referensi/tone";
import { buildShotStillPrompt, motionAction, shotForPlanRow, shotGradeText, shotRefCaption, stillAction, stillRefs } from "@/6-1-dashboard/lib/shotStillPhoto";

export interface ShotStillAttachment {
  caption: string;
  imageBase64: string;
  mimeType: string;
}

export interface ShotStillBundle {
  still: string;
  prompt: string;
  attachments: ShotStillAttachment[];
}

async function readJobs(organizationId: string): Promise<ShotJob[]> {
  const rows = await readAllOptional<{ external_id: string; document: Record<string, unknown> }>(
    supabase,
    "catalog_shot_jobs",
    "external_id, document",
    organizationId,
  );
  return rows.map((row) => parseShotJob(row.external_id, row.document ?? {}));
}

export async function loadShotVideoLines(
  organizationId: string,
  planId: string,
  rowIndex: number,
): Promise<{ motion: string; framing: string; look: string } | null> {
  const found = shotForPlanRow(await readJobs(organizationId), planId, rowIndex);
  if (!found) return null;
  const styleRows = await readAllOptional<{ field_key: string; body: string }>(
    supabase,
    "catalog_style_fields",
    "field_key, body",
    organizationId,
  );
  const tone = parseToneBody(styleRows.find((row) => row.field_key === "tone")?.body ?? "");
  return {
    motion: motionAction(found.shot.action),
    framing: stillAction(found.shot.action),
    look: shotGradeText(tone, found.job.rekam),
  };
}

export async function loadShotStillSentence(
  organizationId: string,
  planId: string,
  rowIndex: number,
): Promise<string | null> {
  const found = shotForPlanRow(await readJobs(organizationId), planId, rowIndex);
  if (!found) return null;
  const still = stillAction(found.shot.action);
  return still || null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const size = 0x8000;
  for (let i = 0; i < bytes.length; i += size) {
    binary += String.fromCharCode(...bytes.subarray(i, i + size));
  }
  return btoa(binary);
}

async function imageFromUrl(url: string): Promise<{ imageBase64: string; mimeType: string } | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const mimeType = blob.type || "image/jpeg";
    return { imageBase64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())), mimeType };
  } catch {
    return null;
  }
}

/** Still prompt and catalog photos for one storyboard row. Null when this plan has no shot at that index. */
export async function loadShotStillBundle(input: {
  organizationId: string;
  planId: string;
  rowIndex: number;
  stillText?: string;
}): Promise<ShotStillBundle | null> {
  const found = shotForPlanRow(await readJobs(input.organizationId), input.planId, input.rowIndex);
  if (!found) return null;
  const live = (query: { is: (column: string, value: null) => unknown }) => query.is("deleted_at", null);
  const [menuRows, fields, menuPhotos, locs, locPhotos, sections, talentRows, talentPhotos, styleRows] = await Promise.all([
    readAll<MenuRow>(supabase, "catalog_menus", "id,external_id,name,aliases,created_at", input.organizationId),
    readAll<MenuFieldRow>(supabase, "catalog_menu_fields", "menu_id,field_key,body,position", input.organizationId),
    readAll<MenuPhotoRow>(supabase, "catalog_menu_photos", "id,menu_id,file_path,label,storage_path,ref,position", input.organizationId, live),
    readAll<LocationRow>(supabase, "catalog_locations", "id,external_id,name,created_at", input.organizationId),
    readAll<LocationPhotoRow>(
      supabase,
      "catalog_location_photos",
      "id,location_id,file_path,label,storage_path,ref,description,areas,position",
      input.organizationId,
      live,
    ),
    readAll<LocationSectionRow>(supabase, "catalog_location_sections", "location_id,title,body,areas,position", input.organizationId),
    readAllOptional<TalentRow>(supabase, "catalog_talents", "id, external_id, name, created_at", input.organizationId),
    readAllOptional<TalentPhotoRow>(
      supabase,
      "catalog_talent_photos",
      "id, talent_id, file_path, label, storage_path, ref, position",
      input.organizationId,
    ),
    readAllOptional<{ field_key: string; body: string }>(
      supabase,
      "catalog_style_fields",
      "field_key, body",
      input.organizationId,
    ),
  ]);
  const refs = stillRefs(found.shot, found.job, buildMenus(menuRows, fields, menuPhotos), buildLocations(locs, locPhotos, sections), buildTalents(talentRows, talentPhotos));
  const signed = await signCatalogMedia(
    supabase,
    refs.map((photo) => photo.storagePath).filter((path): path is string => Boolean(path)),
  );
  const attachments: ShotStillAttachment[] = [];
  for (const photo of refs) {
    const url = photo.url ?? (photo.storagePath ? signed[photo.storagePath] : undefined);
    if (!url) continue;
    const image = await imageFromUrl(url);
    if (!image) continue;
    attachments.push({ caption: shotRefCaption(photo), ...image });
  }
  const toneBody = styleRows.find((row) => row.field_key === "tone")?.body ?? "";
  const tone: Tone | null = parseToneBody(toneBody);
  const still = input.stillText?.trim() || stillAction(found.shot.action);
  return {
    still,
    prompt: buildShotStillPrompt({
      still,
      voice: found.shot.vo,
      capture: found.job.rekam,
      tone,
      refs,
    }),
    attachments,
  };
}
