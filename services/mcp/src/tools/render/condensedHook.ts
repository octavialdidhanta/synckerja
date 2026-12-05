/**
 * Motion standar "Hook condensed + blur" (Bank Motion Graphic): the look the Agent preview shows, not only its
 * animation. The hook becomes two lines in Anton: a small white hollow top line and a big main line in the brand's
 * hook colour, no black outline, the main line popping in 0.1 s after the top one, both leaving with a blur.
 *
 * CONDENSED_LOOK must stay equal to the hook_condensed_blur preview in synckerja-agent src/previews/components.ts
 * (public/agent-previews/manifest.json carries its styles; condensedHook.test.ts compares them).
 */
import type { RenderSpecV1 } from "./renderSpec";

type Style = RenderSpecV1["styles"][string];
type Text = RenderSpecV1["texts"][number];

export const CONDENSED_LOOK = {
  /** stroke_width: hollow letters show the whole outline (AgentReel draws 2× it); 0.01 ≈ 2.5 px at size 22. */
  top: { size: 22, font: "anton", color: "#FFFFFF", hollow: true, stroke_width: 0.01, y: 0.58 },
  main: { size: 46, font: "anton", y: 0.36 },
  /** seconds the main line starts after the top line */
  stagger: 0.1,
} as const;

/** Anton advance widths in em for ASCII 32..126 (assets/fonts/Anton-Regular.ttf, hmtx / unitsPerEm). */
const ANTON_ASCII_EM = [
  0.234, 0.229, 0.429, 0.546, 0.462, 1.057, 0.52, 0.214, 0.291, 0.291, 0.452, 0.355, 0.236, 0.311, 0.229, 0.405, 0.494,
  0.331, 0.494, 0.494, 0.494, 0.494, 0.494, 0.494, 0.494, 0.494, 0.242, 0.245, 0.321, 0.311, 0.321, 0.492, 0.864,
  0.485, 0.479, 0.474, 0.493, 0.412, 0.399, 0.485, 0.499, 0.227, 0.466, 0.472, 0.397, 0.746, 0.498, 0.486, 0.472,
  0.494, 0.477, 0.461, 0.396, 0.474, 0.469, 0.712, 0.484, 0.446, 0.41, 0.318, 0.405, 0.318, 0.474, 0.365, 0.317,
  0.483, 0.501, 0.491, 0.498, 0.488, 0.28, 0.504, 0.505, 0.243, 0.263, 0.491, 0.248, 0.758, 0.499, 0.497, 0.501,
  0.498, 0.347, 0.475, 0.305, 0.499, 0.461, 0.696, 0.459, 0.461, 0.386, 0.34, 0.216, 0.34, 0.493,
];

export function antonWidthEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    // Outside ASCII (accents, emoji): count a wide letter so the estimate never runs short.
    em += c >= 32 && c <= 126 ? ANTON_ASCII_EM[c - 32] : 0.75;
  }
  return em;
}

const MAX_WIDTH = 0.88;
/** Room for one line: max_width of the frame minus a little for the hollow outline and the pop overshoot. */
const LINE_PX = MAX_WIDTH * 1080 * 0.94;
/** Gap between the line centres per px of (top + main) font size, measured from the preview (22/46 → y 0.58/0.36). */
const CENTRE_GAP_PER_PX = ((CONDENSED_LOOK.top.y - CONDENSED_LOOK.main.y) * 960) / ((CONDENSED_LOOK.top.size + CONDENSED_LOOK.main.size) * 6.5);

/** Biggest size up to cap that keeps the line on one line. */
export function fitAntonSize(line: string, cap: number): number {
  const em = antonWidthEm(line);
  if (em <= 0) return cap;
  return Math.max(6, Math.min(cap, Math.floor(LINE_PX / (em * 6.5))));
}

/** Top and main line: the writer's line break when there is one (the last line is the main one), else the last word. */
export function splitCondensed(text: string): { top: string | null; main: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) return { top: lines.slice(0, -1).join(" "), main: lines[lines.length - 1] };
  const words = (lines[0] ?? text.trim()).split(/\s+/).filter(Boolean);
  if (words.length < 2) return { top: null, main: words.join(" ") };
  return { top: words.slice(0, -1).join(" "), main: words[words.length - 1] };
}

/**
 * Rewrites the hook texts that carry anim pop_blur into the condensed look. Each hook gets its own pair of styles
 * (hook / hook_top for the first, hook_2 / hook_2_top …) because the sizes follow its own words.
 */
export interface CondensedLook {
  /** sizeSet: the size came from Atur, so it is not tied to 60% of the main line. */
  top: { size: number; sizeSet: boolean; color: string; hollow: boolean; y: number; stroke?: string; stroke_width: number };
  main: { size: number; color: string; y: number; stroke?: string; stroke_width?: number };
}

/** The look with a brand's Bank Motion Graphic → Atur overrides (sizes are caps: long text still shrinks to fit). */
export function condensedLook(
  hookColor: string,
  over: { hook?: Partial<Style> & { behind?: boolean }; hook_top?: Partial<Style> & { behind?: boolean } } | null = null,
): CondensedLook {
  const t = over?.hook_top ?? {};
  const m = over?.hook ?? {};
  return {
    top: {
      size: t.size ?? CONDENSED_LOOK.top.size,
      sizeSet: t.size !== undefined,
      color: t.color ?? CONDENSED_LOOK.top.color,
      hollow: t.hollow ?? CONDENSED_LOOK.top.hollow,
      y: t.y ?? CONDENSED_LOOK.top.y,
      stroke_width: t.stroke_width ?? CONDENSED_LOOK.top.stroke_width,
      ...(t.stroke ? { stroke: t.stroke } : {}),
    },
    main: {
      size: m.size ?? CONDENSED_LOOK.main.size,
      color: m.color ?? hookColor,
      y: m.y ?? CONDENSED_LOOK.main.y,
      ...(m.stroke ? { stroke: m.stroke, stroke_width: m.stroke_width ?? 0.08 } : {}),
    },
  };
}

/**
 * lineBehind, by index into texts: behind_person for the top and the main line of that hook (Atur toggles per line).
 * Without an entry both lines keep the text's own behind_person.
 */
export function applyCondensedHook(
  styles: RenderSpecV1["styles"],
  texts: Text[],
  hookColor: string,
  look: CondensedLook = condensedLook(hookColor),
  lineBehind: Array<{ top: boolean; main: boolean } | undefined> = [],
): Text[] {
  const out: Text[] = [];
  let n = 0;
  const withBehind = (t: Text, on: boolean | undefined): Text => {
    if (on === undefined) return t;
    const { behind_person: _b, ...rest } = t;
    return on ? { ...rest, behind_person: true } : rest;
  };
  for (const [i, t] of texts.entries()) {
    if (t.style !== "hook" || t.anim !== "pop_blur") {
      out.push(t);
      continue;
    }
    n++;
    const name = n === 1 ? "hook" : `hook_${n}`;
    const { top, main } = splitCondensed(t.text);
    const mainSize = fitAntonSize(main, look.main.size);
    // Without a size from Atur the top line stays at most 60% of the main line; any size is a cap (long text shrinks).
    const topCap = look.top.sizeSet ? look.top.size : Math.min(look.top.size, Math.max(6, Math.round(mainSize * 0.6)));
    const topSize = top ? fitAntonSize(top, topCap) : 0;
    const topY = look.top.y;
    // The main line always sits right under the top one (Office's Atur preview places it the same way).
    const mainY = top ? +(topY - ((topSize + mainSize) * 6.5 * CENTRE_GAP_PER_PX) / 960).toFixed(3) : look.main.y;
    const mainStyle: Style = {
      size: mainSize,
      font: "anton",
      color: look.main.color,
      y: mainY,
      max_width: MAX_WIDTH,
      ...(look.main.stroke ? { stroke: look.main.stroke, stroke_width: look.main.stroke_width } : {}),
    };
    styles[name] = mainStyle;
    if (top) {
      styles[`${name}_top`] = {
        size: topSize,
        font: "anton",
        color: look.top.color,
        ...(look.top.hollow ? { hollow: true, stroke_width: look.top.stroke_width } : {}),
        y: topY,
        max_width: MAX_WIDTH,
        ...(look.top.stroke ? { stroke: look.top.stroke, stroke_width: look.top.stroke_width } : {}),
      };
      out.push(withBehind({ ...t, text: top, style: `${name}_top` }, lineBehind[i]?.top));
    }
    const start = top ? Math.min(t.start + CONDENSED_LOOK.stagger, t.end - 0.2) : t.start;
    out.push(withBehind({ ...t, text: main, style: name, start: +Math.max(t.start, start).toFixed(3) }, lineBehind[i]?.main));
  }
  return out;
}
