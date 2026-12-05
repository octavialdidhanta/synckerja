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
    for (const k of ["size", "font", "color", "hollow", "y", "stroke", "stroke_width"] as const) {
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

describe("Bank Motion Graphic → Atur settings reach the draft", () => {
  const motion = (o: unknown) => JSON.stringify(o);

  it("keeps only valid values for the picked component, mapped to the draft style", async () => {
    const { motionStandard } = await import("../src/tools/render/motionStandard");
    const m = motionStandard({
      motion: motion({
        hook: "behind_person",
        subtitle: "subtitle_highlight",
        settings: {
          behind_person: { big: { color: "#ff0000", size: 99, font: "comic", y: 0.5 } },
          subtitle_highlight: { sub: { highlight: "#00ff00", stroke_width: 0.2 } },
          hook_pop: { hook: { color: "#0000FF" } },
          constructor: { x: 1 },
        },
      }),
    });
    expect(m.hookStyles).toEqual({ hook: { color: "#FF0000", y: 0.5 } });
    expect(m.subStyles).toEqual({ sub: { highlight: "#00FF00", stroke_width: 0.2 } });
  });

  it("hook pop and subtitle take the tuned style", () => {
    const { spec, warnings } = buildDraftSpec(
      {
        ...base,
        texts: [
          { text: "STOP! Jangan scroll", start: 0, end: 1.5, style: "hook" },
          { text: "sate empuk", start: 1.5, end: 3, style: "sub" },
        ],
      },
      {
        teks,
        motion: motion({
          hook: "hook_pop",
          subtitle: "subtitle_highlight",
          settings: {
            hook_pop: { hook: { color: "#FF5500", stroke_width: 0.2, size: 22 } },
            subtitle_highlight: { sub: { highlight: "#33CCFF" } },
          },
        }),
      },
    );
    expect(spec.styles.hook).toMatchObject({ color: "#FF5500", stroke_width: 0.2, size: 22 });
    expect(spec.styles.sub).toMatchObject({ highlight: "#33CCFF" });
    expect(warnings.join("\n")).toMatch(/Setelan Atur dari Bank Motion Graphic dipakai \(hook, subtitle\)/);
  });

  it("condensed: colours, hollow and sizes follow Atur; the main line stays stacked under the top line", () => {
    const { spec } = buildDraftSpec(
      { ...base, texts: [{ text: "STOP THE\nHOOK!", start: 0.1, end: 2.3, style: "hook" }] },
      {
        teks,
        motion: motion({
          hook: "hook_condensed_blur",
          settings: {
            hook_condensed_blur: {
              hook: { color: "#FFFFFF", size: 40 },
              hook_top: { color: "#FFD640", hollow: false, size: 18, y: 0.5 },
            },
          },
        }),
      },
    );
    expect(spec.styles.hook).toMatchObject({ color: "#FFFFFF", size: 40, font: "anton" });
    expect(spec.styles.hook_top).toMatchObject({ color: "#FFD640", size: 18, y: 0.5 });
    expect(spec.styles.hook_top).not.toHaveProperty("hollow");
    // Same stacking rule as the preview: 0.22 of y per 68 size units.
    expect(spec.styles.hook!.y).toBeCloseTo(0.5 - ((18 + 40) * 0.22) / 68, 3);
  });
});

describe("Di belakang orang per line (Hook condensed)", () => {
  it("only the lines switched on in Atur go behind, only for the opening hook, and no 'behind' leaks into styles", () => {
    const { spec } = buildDraftSpec(
      {
        ...base,
        texts: [
          { text: "STOP THE\nHOOK!", start: 0.1, end: 2.3, style: "hook" },
          { text: "LAGI\nYA", start: 3, end: 4, style: "hook" },
        ],
      },
      { teks, motion: JSON.stringify({ hook: "hook_condensed_blur", settings: { hook_condensed_blur: { hook: { behind: true } } } }) },
    );
    const lines = spec.texts.filter((t) => t.style.startsWith("hook"));
    expect(lines.map((t) => [t.text, Boolean(t.behind_person)])).toEqual([
      ["STOP THE", false],
      ["HOOK!", true],
      ["LAGI", false],
      ["YA", false],
    ]);
    for (const st of Object.values(spec.styles)) expect(st).not.toHaveProperty("behind");
  });
});

describe("Atur on automatic labels and Office's starting styles", () => {
  it("menu, info and judul labels take the brand's Atur settings on top of Gaya teks", () => {
    const { spec } = buildDraftSpec(
      {
        ...base,
        texts: [
          { text: "Sate Kambing", start: 0.5, end: 3, style: "menu" },
          { text: "Best seller", start: 0.5, end: 3, style: "info" },
        ],
      },
      {
        teks: `${teks}\n- Label nama menu: kotak maroon #7A181E, teks putih`,
        motion: JSON.stringify({ settings: { menu_label: { menu: { bg: "#123456", size: 12 } }, label_info: { info: { color: "#FFD640" } } } }),
      },
    );
    expect(spec.styles.menu).toMatchObject({ bg: "#123456", size: 12, color: "#FFFFFF" });
    expect(spec.styles.info).toMatchObject({ color: "#FFD640" });
  });

  it("brandComponentStyles gives Office the draft's own starting styles", async () => {
    const { brandComponentStyles } = await import("../src/tools/render/gayaStyles");
    const { defaultRenderStyles, menuLabelStyle } = await import("../src/tools/render/draft");
    const gaya = { teks: `${teks}\n- Label nama menu: kotak maroon #7A181E` };
    expect(brandComponentStyles(gaya, "hook_pop")).toEqual({ hook: defaultRenderStyles(gaya).hook });
    expect(brandComponentStyles(gaya, "menu_label")).toEqual({ menu: menuLabelStyle(gaya) });
    expect(brandComponentStyles(gaya, "behind_person")!.big).not.toHaveProperty("stroke");
    expect(brandComponentStyles(gaya, "hook_condensed_blur")!.hook).toMatchObject({ font: "anton", color: "#FFD640", size: 46 });
    expect(brandComponentStyles(gaya, "teks_fade")).toBeNull();
  });
});
