/**
 * Motion standar: the brand's chosen Agent component per role, picked in Office's Bank Motion Graphic and stored as
 * JSON in Gaya baku (catalog_style_fields key "motion"), e.g. {"hook":"behind_person","subtitle":"subtitle_highlight"}.
 * Keys match AGENT_COMPONENTS in src/6-1-content-studio/referensi/agentComponents.ts (MOTION_ROLES there).
 */
import type { CatalogTextBlocks } from "../../db/catalog";

export const MOTION_STYLE_KEY = "motion";

/** behind: the component's default for Atur → Di belakang orang (a saved setting wins). */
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

/** One style a person tuned in Bank Motion Graphic → Atur (only what AgentReel draws). */
export interface StyleOverride {
  color?: string;
  stroke?: string;
  stroke_width?: number;
  size?: number;
  font?: "poppins" | "instrument-serif" | "anton";
  hollow?: boolean;
  y?: number;
  highlight?: string;
  bg?: string;
  /** Not a style property: the texts that use this style sit behind the person (Atur → Di belakang orang). */
  behind?: boolean;
}

/**
 * Component style name (as in the Agent's src/components sample) → the draft's style name. Overrides saved under
 * settings.<component>.<style> land on that draft style.
 */
export const COMPONENT_STYLES: Record<string, Record<string, string>> = {
  hook_pop_plain: { hook: "hook" },
  hook_pop: { hook: "hook" },
  hook_condensed_blur: { hook: "hook", hook_top: "hook_top" },
  behind_person: { big: "hook" },
  subtitle: { sub: "sub" },
  subtitle_pop: { sub: "sub" },
  subtitle_highlight: { sub: "sub" },
  // Used automatically by their element (no pick): their Atur settings always apply.
  judul_ketik: { judul: "judul" },
  menu_label: { menu: "menu" },
  label_info: { info: "info" },
  wa_button: { cta_wa: "cta_wa" },
  lokasi_rise: { cta_lokasi: "cta_lokasi" },
};

/** Components a draft uses by element (label nama menu, info, judul, CTWA closer), not by a Motion standar pick. */
export const AUTO_COMPONENTS = ["judul_ketik", "menu_label", "label_info", "wa_button", "lokasi_rise"] as const;

const HEX = /^#[0-9a-fA-F]{6}$/;
const NUM: Record<string, [number, number]> = { stroke_width: [0, 1], size: [2, 60], y: [-1, 1] };

function cleanOverride(raw: unknown): StyleOverride | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: StyleOverride = {};
  for (const k of ["color", "stroke", "highlight", "bg"] as const) {
    const v = r[k];
    if (typeof v === "string" && HEX.test(v)) out[k] = v.toUpperCase();
  }
  for (const [k, [lo, hi]] of Object.entries(NUM)) {
    const v = r[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi) (out as Record<string, number>)[k] = v;
  }
  if (r.font === "poppins" || r.font === "instrument-serif" || r.font === "anton") out.font = r.font;
  if (typeof r.hollow === "boolean") out.hollow = r.hollow;
  if (typeof r.behind === "boolean") out.behind = r.behind;
  return Object.keys(out).length ? out : null;
}

/** The overrides saved for one component, keyed by the draft's style name; null when none. */
function componentOverrides(settings: unknown, key: string | null): Record<string, StyleOverride> | null {
  if (!key || !settings || typeof settings !== "object" || Array.isArray(settings)) return null;
  const forKey = Object.hasOwn(settings, key) ? (settings as Record<string, unknown>)[key] : undefined;
  if (!forKey || typeof forKey !== "object" || Array.isArray(forKey)) return null;
  const map = COMPONENT_STYLES[key] ?? {};
  const out: Record<string, StyleOverride> = {};
  for (const [style, target] of Object.entries(map)) {
    const o = Object.hasOwn(forKey, style) ? cleanOverride((forKey as Record<string, unknown>)[style]) : null;
    if (o) out[target] = o;
  }
  return Object.keys(out).length ? out : null;
}

function autoOverrides(settings: unknown): Record<string, StyleOverride> | null {
  const out: Record<string, StyleOverride> = {};
  for (const key of AUTO_COMPONENTS) Object.assign(out, componentOverrides(settings, key) ?? {});
  return Object.keys(out).length ? out : null;
}

export interface MotionStandard {
  hook: HookMotion | null;
  subtitle: SubtitleMotion | null;
  /** Bank Motion Graphic → Atur: style overrides of the picked hook, keyed by draft style (hook, hook_top). */
  hookStyles?: Record<string, StyleOverride> | null;
  /** Same for the picked subtitle (sub). */
  subStyles?: Record<string, StyleOverride> | null;
  /** Atur settings of the automatic components, keyed by draft style (judul, menu, info, cta_wa, cta_lokasi). */
  autoStyles?: Record<string, StyleOverride> | null;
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
  return {
    hook,
    subtitle,
    hookStyles: componentOverrides(d.settings, hook),
    subStyles: componentOverrides(d.settings, subtitle),
    autoStyles: autoOverrides(d.settings),
    invalid: bad.length ? `komponen tidak dikenal: ${bad.join(", ")}` : null,
  };
}

/** A style override without the behind flag (what may go into spec.styles). */
export function styleOnly(o: StyleOverride | undefined | null): Omit<StyleOverride, "behind"> | null {
  if (!o) return null;
  const { behind: _behind, ...rest } = o;
  return Object.keys(rest).length ? rest : null;
}
