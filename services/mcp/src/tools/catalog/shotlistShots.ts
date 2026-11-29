/**
 * Shot list shots as Content Studio (Shot List tab) reads them. Every shot a tool saves must carry the fields the
 * Flow prompt builder uses, so all shot lists look and behave the same:
 * - fotos: the catalog photo files this shot uses (product photos, one location photo, and the checked talent
 *   photos). Without it the tab falls back to every product photo and every location photo of the area. [] is
 *   allowed for a shot that is filmed with a phone and has no reference photo.
 * - action: the Flow prompt in English. A shot that shows a person opens with one TALENT block per checked person
 *   (expression from Gaya baku talent). A hands-only shot says only the hands are visible and has no TALENT block.
 * - angle, bicara, done, def: filled here when missing (def = the shot's own values, what "Reset ke default" restores).
 */

import type { McpAuthContext } from "../../authz/context";
import type { CatalogAddress, CatalogLocation, CatalogProduct, CatalogTalentList } from "../../db/catalog";

type Doc = Record<string, unknown>;

export interface ShotlistFinding {
  code: string;
  shots: string[];
  message: string;
}

export interface ShotlistCheck {
  errors: ShotlistFinding[];
  warnings: ShotlistFinding[];
}

const PERSON = /\b(he|his|him|the man|the woman|the talent|the creator)\b/i;
const HANDS_ONLY = /\bonly the hands\b/i;

function shotsOf(doc: Doc): Doc[] {
  return Array.isArray(doc.shots) ? (doc.shots as Doc[]) : [];
}

function idOf(shot: Doc, i: number): string {
  return typeof shot.id === "string" && shot.id.trim() ? shot.id.trim() : `#${i + 1}`;
}

export type ShotFotoProduct = { id: string; name: string; aliases?: string[]; photos: string[] };
export type ShotFotoLocation = {
  id: string;
  name: string;
  photos: Array<{ file: string; areas: string[]; position: number }>;
};
export type ShotFotoTalent = { id: string; name: string; photos: string[] };

export type ShotFotoCatalog = {
  products: ShotFotoProduct[];
  locations: ShotFotoLocation[];
  talents: ShotFotoTalent[];
};

export type ShotFotoLookup = {
  product: (key: string) => Promise<ShotFotoProduct | null>;
  location: (key: string) => Promise<ShotFotoLocation | null>;
  talents: () => Promise<ShotFotoTalent[]>;
};

export type FotosFilled = { id: string; fotos: string[] };

function named(value: unknown): string[] {
  if (typeof value === "string" && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
}

function sameName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function findNamed<T extends { id: string; name: string; aliases?: string[] }>(rows: T[], key: string): T | undefined {
  return rows.find((row) => sameName(row.id, key) || sameName(row.name, key) || (row.aliases ?? []).some((alias) => sameName(alias, key)));
}

function uniqueFiles(files: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const file of files) {
    const trimmed = file.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/** Product photos, one location photo of the shot area, and named talent photos. Null when the catalog cannot fill the shot. */
function fotosFromCatalog(shot: Doc, doc: Doc, catalog: ShotFotoCatalog): string[] | null {
  const menus = named(shot.menu);
  const lokasi = named(shot.lokasi)[0] ?? named(doc.lokasi)[0] ?? "";
  const area = typeof shot.area === "string" ? shot.area.trim() : "";
  if (!menus.length || !lokasi || !area) return null;
  const products: ShotFotoProduct[] = [];
  for (const menu of menus) {
    const product = findNamed(catalog.products, menu);
    if (!product) return null;
    products.push(product);
  }
  const location = findNamed(catalog.locations, lokasi);
  if (!location) return null;
  const place = [...location.photos]
    .sort((a, b) => a.position - b.position)
    .find((photo) => photo.areas.some((name) => sameName(name, area)));
  if (!place?.file.trim()) return null;
  const talentFiles: string[] = [];
  for (const key of named(shot.talent)) {
    const person = findNamed(catalog.talents, key);
    if (!person) return null;
    talentFiles.push(...person.photos);
  }
  const fotos = uniqueFiles([...products.flatMap((product) => product.photos), place.file, ...talentFiles]);
  return fotos.length ? fotos : null;
}

/** Shots that omit fotos get catalog files. A sent fotos list, including [], stays as sent. */
export function fillMissingShotFotos<T extends Doc>(doc: T, catalog: ShotFotoCatalog): { document: T; filled: FotosFilled[] } {
  const filled: FotosFilled[] = [];
  const shots = shotsOf(doc).map((shot, i) => {
    if (Array.isArray(shot.fotos) || "fotos" in shot) return shot;
    const fotos = fotosFromCatalog(shot, doc, catalog);
    if (!fotos) return shot;
    filled.push({ id: idOf(shot, i), fotos });
    return { ...shot, fotos };
  });
  return { document: { ...doc, shots } as T, filled };
}

/** Reads each menu, location, and the talent list once, then fills omitted fotos. */
export async function loadAndFillShotFotos<T extends Doc>(
  doc: T,
  lookup: ShotFotoLookup,
): Promise<{ document: T; filled: FotosFilled[] }> {
  const products: ShotFotoProduct[] = [];
  const locations: ShotFotoLocation[] = [];
  const seenProducts = new Set<string>();
  const seenLocations = new Set<string>();
  let talents: ShotFotoTalent[] | null = null;
  const jobLokasi = named(doc.lokasi)[0] ?? "";
  for (const shot of shotsOf(doc)) {
    if (Array.isArray(shot.fotos) || "fotos" in shot) continue;
    for (const menu of named(shot.menu)) {
      const key = menu.toLowerCase();
      if (seenProducts.has(key)) continue;
      seenProducts.add(key);
      const product = await lookup.product(menu);
      if (product) products.push(product);
    }
    const lokasi = named(shot.lokasi)[0] ?? jobLokasi;
    if (lokasi) {
      const key = lokasi.toLowerCase();
      if (!seenLocations.has(key)) {
        seenLocations.add(key);
        const location = await lookup.location(lokasi);
        if (location) locations.push(location);
      }
    }
    if (named(shot.talent).length && !talents) talents = await lookup.talents();
  }
  return fillMissingShotFotos(doc, { products, locations, talents: talents ?? [] });
}

function missingCatalog(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message === "not_found" || message === "invalid_input";
}

/** Catalog reads for a shot-list preview. A missing menu, location, or person is null, not a thrown error. */
export function catalogShotFotoLookup(
  ctx: McpAuthContext,
  deps: {
    getCatalogProduct: (ctx: McpAuthContext, address: CatalogAddress) => Promise<CatalogProduct>;
    getCatalogLocation: (ctx: McpAuthContext, address: CatalogAddress) => Promise<CatalogLocation>;
    listCatalogTalents: (ctx: McpAuthContext) => Promise<CatalogTalentList>;
  },
): ShotFotoLookup {
  const read = async <T>(load: () => Promise<T>): Promise<T | null> => {
    try {
      return await load();
    } catch (error) {
      if (missingCatalog(error)) return null;
      throw error;
    }
  };
  const files = (photos: Array<{ file_path: string; position: number }>) =>
    [...photos].sort((a, b) => a.position - b.position).map((photo) => photo.file_path);
  return {
    async product(key) {
      const row = (await read(() => deps.getCatalogProduct(ctx, { id: key })))
        ?? (await read(() => deps.getCatalogProduct(ctx, { name: key })));
      if (!row) return null;
      return { id: row.id, name: row.name, aliases: row.aliases ?? [], photos: files(row.photos ?? []) };
    },
    async location(key) {
      const row = (await read(() => deps.getCatalogLocation(ctx, { id: key })))
        ?? (await read(() => deps.getCatalogLocation(ctx, { name: key })));
      if (!row) return null;
      return {
        id: row.id,
        name: row.name,
        photos: [...(row.photos ?? [])]
          .sort((a, b) => a.position - b.position)
          .map((photo) => ({ file: photo.file_path, areas: photo.areas ?? [], position: photo.position })),
      };
    },
    async talents() {
      const list = await deps.listCatalogTalents(ctx);
      return (list.talents ?? []).map((person) => ({ id: person.id, name: person.name, photos: files(person.photos ?? []) }));
    },
  };
}

export function checkShotlistShots(doc: Doc): ShotlistCheck {
  const noFotos: string[] = [];
  const noAction: string[] = [];
  const noTalent: string[] = [];
  shotsOf(doc).forEach((shot, i) => {
    const id = idOf(shot, i);
    const fotos = shot.fotos;
    if (!Array.isArray(fotos) || fotos.some((f) => typeof f !== "string" || !f.trim())) noFotos.push(id);
    const action = typeof shot.action === "string" ? shot.action.trim() : "";
    if (!action) noAction.push(id);
    else if (PERSON.test(action) && !HANDS_ONLY.test(action) && !/\bTALENT\b/.test(action)) noTalent.push(id);
  });
  const errors: ShotlistFinding[] = [];
  const warnings: ShotlistFinding[] = [];
  if (noFotos.length) {
    errors.push({
      code: "shot_fotos_missing",
      shots: noFotos,
      message:
        "These shots have no fotos, and menu, lokasi, or area does not match the catalog, so the photos could not be filled. "
        + "Use a menu, lokasi, and area that exist (the server then adds the product photos, one location photo of that area, and talent photos when talent is named), "
        + "or send fotos yourself. [] is only for a phone shot with no reference photo.",
    });
  }
  if (noAction.length) {
    errors.push({ code: "shot_action_missing", shots: noAction, message: "Every shot needs an action: the Flow prompt in English." });
  }
  if (noTalent.length) {
    warnings.push({
      code: "shot_talent_block_missing",
      shots: noTalent,
      message:
        "These actions mention a person but do not contain a TALENT block (one block per checked person, expression from "
        + "Gaya baku talent). A hands-only shot says only the hands are visible and does not need that block.",
    });
  }
  return { errors, warnings };
}

/** Fills angle, bicara, done and def the way Content Studio stores them; nothing else changes. */
export function normalizeShotlistDocument<T extends Doc>(doc: T): T {
  const shots = shotsOf(doc).map((shot) => {
    const angle = shot.angle === 2 || shot.angle === 3 ? shot.angle : 1;
    const next: Doc = { ...shot, angle, bicara: shot.bicara === true, done: shot.done === true };
    if (!next.def || typeof next.def !== "object") {
      const def: Doc = {
        action: typeof shot.action === "string" ? shot.action : "",
        menu: shot.menu ?? "",
        area: typeof shot.area === "string" ? shot.area : "",
        bicara: next.bicara,
        angle,
      };
      if (Array.isArray(shot.fotos)) def.fotos = [...(shot.fotos as unknown[])];
      if (typeof shot.lokasi === "string" && shot.lokasi) def.lokasi = shot.lokasi;
      next.def = def;
    }
    return next;
  });
  return { ...doc, shots };
}

export const SHOTLIST_CHECK_NEXT_STEP =
  "Nothing was previewed. Fix every item in errors. A shot without fotos needs a menu, lokasi, and area that exist in the catalog, "
  + "or an explicit fotos list. Every shot still needs an action. Then preview again.";
export const SHOT_PRESET_UNKNOWN_NEXT_STEP =
  "Nothing was previewed. preset is not a known shot preset. Use cta_pik1 or remove preset, then preview again.";

/** Looks up one catalog photo file for a preset. Null means that photo is not in this organization. */
export type ShotPresetPhotoLookup = (lokasi: string, namePart: string) => Promise<string | null>;

const CTA_PIK1_ACTION = "Close-up of the grill emblem, slight push in. No person is visible.";

const SHOT_PRESETS: Record<string, { judul: string; area: string; lokasi: string; action: string; photoName: string }> = {
  cta_pik1: {
    judul: "CTA PIK1",
    area: "Panggangan",
    lokasi: "pik1-foodcourt",
    action: CTA_PIK1_ACTION,
    photoName: "panggangan-emblem",
  },
};

export type ShotlistDefaultsApplied = { lokasi?: string; area?: string; rekam?: "ugc" };
export type ShotPresetFilled = { id: string; preset: string };

export type ShotlistDefaults = {
  document: Doc;
  defaultsApplied: ShotlistDefaultsApplied;
  presetsFilled: ShotPresetFilled[];
  unknownPresets: string[];
};

function blankText(value: unknown): boolean {
  return typeof value !== "string" || !value.trim();
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Document lokasi and area fill shots that omit them. rekam defaults to ugc.
 * preset cta_pik1 fills an empty closer. A value the shot already has wins. An unknown preset is refused.
 */
export async function applyShotlistDefaults(doc: Doc, lookup: ShotPresetPhotoLookup): Promise<ShotlistDefaults> {
  const shots = shotsOf(doc);
  const unknownPresets = shots.flatMap((shot, index) => {
    const name = textOf(shot.preset);
    return name && !SHOT_PRESETS[name] ? [idOf(shot, index)] : [];
  });
  if (unknownPresets.length) {
    return { document: doc, defaultsApplied: {}, presetsFilled: [], unknownPresets };
  }

  const presetsFilled: ShotPresetFilled[] = [];
  let withPreset = await Promise.all(shots.map(async (shot, index) => {
    const name = textOf(shot.preset);
    const preset = name ? SHOT_PRESETS[name] : undefined;
    if (!preset) return shot;
    const next: Doc = { ...shot };
    let wrote = false;
    if (blankText(shot.judul)) {
      next.judul = preset.judul;
      wrote = true;
    }
    if (blankText(shot.area)) {
      next.area = preset.area;
      wrote = true;
    }
    if (blankText(shot.lokasi)) {
      next.lokasi = preset.lokasi;
      wrote = true;
    }
    if (blankText(shot.action)) {
      next.action = preset.action;
      wrote = true;
    }
    if (!("fotos" in shot) && !Array.isArray(shot.fotos)) {
      const file = await lookup(preset.lokasi, preset.photoName);
      if (file) {
        next.fotos = [file];
        wrote = true;
      }
    }
    if (wrote) presetsFilled.push({ id: idOf(shot, index), preset: name });
    return next;
  }));

  const docLokasi = textOf(doc.lokasi);
  const docArea = textOf(doc.area);
  let lokasiApplied = false;
  let areaApplied = false;
  withPreset = withPreset.map((shot) => {
    const next: Doc = { ...shot };
    if (docLokasi && blankText(shot.lokasi)) {
      next.lokasi = docLokasi;
      lokasiApplied = true;
    }
    if (docArea && blankText(shot.area)) {
      next.area = docArea;
      areaApplied = true;
    }
    return next;
  });

  const defaultsApplied: ShotlistDefaultsApplied = {};
  if (lokasiApplied) defaultsApplied.lokasi = docLokasi;
  if (areaApplied) defaultsApplied.area = docArea;
  const nextDoc: Doc = { ...doc, shots: withPreset };
  if (blankText(doc.rekam)) {
    nextDoc.rekam = "ugc";
    defaultsApplied.rekam = "ugc";
  }
  return { document: nextDoc, defaultsApplied, presetsFilled, unknownPresets: [] };
}

/** First location photo whose file or label contains the preset name. A missing location is no photo, not an invented path. */
export function catalogPresetPhotoLookup(
  getLocation: (address: { id: string }) => Promise<{ photos: Array<{ file_path: string; label: string; position: number }> }>,
): ShotPresetPhotoLookup {
  return async (lokasi, namePart) => {
    try {
      const location = await getLocation({ id: lokasi });
      const needle = namePart.toLowerCase();
      const hit = [...location.photos]
        .sort((a, b) => a.position - b.position)
        .find((photo) => [photo.file_path, photo.label].some((value) => value.toLowerCase().includes(needle)));
      const file = hit?.file_path.trim() ?? "";
      return file || null;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "not_found" || message === "invalid_input" || message.startsWith("not_found") || message.startsWith("invalid_input")) {
        return null;
      }
      throw error;
    }
  };
}
