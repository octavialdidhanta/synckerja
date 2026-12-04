/**
 * Which motion graphics the Synckerja Agent can render, and whether a Bank Motion Graphic item maps to one.
 *
 * Keep AGENT_COMPONENTS in step with the Agent: a component listed here must exist in the Agent's
 * render spec (synckerja-agent src/render/spec.ts anim enum, outro kinds, behind_person) at `since` or newer.
 * When the Agent ships a new component, add it here with the Agent version that first had it.
 */
import type { RefMotion } from "./referenceData";

export interface AgentComponent {
  key: string;
  label: string;
  /** First Agent version that renders it. */
  since: string;
  /** Selfcheck tools (agent_devices.tools keys) the laptop needs for it. Defaults to RENDER_TOOLS. */
  needs?: string[];
}

/** Tools every render needs, as the Agent's selfcheck names them (FEATURES["render video"]). */
export const RENDER_TOOLS = ["ffmpeg", "ffprobe", "remotion", "chromium", "fonts"];
/** Person matting for text behind a person (FEATURES["teks di belakang orang"]). */
export const MATTING_TOOLS = ["onnxruntime", "sam2", "rvm"];

/** What Office knows about one laptop: Agent version and its selfcheck report. */
export interface Laptop {
  version: string | null;
  tools: Record<string, unknown> | null;
}

export const AGENT_COMPONENTS: AgentComponent[] = [
  { key: "subtitle", label: "Subtitle per frasa", since: "0.1.10" },
  { key: "subtitle_highlight", label: "Subtitle kata menyala", since: "0.1.10" },
  { key: "hook_pop", label: "Hook pop / getar", since: "0.1.10" },
  { key: "judul_ketik", label: "Judul diketik", since: "0.1.10" },
  { key: "menu_label", label: "Label nama menu", since: "0.1.10" },
  { key: "label_info", label: "Label info slide", since: "0.1.10" },
  { key: "teks_fade", label: "Teks fade / pop", since: "0.1.10" },
  { key: "halftone", label: "Transisi halftone", since: "0.1.10" },
  { key: "wa_button", label: "Tombol WhatsApp", since: "0.1.23" },
  { key: "lokasi_rise", label: "Label lokasi naik", since: "0.1.23" },
  { key: "behind_person", label: "Teks di belakang orang", since: "0.1.10", needs: [...RENDER_TOOLS, ...MATTING_TOOLS] },
];

const BY_KEY = new Map(AGENT_COMPONENTS.map((c) => [c.key, c]));

export type MotionStatus =
  | { state: "bisa"; component: AgentComponent }
  | { state: "update"; component: AgentComponent; agentVersion: string }
  | { state: "setup"; component: AgentComponent; missing: string[] }
  | { state: "belum"; component: null };

/** "0.1.38" vs "0.1.23" → positive when a is newer. Missing parts count as 0. */
export function compareVersion(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const has = (text: string, words: RegExp) => words.test(text.toLowerCase());

/**
 * The Agent component a bank item needs. An explicit `komponen` on the reference document wins
 * (Claude writes it when analysing); otherwise the kind and wording decide. Null = no Agent component yet.
 */
export function componentFor(m: Pick<RefMotion, "jenis" | "nama" | "animasi" | "deskripsi" | "cara"> & { komponen?: string }): string | null {
  if (m.komponen) return BY_KEY.has(m.komponen) ? m.komponen : null;
  const t = `${m.nama} ${m.animasi} ${m.deskripsi} ${m.cara}`;
  switch (m.jenis) {
    case "Subtitle":
      return has(t, /highlight|menyala|kata yang (lagi |sedang )?diucapkan|karaoke/) ? "subtitle_highlight" : "subtitle";
    case "Hook":
      return "hook_pop";
    case "Label / judul":
      if (has(t, /nama menu|label menu/) && !has(t, /ketik|typewriter/)) return "menu_label";
      if (has(t, /ketik|typewriter/)) return "judul_ketik";
      if (has(t, /slide|geser/)) return "label_info";
      if (has(t, /lokasi|alamat/)) return "lokasi_rise";
      return has(t, /fade|pop/) ? "teks_fade" : null;
    case "Transisi":
      return has(t, /halftone|titik-titik/) ? "halftone" : null;
    case "Teks di belakang orang":
      return "behind_person";
    default:
      // Chat, Stiker / panah, Green screen, Lainnya: not in the Agent yet.
      if (has(t, /tombol (chat )?whatsapp|tombol wa/)) return "wa_button";
      return null;
  }
}

/** Selfcheck tools from `needs` that this report does not mark ok. An empty or missing report counts as unknown: nothing missing. */
export function missingTools(tools: Record<string, unknown> | null | undefined, needs: readonly string[]): string[] {
  if (!tools || Object.keys(tools).length === 0) return [];
  return needs.filter((k) => {
    const t = tools[k];
    return !(t && typeof t === "object" && (t as { ok?: unknown }).ok === true);
  });
}

/**
 * Status shown on a bank item, judged per laptop: bisa when at least one laptop has a new enough Agent and every tool
 * the component needs; setup when the Agent is new enough but tools are missing (e.g. SAM2/RVM for text behind a person);
 * update when every laptop's Agent is older. A plain version string (or null = no laptop known) only checks the version.
 */
export function motionStatus(m: Parameters<typeof componentFor>[0], laptops: Laptop[] | string | null): MotionStatus {
  const key = componentFor(m);
  const component = key ? BY_KEY.get(key) ?? null : null;
  if (!component) return { state: "belum", component: null };
  const list: Laptop[] = typeof laptops === "string" ? [{ version: laptops, tools: null }] : laptops ?? [];
  const known = list.filter((l) => l.version);
  if (known.length === 0) return { state: "bisa", component };
  const newEnough = known.filter((l) => compareVersion(l.version!, component.since) >= 0);
  if (newEnough.length === 0) return { state: "update", component, agentVersion: newestAgentVersion(known.map((l) => l.version))! };
  const needs = component.needs ?? RENDER_TOOLS;
  const gaps = newEnough.map((l) => missingTools(l.tools, needs));
  if (gaps.some((g) => g.length === 0)) return { state: "bisa", component };
  return { state: "setup", component, missing: gaps.sort((a, b) => a.length - b.length)[0]! };
}

/** Newest agent_version among the org's laptops. */
export function newestAgentVersion(versions: Array<string | null | undefined>): string | null {
  return versions.filter((v): v is string => Boolean(v)).sort((a, b) => compareVersion(b, a))[0] ?? null;
}

/** Title of the task "Jadiin standar" opens for an item the Agent cannot render yet. */
export function componentTaskTitle(m: Pick<RefMotion, "nama">): string {
  return `Bikin komponen motion: ${m.nama}`.slice(0, 200);
}

export function componentTaskDescription(refTitle: string, m: Pick<RefMotion, "jenis" | "nama" | "deskripsi" | "animasi" | "cara" | "sate" | "a" | "b">): string {
  return [
    `Komponen ini sudah dijadiin standar di Gaya baku, tapi Synckerja Agent belum bisa merendernya.`,
    `Referensi: ${refTitle} (${m.a.toFixed(1)}–${m.b.toFixed(1)} s)`,
    `Jenis: ${m.jenis}`,
    `Apa: ${m.deskripsi}`,
    `Animasi: ${m.animasi}`,
    m.cara ? `Cara bikin: ${m.cara}` : "",
    m.sate ? `Buat brand ini: ${m.sate}` : "",
    `Selesai = komponen ada di Agent (render spec + AgentReel), versinya dicatat di AGENT_COMPONENTS, lalu status di Bank Motion Graphic jadi "Bisa dirender".`,
  ]
    .filter(Boolean)
    .join("\n");
}
