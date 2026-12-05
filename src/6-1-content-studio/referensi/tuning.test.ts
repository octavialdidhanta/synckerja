import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  motionBody,
  parseMotionPicks,
  parseMotionSettings,
} from "./agentComponents";
import {
  stackCondensed,
  tunedStyles,
  tuningDiff,
  type ManifestComponent,
} from "./tuning";

const manifest = JSON.parse(
  readFileSync(
    path.resolve(__dirname, "../../../public/agent-previews/manifest.json"),
    "utf8",
  ),
) as { components: ManifestComponent[] };
const entry = (key: string) => manifest.components.find((c) => c.key === key)!;

describe("Atur tuning", () => {
  it("every hook and subtitle component in the manifest has settings for its sample styles", () => {
    for (const key of [
      "hook_pop_plain",
      "hook_pop",
      "hook_condensed_blur",
      "behind_person",
      "subtitle",
      "subtitle_pop",
      "subtitle_highlight",
    ]) {
      const e = entry(key);
      expect(e.settings.length, key).toBeGreaterThan(0);
      for (const s of e.settings)
        expect(e.styles[s.style], `${key} ${s.style}`).toBeDefined();
    }
  });

  it("condensed keeps the main line stacked under the top line like the MCP draft", () => {
    const e = entry("hook_condensed_blur");
    // The sample itself already satisfies the rule.
    expect(stackCondensed(e.styles).hook!.y).toBeCloseTo(e.styles.hook!.y!, 3);
    const moved = tunedStyles(e, {
      hook_top: { y: 0.5, size: 18 },
      hook: { size: 40 },
    });
    expect(moved.hook!.y).toBeCloseTo(0.5 - ((18 + 40) * 0.22) / 68, 3);
  });

  it("saves only what changed, and nothing after a reset", () => {
    const e = entry("hook_pop");
    const styles = tunedStyles(e, undefined);
    expect(tuningDiff(e, styles)).toEqual({});
    styles.hook = { ...styles.hook!, color: "#FF5500", stroke_width: 0.2 };
    expect(tuningDiff(e, styles)).toEqual({
      hook: { color: "#FF5500", stroke_width: 0.2 },
    });
  });

  it("stores the picks with the settings and reads both back", () => {
    const body = motionBody(
      { hook: "hook_pop" },
      { hook_pop: { hook: { color: "#FF5500" } }, subtitle: {} },
    );
    expect(JSON.parse(body)).toEqual({
      hook: "hook_pop",
      settings: { hook_pop: { hook: { color: "#FF5500" } } },
    });
    expect(parseMotionPicks(body)).toEqual({ hook: "hook_pop" });
    expect(parseMotionSettings(body)).toEqual({
      hook_pop: { hook: { color: "#FF5500" } },
    });
    expect(motionBody({ subtitle: "subtitle" }, {})).toBe(
      '{"subtitle":"subtitle"}',
    );
  });
});

describe("Atur preview matches the MCP draft for Hook condensed", () => {
  it("same sizes and positions for short and long hooks", async () => {
    const { layoutCondensed } = await import("./tuning");
    const { applyCondensedHook, condensedLook } =
      await import("../../../services/mcp/src/tools/render/condensedHook");
    const e = entry("hook_condensed_blur");
    const cases: Array<
      [
        string,
        string,
        Record<string, Record<string, number | string | boolean>> | undefined,
      ]
    > = [
      ["STOP THE", "HOOK!", undefined],
      ["AKU ORANG PALING", "ANTI KAMBING", undefined],
      [
        "AKU ORANG PALING",
        "ANTI KAMBING",
        {
          hook_top: { size: 18, y: 0.5 },
          hook: { size: 40, color: "#FFFFFF" },
        },
      ],
      ["JANGAN", "SCROLL DULU SEBELUM LIAT INI", { hook: { size: 60 } }],
    ];
    for (const [top, main, tuning] of cases) {
      const styles = tunedStyles(e, tuning);
      const web = layoutCondensed(
        styles,
        top,
        main,
        Boolean(tuning?.hook_top?.size),
      );
      const mcpStyles: Record<string, never> = {};
      applyCondensedHook(
        mcpStyles,
        [
          {
            text: `${top}\n${main}`,
            start: 0,
            end: 2,
            style: "hook",
            anim: "pop_blur",
          },
        ],
        "#FFD640",
        condensedLook("#FFD640", tuning as never),
      );
      const m = mcpStyles as unknown as Record<
        string,
        { size: number; y: number }
      >;
      expect(web.hook!.size, `${main} main size`).toBe(m.hook!.size);
      expect(web.hook_top!.size, `${top} top size`).toBe(m.hook_top!.size);
      expect(web.hook!.y!, `${main} main y`).toBeCloseTo(m.hook!.y, 3);
      expect(web.hook_top!.y!, `${top} top y`).toBeCloseTo(m.hook_top!.y, 3);
    }
  });
});

describe("Atur: Di belakang orang", () => {
  it("reads the sample's behind texts, saves only a changed toggle, and drives the Player texts", async () => {
    const { baseStyles, tunedTexts } = await import("./tuning");
    const bp = entry("behind_person");
    expect(baseStyles(bp).big!.behind).toBe(true);
    expect(tuningDiff(bp, tunedStyles(bp, undefined))).toEqual({});
    const off = tunedStyles(bp, { big: { behind: false } });
    expect(tuningDiff(bp, off)).toEqual({ big: { behind: false } });
    expect(tunedTexts(bp, off).some((t) => t.behind_person)).toBe(false);

    const c = entry("hook_condensed_blur");
    const mainBehind = tunedStyles(c, { hook: { behind: true } });
    expect(
      tunedTexts(c, mainBehind).map((t) => [t.style, Boolean(t.behind_person)]),
    ).toEqual([
      ["hook_top", false],
      ["hook", true],
    ]);
    expect(tuningDiff(c, mainBehind)).toEqual({ hook: { behind: true } });
  });
});

describe("tunedTexts labels", () => {
  it("draws judul like the draft: menu_label from the left, not a centred typewriter", async () => {
    const { tunedTexts } = await import("./tuning");
    const entry = {
      key: "judul_ketik",
      label: "Judul diketik",
      seconds: 3,
      styles: { judul: { size: 13 } },
      texts: [
        {
          text: "Sop Sumsum Kambing",
          start: 0,
          end: 3,
          style: "judul",
          anim: "typewriter" as const,
        },
      ],
      settings: [],
    } as never;
    expect(tunedTexts(entry, {})[0]!.anim).toBe("menu_label");
  });
});
