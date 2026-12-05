import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyCondensedHook, CONDENSED_LOOK, fitAntonSize, splitCondensed } from "../src/tools/render/condensedHook";
import { buildDraftSpec } from "../src/tools/render/draft";
import { HOOK_MOTIONS } from "../src/tools/render/motionStandard";
import { checkSpec } from "../src/tools/render/specChecks";

type Style = Record<string, unknown> & { size: number };
type Entry = { key: string; styles: Record<string, Style>; texts: Array<{ text: string; style: string; anim?: string; start: number }> };
const manifest = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../../public/agent-previews/manifest.json"), "utf8"),
) as { components: Entry[] };
const preview = (key: string) => manifest.components.find((c) => c.key === key)!;

const teks = "- Hook kuning #FFD640 ±17, safe area 14% atas\n- Subtitle putih #FFFFFF outline hitam #000000";
const base = {
  title: "t",
  production: "P1 Tes",
  output_name: "P1_tes_VO_v1_9x16",
  shots: [{ file_key: "PIK1/a.mp4", in: 0, out: 5 }],
};

describe("Motion standar draft looks like its Bank preview", () => {
  it("Hook condensed + blur: same lines, fonts, hollow top, no black outline, sizes and positions as the preview", () => {
    const p = preview("hook_condensed_blur");
    const { spec, warnings } = buildDraftSpec(
      { ...base, texts: [{ text: "STOP THE\nHOOK!", start: 0.1, end: 2.3, style: "hook" }] },
      { teks, motion: '{"hook":"hook_condensed_blur"}' },
    );
    const hooks = spec.texts.filter((t) => t.style.startsWith("hook"));
    expect(hooks.map((t) => [t.text, t.anim, t.start])).toEqual(p.texts.map((t) => [t.text, t.anim, t.start]));
    const [topP, mainP] = p.texts.map((t) => p.styles[t.style]!);
    const [topD, mainD] = hooks.map((t) => spec.styles[t.style]!);
    for (const k of ["size", "font", "color", "hollow", "y", "stroke"] as const) {
      expect(topD?.[k], `top ${k}`).toEqual(topP?.[k]);
      expect(mainD?.[k], `main ${k}`).toEqual(mainP?.[k]);
    }
    expect(warnings.join("\n")).toMatch(/baris atas putih huruf outline/);
    expect(checkSpec(spec, { teks }).suggestions.map((f) => f.code)).not.toContain("texts_overlap");
  });

  it("every hook motion keeps the preview's font, hollow and outline presence", () => {
    for (const key of Object.keys(HOOK_MOTIONS)) {
      const p = preview(key);
      if (!p) continue;
      const { spec } = buildDraftSpec(
        { ...base, texts: [{ text: p.texts.map((t) => t.text).join("\n"), start: 0.1, end: 2.4, style: "hook" }] },
        { teks, motion: JSON.stringify({ hook: key }) },
      );
      const drafted = spec.texts.filter((t) => t.style.startsWith("hook"));
      expect(drafted.length, key).toBe(p.texts.length);
      drafted.forEach((t, i) => {
        const want = p.styles[p.texts[i]!.style]!;
        const got = spec.styles[t.style]!;
        expect(t.anim, `${key} anim`).toBe(p.texts[i]!.anim);
        expect(got.font ?? "poppins", `${key} font`).toBe((want.font as string | undefined) ?? "poppins");
        expect(Boolean(got.hollow), `${key} hollow`).toBe(Boolean(want.hollow));
        expect(Boolean(got.stroke), `${key} outline`).toBe(Boolean(want.stroke));
      });
    }
  });

  it("a long hook keeps the two-line hierarchy and fits one line each", () => {
    const styles: Record<string, Style> = { hook: { size: 17, color: "#FFD640" } };
    const out = applyCondensedHook(styles as never, [{ text: "AKU ORANG PALING\nANTI KAMBING", start: 0, end: 3, style: "hook", anim: "pop_blur" }], "#FFD640");
    expect(out.map((t) => t.text)).toEqual(["AKU ORANG PALING", "ANTI KAMBING"]);
    const top = styles.hook_top!;
    const main = styles.hook!;
    expect(main.size).toBe(fitAntonSize("ANTI KAMBING", CONDENSED_LOOK.main.size));
    expect(top.size).toBeLessThan(main.size * 0.7);
    expect(main.stroke).toBeUndefined();
    expect(top).toMatchObject({ hollow: true, color: "#FFFFFF", font: "anton" });
    expect((main.y as number) < (top.y as number)).toBe(true);
    expect(out[1]!.start).toBeCloseTo(0.1);
  });

  it("splits on the writer's line break, else before the last word", () => {
    expect(splitCondensed("STOP THE\nHOOK!")).toEqual({ top: "STOP THE", main: "HOOK!" });
    expect(splitCondensed("jangan scroll dulu")).toEqual({ top: "jangan scroll", main: "dulu" });
    expect(splitCondensed("STOP")).toEqual({ top: null, main: "STOP" });
  });

  it("a hook sent with another anim keeps the Gaya teks look", () => {
    const { spec } = buildDraftSpec(
      { ...base, texts: [{ text: "STOP THE\nHOOK!", start: 0, end: 2, style: "hook", anim: "pop" }] },
      { teks, motion: '{"hook":"hook_condensed_blur"}' },
    );
    expect(spec.texts.filter((t) => t.style.startsWith("hook"))).toHaveLength(1);
    expect(spec.styles.hook_top).toBeUndefined();
  });
});
