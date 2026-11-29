/** Visual tone of one reference, and the pinned copy stored in the Gaya baku `tone` box. */

export interface ToneSwatch {
  nama: string;
  hex: string;
}

export interface Tone {
  /** reference external id the pin was taken from */
  sumber: string;
  /** second of the frame that represents the grade */
  at: number;
  /** color sentence safe to put next to an iPhone UGC capture line */
  ugc: string;
  /** Stored movie-grade sentence. The Flow prompt keeps only gradeOnly of it. */
  cine: string;
  /** food color stays with the product photos */
  jaga: string;
  aksen: string;
  swatches: ToneSwatch[];
  /** hex came from a local video frame, not from the analysis guess */
  measured: boolean;
}

export const CINEMATIC_VISUAL =
  "Cinematic film: motivated lighting, shallow depth of field, camera on a tripod or dolly, filmic color.";

/** Words that would fight the UGC capture line. Stripped from the UGC color sentence only. */
const FILMIC = /\b(filmic|anamorphic|shallow depth of field|soft window light|movie grade|cinematic)\b/gi;

const HEX = /#(?:[0-9a-fA-F]{6})/;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function normHex(v: string): string {
  const m = HEX.exec(v.trim());
  return m ? m[0].toUpperCase() : "";
}

export function lookFileName(sumber: string): string {
  const id = sumber.trim().replace(/[^a-z0-9-]+/gi, "") || "ref";
  return `@look_${id}.jpg`;
}

export function ugcColorText(text: string): string {
  return text
    .replace(FILMIC, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/^[,\s.;:]+|[,\s.;:]+$/g, "")
    .trim();
}

/** A clause that would replace the location or the food. Dropped from the cinematic grade only. */
const ROOM_OR_FOOD =
  /\b(dark|low-key|low key|near-black|near black|background|kitchen|studio|practical lamps?|food)\b/i;

/** Grade words from a cinematic tone sentence. Room and food clauses stay out of the Flow prompt. */
export function gradeOnly(text: string): string {
  return text
    .split(/[,;.]/)
    .map((part) => part.trim())
    .filter((part) => part && !ROOM_OR_FOOD.test(part))
    .join(", ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/^[,\s.;:]+|[,\s.;:]+$/g, "")
    .trim();
}

function swatchList(raw: unknown): ToneSwatch[] {
  if (!Array.isArray(raw)) return [];
  const out: ToneSwatch[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const hex = normHex(str(row.hex) || str(row.warna));
    if (!hex) continue;
    out.push({ nama: str(row.nama) || str(row.name) || "Warna", hex });
    if (out.length === 6) break;
  }
  return out;
}

function swatchLine(line: string): ToneSwatch[] {
  const out: ToneSwatch[] = [];
  for (const part of line.split("|")) {
    const hex = normHex(part);
    if (!hex) continue;
    const nama = part.replace(HEX, "").trim() || "Warna";
    out.push({ nama, hex });
    if (out.length === 6) break;
  }
  return out;
}

/** `tone` object on catalog_references.document. Null when both sentences are missing. */
export function parseToneDocument(raw: unknown, sumberFallback = ""): Tone | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const ugc = str(t.ugc);
  const cine = str(t.cine);
  if (!ugc && !cine) return null;
  const swatches = swatchList(t.swatches);
  const at = Number(t.at);
  return {
    sumber: str(t.sumber) || sumberFallback,
    at: Number.isFinite(at) && at > 0 ? at : 0,
    ugc,
    cine,
    jaga: str(t.jaga),
    aksen: normHex(str(t.aksen)) || swatches[0]?.hex || "",
    swatches,
    measured: false,
  };
}

/** Body of the Gaya baku `tone` box. One `key: value` line each. */
export function parseToneBody(body: string): Tone | null {
  const map = new Map<string, string>();
  let measured = false;
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    const i = trimmed.indexOf(":");
    if (i < 1) continue;
    const key = trimmed.slice(0, i).trim().toLowerCase();
    const value = trimmed.slice(i + 1).trim();
    if (key === "ukur") measured = value === "frame";
    else map.set(key, value);
  }
  const ugc = map.get("ugc") ?? "";
  const cine = map.get("cine") ?? "";
  if (!ugc && !cine) return null;
  const swatches = swatchLine(map.get("swatch") ?? "");
  const at = Number(map.get("at") ?? 0);
  return {
    sumber: map.get("sumber") ?? "",
    at: Number.isFinite(at) && at > 0 ? at : 0,
    ugc,
    cine,
    jaga: map.get("jaga") ?? "",
    aksen: normHex(map.get("aksen") ?? "") || swatches[0]?.hex || "",
    swatches,
    measured,
  };
}

export function formatToneBody(tone: Tone): string {
  const swatch = tone.swatches.map((s) => `${s.nama} ${s.hex}`).join(" | ");
  return [
    `sumber: ${tone.sumber}`,
    `at: ${tone.at}`,
    `ugc: ${tone.ugc}`,
    `cine: ${tone.cine}`,
    `jaga: ${tone.jaga}`,
    `aksen: ${tone.aksen}`,
    `swatch: ${swatch}`,
    `ukur: ${tone.measured ? "frame" : "perkiraan"}`,
  ].join("\n");
}

/** Replace guessed hex with colors measured from a frame. Names stay with their index. */
export function withMeasuredSwatches(tone: Tone, hexes: string[]): Tone {
  const clean = hexes.map(normHex).filter(Boolean).slice(0, 6);
  if (!clean.length) return tone;
  const swatches = clean.map((hex, i) => ({ nama: tone.swatches[i]?.nama || `Warna ${i + 1}`, hex }));
  return { ...tone, swatches, aksen: swatches[0].hex, measured: true };
}
