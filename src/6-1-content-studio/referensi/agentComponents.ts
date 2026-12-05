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
  /** One line on what it does, shown in the Bank Motion Graphic library. */
  desc: string;
  /** Role it can be the brand's Motion standar for (one pick per role); null = used automatically by its element. */
  role?: MotionRole;
  /** For components without a role: when the draft uses it. */
  auto?: string;
  /** First Agent version that renders it. */
  since: string;
  /** Selfcheck tools (agent_devices.tools keys) the laptop needs for it. Defaults to RENDER_TOOLS. */
  needs?: string[];
  /** Bank Motion Graphic group (Peran filter); same as the Agent's src/components role. */
  group: ComponentGroup;
  /** Where the component comes from (Sumber filter). Defaults to bawaan. */
  source?: ComponentSource;
}

export type ComponentGroup =
  "hook" | "subtitle" | "label" | "teks" | "transisi" | "penutup";
export const COMPONENT_GROUPS: Array<{ group: ComponentGroup; label: string }> =
  [
    { group: "hook", label: "Hook" },
    { group: "subtitle", label: "Subtitle" },
    { group: "label", label: "Label" },
    { group: "teks", label: "Teks" },
    { group: "transisi", label: "Transisi" },
    { group: "penutup", label: "Penutup" },
  ];

/** bawaan = made for Synckerja; the others are libraries wrapped into the Agent, or a brand's own component. */
export type ComponentSource =
  "bawaan" | "rendercomp" | "remotion_bits" | "sendiri";
export const COMPONENT_SOURCES: Array<{
  source: ComponentSource;
  label: string;
}> = [
  { source: "bawaan", label: "Bawaan" },
  { source: "rendercomp", label: "RenderComp" },
  { source: "remotion_bits", label: "Remotion Bits" },
  { source: "sendiri", label: "Buatan sendiri" },
];

export function componentSource(c: AgentComponent): ComponentSource {
  return c.source ?? "bawaan";
}

/** Components shown for the Peran and Sumber filters (null = semua), in library order. */
export function filterComponents(
  list: AgentComponent[],
  group: ComponentGroup | null,
  source: ComponentSource | null,
): AgentComponent[] {
  return list.filter(
    (c) =>
      (!group || c.group === group) &&
      (!source || componentSource(c) === source),
  );
}

/**
 * Components kept for renders but no longer offered in the Bank: "Di belakang orang" is now a toggle in every
 * hook's Atur. Still shown to a brand whose standard it already is, so they can see it and move off it.
 */
export const RETIRED_COMPONENTS = new Set(["behind_person"]);

/** The Bank's components: everything except retired ones the brand does not use as its standard. */
export function bankComponents(
  list: AgentComponent[],
  picks: Partial<Record<string, string | undefined>>,
): AgentComponent[] {
  const used = new Set(Object.values(picks));
  return list.filter((c) => !RETIRED_COMPONENTS.has(c.key) || used.has(c.key));
}

/** Roles the brand picks one Motion standar for (Bank Motion Graphic → Jadiin standar). */
export type MotionRole = "hook" | "subtitle";
export const MOTION_ROLES: Array<{ role: MotionRole; label: string }> = [
  { role: "hook", label: "Hook" },
  { role: "subtitle", label: "Subtitle" },
];
/** Gaya baku key holding the picks as JSON, read by the MCP render draft (services/mcp/src/tools/render/motionStandard.ts). */
export const MOTION_STYLE_KEY = "motion";
export type MotionPicks = Partial<Record<MotionRole, string>>;

/** The picks stored in Gaya baku "motion"; unknown keys and components are dropped. */
export function parseMotionPicks(body: string | null | undefined): MotionPicks {
  if (!body?.trim()) return {};
  try {
    const doc = JSON.parse(body) as unknown;
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return {};
    const out: MotionPicks = {};
    for (const { role } of MOTION_ROLES) {
      const key = (doc as Record<string, unknown>)[role];
      if (typeof key === "string" && BY_KEY.get(key)?.role === role)
        out[role] = key;
    }
    return out;
  } catch {
    return {};
  }
}

/** Bank Motion Graphic → Atur: per component, per sample style, the values a brand tuned (MCP draft applies them). */
export type StyleTuning = Partial<
  Record<TunableProp, string | number | boolean>
>;
export type TunableProp =
  | "color"
  | "stroke"
  | "stroke_width"
  | "size"
  | "font"
  | "hollow"
  | "y"
  | "highlight"
  | "bg"
  | "behind";
export type MotionSettings = Record<string, Record<string, StyleTuning>>;

/** The tuned settings stored next to the picks in Gaya baku "motion" (settings.<component>.<style>). */
export function parseMotionSettings(
  body: string | null | undefined,
): MotionSettings {
  if (!body?.trim()) return {};
  try {
    const doc = JSON.parse(body) as { settings?: unknown };
    const s = doc && typeof doc === "object" ? doc.settings : null;
    return s && typeof s === "object" && !Array.isArray(s)
      ? (s as MotionSettings)
      : {};
  } catch {
    return {};
  }
}

/** Gaya baku "motion" body: the picks plus the tuned settings (omitted when empty). */
export function motionBody(
  picks: MotionPicks,
  settings: MotionSettings,
): string {
  const clean = Object.fromEntries(
    Object.entries(settings).filter(([, v]) => v && Object.keys(v).length > 0),
  );
  return JSON.stringify(
    Object.keys(clean).length ? { ...picks, settings: clean } : picks,
  );
}

/** Tools every render needs, as the Agent's selfcheck names them (FEATURES["render video"]). */
export const RENDER_TOOLS = [
  "ffmpeg",
  "ffprobe",
  "remotion",
  "chromium",
  "fonts",
];
/** Person matting for text behind a person (FEATURES["teks di belakang orang"]). */
export const MATTING_TOOLS = ["onnxruntime", "sam2", "rvm"];

/** What Office knows about one laptop: Agent version and its selfcheck report. */
export interface Laptop {
  version: string | null;
  tools: Record<string, unknown> | null;
}

export const AGENT_COMPONENTS: AgentComponent[] = [
  {
    key: "subtitle",
    group: "subtitle",
    label: "Subtitle per frasa",
    desc: "Teks VO berganti per frasa di bawah, tanpa animasi.",
    role: "subtitle",
    since: "0.1.10",
  },
  {
    key: "subtitle_pop",
    group: "subtitle",
    label: "Subtitle pop",
    desc: "Tiap frasa subtitle muncul dengan pop kecil.",
    role: "subtitle",
    since: "0.1.10",
  },
  {
    key: "subtitle_highlight",
    group: "subtitle",
    label: "Subtitle kata menyala",
    desc: "Kata yang lagi diucapkan berubah warna dan sedikit membesar.",
    role: "subtitle",
    since: "0.1.10",
  },
  {
    key: "hook_pop_plain",
    group: "hook",
    label: "Hook pop",
    desc: "Teks hook besar muncul dengan pop.",
    role: "hook",
    since: "0.1.10",
  },
  {
    key: "hook_pop",
    group: "hook",
    label: "Hook pop + getar",
    desc: "Teks hook besar muncul pop lalu bergetar kecil.",
    role: "hook",
    since: "0.1.10",
  },
  {
    key: "hook_condensed_blur",
    group: "hook",
    label: "Hook condensed + blur",
    desc: "Dua baris Anton: baris atas putih huruf outline, baris utama besar; muncul pop lalu keluar dengan blur.",
    role: "hook",
    since: "0.1.48",
  },
  {
    key: "judul_ketik",
    group: "label",
    label: "Judul diketik",
    desc: "Judul muncul huruf per huruf seperti diketik.",
    auto: "teks judul (langkah, poin)",
    since: "0.1.10",
  },
  {
    key: "menu_label",
    group: "label",
    label: "Label nama menu",
    desc: "Nama menu diketik di kotak warna, kotak memanjang dari kiri.",
    auto: "label nama menu",
    since: "0.1.10",
  },
  {
    key: "label_info",
    group: "label",
    label: "Label info slide",
    desc: "Label info berlatar warna masuk geser dari kiri.",
    auto: "label info (porsi, lama masak, best seller)",
    since: "0.1.10",
  },
  {
    key: "teks_fade",
    group: "teks",
    label: "Teks fade / pop",
    desc: "Teks biasa yang muncul memudar atau pop.",
    auto: "teks lain yang diminta muncul memudar atau pop",
    since: "0.1.10",
  },
  {
    key: "halftone",
    group: "transisi",
    label: "Transisi halftone",
    desc: "Penutup: gambar jadi titik-titik cetak lalu putih (bisa dengan logo).",
    auto: "video yang diminta pakai penutup halftone",
    since: "0.1.10",
  },
  {
    key: "wa_button",
    group: "penutup",
    label: "Tombol WhatsApp",
    desc: "Tombol chat hijau pop lalu berdenyut pelan.",
    auto: "iklan klik-ke-WhatsApp (penutup CTA)",
    since: "0.1.23",
  },
  {
    key: "lokasi_rise",
    group: "penutup",
    label: "Label lokasi naik",
    desc: "Label lokasi naik dari bawah sambil muncul.",
    auto: "label lokasi di penutup CTA WhatsApp",
    since: "0.1.23",
  },
  {
    key: "behind_person",
    group: "hook",
    label: "Hook di belakang orang",
    desc: "Hook pop dengan opsi Di belakang orang menyala: kepala/badan menutupi sebagian huruf. Shot tanpa orang: teksnya di depan.",
    role: "hook",
    since: "0.1.47",
    needs: [...RENDER_TOOLS, ...MATTING_TOOLS],
  },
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
export function componentFor(
  m: Pick<RefMotion, "jenis" | "nama" | "animasi" | "deskripsi" | "cara"> & {
    komponen?: string;
    font?: RefMotion["font"];
  },
): string | null {
  if (m.komponen) return BY_KEY.has(m.komponen) ? m.komponen : null;
  const t = `${m.nama} ${m.animasi} ${m.deskripsi} ${m.cara}`;
  const fontName = m.font ? `${m.font.asli} ${m.font.mirip.join(" ")}` : "";
  switch (m.jenis) {
    case "Subtitle":
      if (
        has(t, /highlight|menyala|kata yang (lagi |sedang )?diucapkan|karaoke/)
      )
        return "subtitle_highlight";
      return has(t, /\bpop\b|membesar|scale/) ? "subtitle_pop" : "subtitle";
    case "Hook":
      if (
        has(
          t,
          /di belakang (orang|kepala|badan)|tertutup kepala|ketutup kepala/,
        )
      )
        return "behind_person";
      if (
        has(
          t,
          /blur|condensed|tinggi sempit|anton|bebas neue|outline tanpa isi/,
        ) ||
        /anton|bebas/i.test(fontName)
      )
        return "hook_condensed_blur";
      return has(t, /getar|shake|goyang/) ? "hook_pop" : "hook_pop_plain";
    case "Label / judul":
      if (has(t, /nama menu|label menu/) && !has(t, /ketik|typewriter/))
        return "menu_label";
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
export function missingTools(
  tools: Record<string, unknown> | null | undefined,
  needs: readonly string[],
): string[] {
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
export function motionStatus(
  m: Parameters<typeof componentFor>[0],
  laptops: Laptop[] | string | null,
): MotionStatus {
  const key = componentFor(m);
  const component = key ? (BY_KEY.get(key) ?? null) : null;
  if (!component) return { state: "belum", component: null };
  return componentStatus(component, laptops);
}

/** Status of one Agent component on this org's laptops (see motionStatus). */
export function componentStatus(
  component: AgentComponent,
  laptops: Laptop[] | string | null,
): Exclude<MotionStatus, { state: "belum" }> {
  const list: Laptop[] =
    typeof laptops === "string"
      ? [{ version: laptops, tools: null }]
      : (laptops ?? []);
  const known = list.filter((l) => l.version);
  if (known.length === 0) return { state: "bisa", component };
  const newEnough = known.filter(
    (l) => compareVersion(l.version!, component.since) >= 0,
  );
  if (newEnough.length === 0)
    return {
      state: "update",
      component,
      agentVersion: newestAgentVersion(known.map((l) => l.version))!,
    };
  const needs = component.needs ?? RENDER_TOOLS;
  const gaps = newEnough.map((l) => missingTools(l.tools, needs));
  if (gaps.some((g) => g.length === 0)) return { state: "bisa", component };
  return {
    state: "setup",
    component,
    missing: gaps.sort((x, y) => x.length - y.length)[0]!,
  };
}

/** The component an Agent key names, or null. */
export function agentComponent(
  key: string | null | undefined,
): AgentComponent | null {
  return key ? (BY_KEY.get(key) ?? null) : null;
}

/** Preview the Agent rendered for a component (synckerja-agent `npm run previews` → public/agent-previews). */
export function componentPreview(key: string): {
  video: string;
  poster: string;
} {
  const base = `${import.meta.env.BASE_URL ?? "/"}agent-previews/${key}`;
  return { video: `${base}.mp4`, poster: `${base}.jpg` };
}

/** Fonts the Agent ships (synckerja-agent assets/fonts). */
export const AGENT_FONTS = ["Poppins", "Instrument Serif", "Anton"];

/** Words in a motion's animation that no Agent component does yet. */
const UNSUPPORTED_MOTION: Array<[RegExp, string]> = [
  [/blur/, "efek blur"],
  [/zoom/, "zoom"],
  [/glitch/, "glitch"],
  [/glow|bercahaya|berpendar/, "glow"],
  [/partikel|particle|confetti/, "partikel"],
  [/\b3d\b/, "efek 3D"],
  [/rotasi|berputar|\bspin\b|memutar/, "rotasi"],
  [/gradasi|gradient/, "teks gradasi"],
  [/outline tanpa isi|tanpa isi|hollow/, "teks outline tanpa isi"],
  [/bayangan|shadow/, "bayangan teks (Agent pakai stroke)"],
];

/**
 * How a reference motion differs from the nearest Agent component: a font the Agent does not ship, and animation
 * effects no component has. A rough read of Claude's description, so it can miss things; empty = nothing spotted.
 */
/** Effects from UNSUPPORTED_MOTION that a component does have. */
const COMPONENT_EFFECTS: Record<string, string[]> = {
  hook_condensed_blur: ["efek blur", "teks outline tanpa isi"],
};

export function componentGaps(
  m: Pick<RefMotion, "animasi" | "deskripsi" | "cara"> & {
    font?: RefMotion["font"];
  },
  componentKey?: string | null,
): string[] {
  const has = new Set(
    componentKey ? (COMPONENT_EFFECTS[componentKey] ?? []) : [],
  );
  const gaps: string[] = [];
  const f = m.font;
  if (f) {
    const ours = f.mirip.some((name) =>
      AGENT_FONTS.some((a) => name.toLowerCase().includes(a.toLowerCase())),
    );
    if (!ours)
      gaps.push(
        `font ${f.mirip[0] ?? f.asli} belum ada (Agent pakai ${AGENT_FONTS.join(" / ")})`,
      );
  }
  const t = `${m.animasi} ${m.deskripsi} ${m.cara}`.toLowerCase();
  for (const [re, label] of UNSUPPORTED_MOTION)
    if (re.test(t) && !has.has(label)) gaps.push(`${label} belum ada`);
  return gaps;
}

/** Newest agent_version among the org's laptops. */
export function newestAgentVersion(
  versions: Array<string | null | undefined>,
): string | null {
  return (
    versions
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => compareVersion(b, a))[0] ?? null
  );
}

/** Title of the task "Jadiin standar" opens for an item the Agent cannot render yet. */
export function componentTaskTitle(m: Pick<RefMotion, "nama">): string {
  return `Bikin komponen motion: ${m.nama}`.slice(0, 200);
}

export function componentTaskDescription(
  refTitle: string,
  m: Pick<
    RefMotion,
    "jenis" | "nama" | "deskripsi" | "animasi" | "cara" | "sate" | "a" | "b"
  >,
): string {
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
