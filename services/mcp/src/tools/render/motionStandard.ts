/**
 * Motion standar: the brand's chosen Agent component per role, picked in Office's Bank Motion Graphic and stored as
 * JSON in Gaya baku (catalog_style_fields key "motion"), e.g. {"hook":"behind_person","subtitle":"subtitle_highlight"}.
 * Keys match AGENT_COMPONENTS in src/6-1-content-studio/referensi/agentComponents.ts (MOTION_ROLES there).
 */
import type { CatalogTextBlocks } from "../../db/catalog";

export const MOTION_STYLE_KEY = "motion";

export const HOOK_MOTIONS: Record<string, { anim: "pop" | "pop_shake" | "pop_blur"; behind: boolean; font?: "anton"; look?: "condensed" }> = {
  hook_pop_plain: { anim: "pop", behind: false },
  hook_pop: { anim: "pop_shake", behind: false },
  behind_person: { anim: "pop", behind: true },
  hook_condensed_blur: { anim: "pop_blur", behind: false, font: "anton", look: "condensed" },
};

export const SUBTITLE_MOTIONS = {
  subtitle: "none",
  subtitle_pop: "pop",
  subtitle_highlight: "highlight",
} as const;

export type HookMotion = "hook_pop_plain" | "hook_pop" | "behind_person" | "hook_condensed_blur";
export type SubtitleMotion = keyof typeof SUBTITLE_MOTIONS;

export interface MotionStandard {
  hook: HookMotion | null;
  subtitle: SubtitleMotion | null;
  /** Something was stored but could not be read (bad JSON or an unknown component). */
  invalid: string | null;
}

/** Reads the "motion" block of Gaya baku. Missing block = nothing chosen (the Gaya teks wording still decides). */
export function motionStandard(gaya: CatalogTextBlocks): MotionStandard {
  const raw = (gaya[MOTION_STYLE_KEY] ?? "").trim();
  const none: MotionStandard = { hook: null, subtitle: null, invalid: null };
  if (!raw) return none;
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    return { ...none, invalid: "Gaya baku 'motion' bukan JSON" };
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ...none, invalid: "Gaya baku 'motion' bukan objek" };
  const d = doc as Record<string, unknown>;
  const bad: string[] = [];
  const hook = typeof d.hook === "string" && Object.hasOwn(HOOK_MOTIONS, d.hook) ? (d.hook as HookMotion) : null;
  if (d.hook !== undefined && !hook) bad.push(`hook "${String(d.hook)}"`);
  const subtitle = typeof d.subtitle === "string" && Object.hasOwn(SUBTITLE_MOTIONS, d.subtitle) ? (d.subtitle as SubtitleMotion) : null;
  if (d.subtitle !== undefined && !subtitle) bad.push(`subtitle "${String(d.subtitle)}"`);
  return { hook, subtitle, invalid: bad.length ? `komponen tidak dikenal: ${bad.join(", ")}` : null };
}
