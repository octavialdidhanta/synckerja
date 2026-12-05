/**
 * The styles a render draft builds from the organization's Gaya baku teks (colours, fonts, sizes, safe areas), with
 * no dependencies, so Office (Bank Motion Graphic → Atur) can start its preview from exactly what the draft will draw.
 * draft.ts and ctaWa.ts use these; Office imports this file directly.
 */
export type GayaBlocks = Record<string, string>;

/** Same shape as a render spec style (renderSpec.ts renderStyle). */
export type GayaStyle = {
  size: number;
  color?: string;
  bg?: string;
  bg_alpha?: number;
  stroke?: string;
  stroke_width?: number;
  bold?: boolean;
  font?: "poppins" | "instrument-serif" | "anton";
  hollow?: boolean;
  x?: number;
  y?: number;
  max_width?: number;
  highlight?: string;
};

const HEX = /#([0-9a-fA-F]{6})\b/g;
const BRAND_SKIP = new Set(["#7A181E", "#F7F3EA"]);

export function extractHexColors(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(HEX)) {
    const hex = `#${m[1]!.toUpperCase()}`;
    if (!out.includes(hex)) out.push(hex);
  }
  return out;
}

/** Relative luminance 0..1 of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Font size written on a Gaya baku line: "(±17)", "ukuran minimal 15", "ukuran 12". */
export function gayaSize(line: string): number | null {
  const m = /(?:ukuran(?:\s+(?:besar|minimal|min\.?))?\s*\(?\s*±?|±)\s*(\d{1,2})\b/i.exec(line);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 4 && n <= 40 ? n : null;
}

/** The standard subtitle line of Gaya baku teks: the first "Subtitle" line that is not marked as a variant. */
export function subtitleLine(teks: string): string {
  const lines = teks.split(/\r?\n/).filter((l) => /^\s*-?\s*subtitle/i.test(l));
  return lines.find((l) => !/varian/i.test(l)) ?? lines[0] ?? "";
}

/** CapCut-like defaults; refine from Gaya baku teks (per-element lines: hex, font, size, posisi aman) when present. */
export function defaultRenderStyles(gaya: GayaBlocks): Record<string, GayaStyle> {
  const teks = gaya.teks ?? "";
  const hexes = extractHexColors(teks);
  const hookLine = gayaLine(teks, /^\s*-?\s*hook/i);
  const hookHexes = extractHexColors(hookLine);
  const hookYellow = [...hookHexes, ...hexes].find((h) => h === "#FFD640");
  const hookColor = hookYellow ?? hookHexes.find((h) => !BRAND_SKIP.has(h) && h !== "#FFFFFF") ?? hexes.find((h) => !BRAND_SKIP.has(h) && h !== "#FFFFFF") ?? "#FFFFFF";
  const hookFont: "poppins" | "instrument-serif" = /Instrument Serif/i.test(hookLine) && !/Poppins/i.test(hookLine)
    ? "instrument-serif"
    : hookLine
      ? "poppins"
      : /Instrument Serif/i.test(teks) ? "instrument-serif" : "poppins";
  const subLine = subtitleLine(teks);
  const subHexes = extractHexColors(subLine).filter((h) => h !== "#FFD640");
  const subColor = subHexes.find((h) => luminance(h) > 0.6) ?? "#FFFFFF";
  const subStroke = subHexes.find((h) => luminance(h) < 0.3) ?? "#000000";
  // Safe area: 14% top → CapCut y ≈ 0.72; 20% bottom → y ≈ -0.6 (AgentReel: y up).
  const hookY = /14%\s*atas/i.test(teks) ? 0.72 : 0.32;
  const subY = /20%\s*bawah/i.test(teks) ? -0.6 : -0.54;

  return {
    hook: {
      size: gayaSize(hookLine) ?? 11,
      color: hookColor,
      stroke: "#000000",
      stroke_width: 0.14,
      bold: true,
      font: hookFont,
      y: hookY,
      max_width: 0.88,
    },
    sub: {
      size: gayaSize(subLine) ?? 9,
      color: subColor,
      stroke: subStroke,
      stroke_width: subStroke === "#000000" ? 0.12 : 0.16,
      bold: true,
      font: "poppins",
      y: subY,
      max_width: 0.9,
    },
  };
}

/**
 * Title / step label ("Judul / langkah" line, e.g. Rocky's yellow typed box): box colour = light hex, text = dark hex,
 * Instrument Serif when the line says so, size from "ukuran minimal N". Typed in with the growing box (menu_label).
 */
export function judulLabelStyle(gaya: GayaBlocks): GayaStyle {
  const line = gayaLine(gaya.teks ?? "", /^\s*-?\s*judul/i);
  const hx = extractHexColors(line);
  const bg = hx.find((h) => luminance(h) > 0.6) ?? "#FAFD96";
  const color = hx.find((h) => luminance(h) < 0.3) ?? "#111111";
  const serif = !line || /Instrument Serif/i.test(line);
  return {
    size: gayaSize(line) ?? 15,
    color,
    bg,
    bg_alpha: 1,
    bold: !serif,
    font: serif ? "instrument-serif" : "poppins",
    x: -0.42,
    y: 0.62,
    max_width: 0.8,
  };
}

/** The Gaya baku teks line that starts with a label (for example "Label nama menu"), or "". */
export function gayaLine(teks: string, label: RegExp): string {
  return teks.split(/\r?\n/).find((l) => label.test(l)) ?? "";
}

/** Info label (berat porsi, lama masak, best seller): the Gaya baku "Label info" box colour (else neutral dark), white text, slides in. */
export function infoLabelStyle(gaya: GayaBlocks): GayaStyle {
  const line = gayaLine(gaya.teks ?? "", /label info/i);
  // No colour in this organization's Gaya baku: a neutral dark box, never another brand's colour.
  const bg = extractHexColors(line).find((h) => h !== "#FFFFFF");
  return { size: 8, color: "#FFFFFF", bg: bg ?? "#222222", bg_alpha: bg ? 1 : 0.85, bold: true, font: "poppins", y: 0.5, max_width: 0.8 };
}

/**
 * Menu label under the food (see specChecks MENU_SAFE_Y). When Gaya baku teks has a "Label nama menu" line with a
 * box colour, that look is used (white bold on the colour); otherwise the reference look (pale yellow, black serif).
 */
export function menuLabelStyle(gaya: GayaBlocks = {}): GayaStyle {
  const line = gayaLine(gaya.teks ?? "", /label nama menu/i);
  const box = extractHexColors(line).find((h) => h !== "#FFFFFF");
  if (box) {
    return { size: 10, color: "#FFFFFF", bg: box, bg_alpha: 1, bold: true, font: "poppins", x: -0.42, y: -0.5, max_width: 0.72 };
  }
  return {
    size: 10,
    color: "#1A1A1A",
    bg: "#F6E27A",
    bg_alpha: 1,
    bold: false,
    font: "instrument-serif",
    x: -0.42,
    y: -0.5,
    max_width: 0.72,
  };
}

function line(teks: string, re: RegExp): string {
  return teks.split(/\r?\n/).find((l) => re.test(l)) ?? "";
}

/** Hex colour written right after a colour word anywhere in the text ("maroon #7A181E"). */
function hexAfter(teks: string, word: string): string | null {
  const m = new RegExp(`${word}\\s*\\(?\\s*(#[0-9a-fA-F]{6})`, "i").exec(teks);
  return m ? m[1]!.toUpperCase() : null;
}

export const CTA_STYLE_KEYS = ["cta_wa", "cta_lokasi", "cta_brand"] as const;

export function ctaStyles(gaya: GayaBlocks): Record<(typeof CTA_STYLE_KEYS)[number], GayaStyle> {
  const teks = gaya.teks ?? "";
  const closer = line(teks, /penutup[^\n]*(ctwa|whats\s?app)/i);
  const hx = extractHexColors(closer);
  const green = hx.find((h) => {
    const n = parseInt(h.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return g > r + 40 && g > b + 20;
  });
  const brandFill = hexAfter(closer, "krem") ?? hx.find((h) => luminance(h) > 0.8 && h !== green) ?? "#FFFFFF";
  const brandStroke = /maroon/i.test(closer) ? hexAfter(teks, "maroon") : null;
  return {
    cta_wa: { size: 9, color: "#FFFFFF", bg: green ?? "#25D366", bg_alpha: 1, bold: true, font: "poppins", y: -0.2, max_width: 0.8 },
    cta_lokasi: { size: 7, color: "#FFFFFF", bg: "#000000", bg_alpha: 0.6, bold: true, font: "poppins", y: -0.36, max_width: 0.8 },
    cta_brand: {
      size: 13,
      color: brandFill,
      stroke: brandStroke ?? "#000000",
      stroke_width: 0.14,
      bold: true,
      font: "poppins",
      // Just above the button, so the whole closer sits in the lower third and never covers a sign or emblem
      // that storefront footage usually shows higher up.
      y: -0.04,
      max_width: 0.9,
    },
  };
}


/** Hook condensed + blur sample look (Agent src/components/hook_condensed_blur.ts); condensedHook.ts builds on it. */
export const CONDENSED_LOOK = {
  /** stroke_width: hollow letters show the whole outline (AgentReel draws 2× it); 0.01 ≈ 2.5 px at size 22. */
  top: { size: 22, font: "anton", color: "#FFFFFF", hollow: true, stroke_width: 0.01, y: 0.58 },
  main: { size: 46, font: "anton", y: 0.36 },
  /** seconds the main line starts after the top line */
  stagger: 0.1,
} as const;

/**
 * Colour of the lit word ("kata menyala"): from the Subtitle line that describes the spoken word (the standard one,
 * or a variant), else null (the draft then uses Gaya kuning #FFD640).
 */
export function spokenHighlight(gaya: GayaBlocks): string | null {
  const teks = gaya.teks ?? "";
  const lines = teks.split(/\r?\n/).filter((l) => /^\s*-?\s*subtitle/i.test(l));
  const std = subtitleLine(teks);
  const spoken = /(diucapkan|diucapin|diomongin|spoken)/i;
  const line = spoken.test(std) ? std : (lines.find((l) => spoken.test(l)) ?? "");
  return extractHexColors(line).find((h) => h !== "#FFFFFF" && h !== "#000000") ?? null;
}

/**
 * The style a render draft gives each style of a Bank Motion Graphic component before Atur, keyed like the
 * component's sample (Agent src/components): Office starts Atur from these so its preview is what the video gets.
 * null: the component has no text style of its own in a draft (teks_fade, halftone).
 */
export function brandComponentStyles(gaya: GayaBlocks, key: string): Record<string, GayaStyle> | null {
  const base = defaultRenderStyles(gaya);
  const hook = base.hook!;
  const sub = base.sub!;
  switch (key) {
    case "hook_pop_plain":
    case "hook_pop":
      return { hook };
    case "behind_person": {
      const { stroke: _s, stroke_width: _w, ...plain } = hook;
      return { big: plain };
    }
    case "hook_condensed_blur":
      return {
        hook_top: { ...CONDENSED_LOOK.top, max_width: 0.88 },
        hook: { size: CONDENSED_LOOK.main.size, font: "anton", color: hook.color ?? "#FFD640", y: CONDENSED_LOOK.main.y, max_width: 0.88 },
      };
    case "subtitle":
    case "subtitle_pop":
      return { sub };
    case "subtitle_highlight":
      return { sub: { ...sub, highlight: spokenHighlight(gaya) ?? "#FFD640" } };
    case "judul_ketik":
      return { judul: judulLabelStyle(gaya) };
    case "menu_label":
      return { menu: menuLabelStyle(gaya) };
    case "label_info":
      return { info: infoLabelStyle(gaya) };
    case "wa_button":
      return { cta_wa: ctaStyles(gaya).cta_wa };
    case "lokasi_rise":
      return { cta_lokasi: ctaStyles(gaya).cta_lokasi };
    default:
      return null;
  }
}
