import {
  allPhotos,
  defaultSelection,
  refsForPrompt,
  type RefPhoto,
} from "@/6-1-content-studio/shots/buildFlowPrompt";
import type { LocationItem, MenuItem } from "@/6-1-content-studio/library/libraryData";
import type { Shot, ShotJob } from "@/6-1-content-studio/shots/shotData";
import type { TalentItem } from "@/6-1-content-studio/talent/talentData";
import { gradeOnly, ugcColorText, type Tone } from "@/6-1-content-studio/referensi/tone";

const MOTION =
  /\b(dolly|dollying|pans|panning|pan(?:ned)?\s+(?:left|right|across|over|up|down)|slow pan|tilts|tilting|tilt|tracks|tracking|track|cranes|craning|crane|zooms|zooming|zoom|push(?:es|ing)?[\s-]?in|pull(?:s|ing)?[\s-]?back)\b/i;

const CAMERA_MOVES =
  /\bthe camera\b.{0,40}\b(moves|moving|glides|sweeps|travels|pushes|pulls|dollies|pans|tilts|tracks|zooms)\b|\b(moves|moving|glides|sweeps|travels)\b.{0,40}\bthe camera\b/i;

function isCameraMotion(sentence: string): boolean {
  return MOTION.test(sentence) || CAMERA_MOVES.test(sentence);
}

function actionSentences(action: string): string[] {
  const text = action.trim();
  if (!text) return [];
  return text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Subject and framing from a shot action. Camera moves stay out. The stored action is not changed. */
export function stillAction(action: string): string {
  const parts = actionSentences(action);
  if (!parts.length) return action.trim();
  const kept = parts.filter((part) => !isCameraMotion(part));
  return (kept.length ? kept : [parts[0]!]).join(" ");
}

/** Camera moves from a shot action. The stored action is not changed. */
export function motionAction(action: string): string {
  const moves = actionSentences(action).filter((part) => isCameraMotion(part));
  return moves.length ? moves.join(" ") : "The camera holds.";
}

/** Grade already visible in the approved photograph. */
export function shotGradeText(tone: Tone | null, capture: "ugc" | "cinematic"): string {
  if (!tone) return "";
  const grade = capture === "cinematic" ? gradeOnly(tone.cine) : ugcColorText(tone.ugc);
  return [grade, tone.jaga].filter(Boolean).join("\n");
}

/** Video prompt for one approved photograph. The grade in the photo stays. */
export function buildShotVideoPrompt(input: { motion: string; voice?: string; hasEndImage?: boolean }): string {
  const lines = [
    "The attached photograph is the frame. Do not change the food color, the place, the light, or the grade.",
    `CAMERA: ${input.motion.trim() || "The camera holds."}`,
    input.hasEndImage
      ? "End on the second photograph. The move between the two photographs is the camera line above."
      : "",
    input.voice?.trim() ? `Speak this line, and do not draw the words: ${input.voice.trim()}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

/** The shot on this storyboard row. An exact plan id wins over the first eight characters. */
export function shotForPlanRow(
  jobs: ShotJob[],
  planId: string,
  rowIndex: number,
): { job: ShotJob; shot: Shot } | null {
  const id = planId.trim();
  if (!id || rowIndex < 0) return null;
  const job = jobs.find((item) => item.id === id) ?? jobs.find((item) => item.id === id.slice(0, 8)) ?? null;
  const shot = job?.shots[rowIndex];
  return job && shot ? { job, shot } : null;
}

/** Checked photos for the still: stored fotos win, otherwise every product photo and the area's location photos. */
export function stillRefs(
  shot: Shot,
  job: ShotJob,
  menus: MenuItem[],
  locations: LocationItem[],
  talents: TalentItem[] = [],
): RefPhoto[] {
  const chosen = shot.menus
    .map((id) => menus.find((menu) => menu.externalId === id || menu.id === id))
    .filter((menu): menu is MenuItem => Boolean(menu));
  const locId = shot.lokasi || job.lokasi;
  const loc = locations.find((item) => item.externalId === locId || item.id === locId) ?? null;
  const all = allPhotos(chosen, loc, talents);
  const selected = shot.fotos ? new Set(shot.fotos) : defaultSelection(chosen, loc, shot.area);
  return refsForPrompt(
    all.filter((photo) => selected.has(photo.file)),
    shot.area,
    shot.pick ?? "",
  ).refs;
}

export function shotRefCaption(photo: RefPhoto): string {
  if (photo.tp === "Produk") return "Product photo. Food color follows this picture.";
  if (photo.tp === "Lokasi") return "Location photo. The place and the light follow this picture.";
  const who = photo.talentName || photo.label || "the person";
  return `Talent photo. The face and clothes of ${who}${photo.ref ? ` (${photo.ref})` : ""}.`;
}

export function buildShotStillPrompt(input: {
  still: string;
  voice?: string;
  capture: "ugc" | "cinematic";
  tone: Tone | null;
  refs: RefPhoto[];
}): string {
  const grade =
    input.tone == null
      ? ""
      : input.capture === "cinematic"
        ? gradeOnly(input.tone.cine)
        : ugcColorText(input.tone.ugc);
  const faces = input.refs.filter((photo) => photo.tp === "Talent");
  const lines = [
    "Create ONE photographic frame of this exact still. No split screen, no collage, no diptych.",
    "NO WRITING: do not add a headline, banner, subtitle, caption, or any letters.",
    "The camera is already in this frame. Do not show a camera move.",
    `STILL: ${input.still.trim() || "(not set)"}`,
    "Food color follows the attached product photos.",
    "The place and the light follow the attached location photo.",
    grade,
    input.tone?.jaga ?? "",
    "The grade does not replace the room or the food color.",
    ...faces.map((photo) => shotRefCaption(photo)),
    input.voice?.trim() ? `VOICE-OVER, mood only, never draw these words: ${input.voice.trim()}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}
