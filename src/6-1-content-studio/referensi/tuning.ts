/** Bank Motion Graphic → Atur: the sample of a component (public/agent-previews/manifest.json) and the tuning maths. */
import type { TextItem, TextStyle } from "./agentReel/AgentReel";
import type { StyleTuning, TunableProp } from "./agentComponents";

export interface ManifestSetting {
  style: string;
  prop: TunableProp;
  label: string;
  type: "color" | "number" | "font" | "toggle";
  min?: number;
  max?: number;
  step?: number;
}

export interface ManifestComponent {
  key: string;
  seconds: number;
  styles: Record<string, TextStyle>;
  texts: TextItem[];
  settings: ManifestSetting[];
}

/**
 * Hook condensed + blur keeps its main line right under the top line, the same rule the MCP draft uses
 * (condensedHook.ts: 0.22 of y per 68 size units, from the 22/46 sample at y 0.58/0.36).
 */
export function stackCondensed(
  styles: Record<string, TextStyle>,
): Record<string, TextStyle> {
  const top = styles.hook_top;
  const main = styles.hook;
  if (!top || !main) return styles;
  const y = +((top.y ?? 0.58) - ((top.size + main.size) * 0.22) / 68).toFixed(
    3,
  );
  return { ...styles, hook: { ...main, y } };
}

/** The sample styles with the brand's saved tuning on top. */
/** A sample style plus "behind" (Di belakang orang): true when the sample's texts of that style sit behind the person. */
export type TunedStyle = TextStyle & { behind?: boolean };

/** The sample styles with their behind flag read from the sample texts (what an untouched component looks like). */
export function baseStyles(
  entry: ManifestComponent,
  brand?: Record<string, TextStyle> | null,
): Record<string, TunedStyle> {
  const out: Record<string, TunedStyle> = {};
  for (const [name, st] of Object.entries(entry.styles)) {
    // The brand's own style (what the draft gives this element from Gaya baku) replaces the Agent sample's.
    const look = brand?.[name] ?? st;
    const behind = entry.texts.some((t) => t.style === name && t.behind_person);
    out[name] = behind ? { ...look, behind: true } : { ...look };
  }
  return out;
}

export function tunedStyles(
  entry: ManifestComponent,
  tuning: Record<string, StyleTuning> | undefined,
  brand?: Record<string, TextStyle> | null,
): Record<string, TunedStyle> {
  const out: Record<string, TunedStyle> = {};
  for (const [name, st] of Object.entries(baseStyles(entry, brand)))
    out[name] = { ...st, ...(tuning?.[name] as Partial<TunedStyle>) };
  return entry.key === "hook_condensed_blur" ? stackCondensed(out) : out;
}

/** The sample texts with behind_person following each style's behind flag (what the Player draws). */
export function tunedTexts(
  entry: ManifestComponent,
  styles: Record<string, TunedStyle>,
): TextItem[] {
  return entry.texts.map((t) => {
    const { behind_person: _b, ...own } = t;
    // Like render.jobs.draft: judul and menu labels always grow from the left (menu_label), never a centred
    // typewriter, so a left-placed label is not cut off at the frame edge.
    const rest =
      t.style === "judul" || t.style === "menu"
        ? { ...own, anim: "menu_label" as const }
        : own;
    return styles[t.style]?.behind ? { ...rest, behind_person: true } : rest;
  });
}

/** Only the tuned properties that differ from the sample, per style (what gets saved). */
export function tuningDiff(
  entry: ManifestComponent,
  styles: Record<string, TextStyle>,
  brand?: Record<string, TextStyle> | null,
): Record<string, StyleTuning> {
  const out: Record<string, StyleTuning> = {};
  const base = baseStyles(entry, brand);
  for (const s of entry.settings) {
    const now = (styles as Record<string, TunedStyle>)[s.style]?.[
      s.prop as keyof TunedStyle
    ];
    const was = base[s.style]?.[s.prop as keyof TunedStyle];
    if (now !== undefined && now !== was)
      (out[s.style] ??= {})[s.prop] = now as string | number | boolean;
  }
  return out;
}

/** Anton advance widths in em, ASCII 32..126 (same table as services/mcp condensedHook.ts). */
const ANTON_ASCII_EM = [
  0.234, 0.229, 0.429, 0.546, 0.462, 1.057, 0.52, 0.214, 0.291, 0.291, 0.452,
  0.355, 0.236, 0.311, 0.229, 0.405, 0.494, 0.331, 0.494, 0.494, 0.494, 0.494,
  0.494, 0.494, 0.494, 0.494, 0.242, 0.245, 0.321, 0.311, 0.321, 0.492, 0.864,
  0.485, 0.479, 0.474, 0.493, 0.412, 0.399, 0.485, 0.499, 0.227, 0.466, 0.472,
  0.397, 0.746, 0.498, 0.486, 0.472, 0.494, 0.477, 0.461, 0.396, 0.474, 0.469,
  0.712, 0.484, 0.446, 0.41, 0.318, 0.405, 0.318, 0.474, 0.365, 0.317, 0.483,
  0.501, 0.491, 0.498, 0.488, 0.28, 0.504, 0.505, 0.243, 0.263, 0.491, 0.248,
  0.758, 0.499, 0.497, 0.501, 0.498, 0.347, 0.475, 0.305, 0.499, 0.461, 0.696,
  0.459, 0.461, 0.386, 0.34, 0.216, 0.34, 0.493,
];

function antonWidthEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    em += c >= 32 && c <= 126 ? ANTON_ASCII_EM[c - 32]! : 0.75;
  }
  return em;
}

/** Biggest size up to cap that keeps one line inside 0.88 of the frame (MCP fitAntonSize). */
export function fitAntonSize(line: string, cap: number): number {
  const em = antonWidthEm(line);
  if (em <= 0) return cap;
  return Math.max(
    6,
    Math.min(cap, Math.floor((0.88 * 1080 * 0.94) / (em * 6.5))),
  );
}

/**
 * What the render draws for Hook condensed + blur with these words: the sliders are maximum sizes, long lines shrink
 * to one line, the top line stays at most 60% of the main one unless its size was set, the main line stacks under it.
 * Same rules as services/mcp applyCondensedHook; tuning.test.ts compares the two.
 */
export function layoutCondensed<S extends TextStyle>(
  styles: Record<string, S>,
  topText: string,
  mainText: string,
  topSizeSet: boolean,
): Record<string, S> {
  const top = styles.hook_top;
  const main = styles.hook;
  if (!top || !main) return styles;
  const mainSize = fitAntonSize(mainText, main.size);
  const topCap = topSizeSet
    ? top.size
    : Math.min(top.size, Math.max(6, Math.round(mainSize * 0.6)));
  const topSize = fitAntonSize(topText, topCap);
  const y = +((top.y ?? 0.58) - ((topSize + mainSize) * 0.22) / 68).toFixed(3);
  return {
    ...styles,
    hook_top: { ...top, size: topSize },
    hook: { ...main, size: mainSize, y },
  };
}

/**
 * What a render draws for this component with the brand's styles and saved Atur tuning, on the sample words:
 * the styles and texts for the Bank card and for Atur's starting point.
 */
export function savedPreview(
  entry: ManifestComponent,
  tuning: Record<string, StyleTuning> | undefined,
  brand?: Record<string, TextStyle> | null,
): { styles: Record<string, TunedStyle>; texts: TextItem[] } {
  const styles = tunedStyles(entry, tuning, brand);
  const texts = tunedTexts(entry, styles);
  if (entry.key === "hook_condensed_blur" && texts.length === 2) {
    const base = tunedStyles(entry, undefined, brand);
    return {
      styles: layoutCondensed(
        styles,
        texts[0]!.text,
        texts[1]!.text,
        styles.hook_top?.size !== base.hook_top?.size,
      ),
      texts,
    };
  }
  return { styles, texts };
}
