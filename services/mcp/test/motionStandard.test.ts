import { describe, expect, it } from "vitest";
import { buildDraftSpec, gayaAnimations, guardBehindPerson } from "../src/tools/render/draft";
import { motionStandard } from "../src/tools/render/motionStandard";

const teks = "- Hook kuning #FFD640 ±17, muncul pop dengan getar kecil\n- Subtitle krem #FAF8B2, tanpa animasi, langsung ganti";
const input = {
  title: "t",
  production: "P1 Tes",
  output_name: "P1_tes_VO_v1_9x16",
  shots: [{ file_key: "PIK1/a.mp4", in: 0, out: 5 }],
  texts: [
    { text: "STOP! Jangan scroll", start: 0, end: 1.5, style: "hook" as const },
    { text: "sate kambingnya empuk", start: 1.5, end: 3, style: "sub" as const },
  ],
};

describe("motion standar", () => {
  it("reads the picked components and flags what it cannot read", () => {
    expect(motionStandard({ motion: '{"hook":"behind_person","subtitle":"subtitle_highlight"}' })).toEqual({
      hook: "behind_person",
      subtitle: "subtitle_highlight",
      hookStyles: null,
      subStyles: null,
      autoStyles: null,
      invalid: null,
    });
    expect(motionStandard({})).toEqual({ hook: null, subtitle: null, invalid: null });
    expect(motionStandard({ motion: "{oops" }).invalid).toMatch(/JSON/);
    expect(motionStandard({ motion: '{"hook":"constructor"}' }).hook).toBeNull();
    expect(motionStandard({ motion: '{"hook":"panel_6m"}' })).toMatchObject({ hook: null, invalid: 'komponen tidak dikenal: hook "panel_6m"' });
  });

  it("wins over the Gaya teks wording", () => {
    expect(gayaAnimations({ teks })).toMatchObject({ hook: "pop_shake", sub: "none", source: { hook: "teks", sub: "teks" } });
    expect(gayaAnimations({ teks, motion: '{"hook":"hook_pop_plain","subtitle":"subtitle_highlight"}' })).toMatchObject({
      hook: "pop",
      hookBehind: false,
      sub: "highlight",
      // The standard subtitle line is cream with no lit word: the lit word must not be cream too.
      highlight: "#FFD640",
      source: { hook: "motion", sub: "motion" },
    });
  });

  it("Hook condensed + blur sets Anton and pop_blur on the hook", () => {
    const { spec } = buildDraftSpec(input, { teks, motion: '{"hook":"hook_condensed_blur"}' });
    expect(spec.texts.map((t) => [t.style, t.anim])).toEqual([
      ["hook_top", "pop_blur"],
      ["hook", "pop_blur"],
      ["sub", "none"],
    ]);
    expect(spec.styles.hook).toMatchObject({ font: "anton" });
    expect(spec.styles.hook).not.toHaveProperty("stroke");
  });

  it("takes the lit colour from the variant line that describes the spoken word", () => {
    const withVariant = `${teks}\n- Subtitle VARIAN: putih, kata yang lagi diucapkan jadi oranye #FF8A00 dan membesar.`;
    expect(gayaAnimations({ teks: withVariant, motion: '{"subtitle":"subtitle_highlight"}' })).toMatchObject({ sub: "highlight", highlight: "#FF8A00" });
  });

  it("puts the opening hook behind the person, unless the caller turns it off", () => {
    const gaya = { teks, motion: '{"hook":"behind_person","subtitle":"subtitle_pop"}' };
    const { spec, warnings } = buildDraftSpec(input, gaya);
    expect(spec.texts[0]).toMatchObject({ style: "hook_behind", anim: "pop", behind_person: true });
    // Behind the person: no black outline; the normal hook style keeps it for hooks in front.
    expect(spec.styles.hook_behind).not.toHaveProperty("stroke");
    expect(spec.styles.hook).toHaveProperty("stroke");
    expect(spec.texts[1]).toMatchObject({ style: "sub", anim: "pop" });
    expect(spec.texts[1]).not.toHaveProperty("behind_person");
    expect(warnings.join("\n")).toMatch(/Motion standar dari Bank Motion Graphic: hook di belakang orang, subtitle pop/);

    const off = buildDraftSpec({ ...input, texts: [{ ...input.texts[0]!, behind_person: false }] }, gaya);
    expect(off.spec.texts[0]).not.toHaveProperty("behind_person");
    expect(off.spec.texts[0]!.style).toBe("hook");
  });
});

describe("hook di belakang orang guard", () => {
  const gaya = { teks, motion: '{"hook":"behind_person"}' };
  const two = {
    ...input,
    shots: [
      { file_key: "Iga/knife.mp4", in: 0.5, out: 3.4 },
      { file_key: "Sate/woman.mp4", in: 0, out: 4 },
    ],
    texts: [
      { text: "AKU ORANG PALING ANTI KAMBING", start: 0, end: 2.6, style: "hook" as const },
      { text: "Hook kedua", start: 3.5, end: 5, style: "hook" as const },
    ],
  };
  const kinds: Record<string, string> = { "Iga/knife.mp4": "produk", "Sate/woman.mp4": "orang" };

  it("only the opening hook goes behind, and back to the normal hook look on a product scene", () => {
    const { spec } = buildDraftSpec(two, gaya);
    expect(spec.texts.find((t) => t.text === "Hook kedua")).not.toHaveProperty("behind_person");
    const moved = guardBehindPerson(spec, () => false, (k) => kinds[k]);
    expect(moved).toEqual([{ text: "AKU ORANG PALING ANTI KAMBING", start: 0, kind: "produk" }]);
    const front = spec.texts.find((t) => t.start === 0)!;
    expect(front).not.toHaveProperty("behind_person");
    expect(front.style).toBe("hook");
    expect(spec.styles.hook).toHaveProperty("stroke");
  });

  it("a later moment goes behind when the caller asks, and the opening hook stays on a person scene", () => {
    const later = { ...two, texts: [two.texts[1]!, { ...two.texts[0]!, start: 4, end: 5.5, behind_person: true }] };
    const { spec } = buildDraftSpec(later, gaya);
    expect(spec.texts.filter((t) => t.behind_person).map((t) => t.start).sort()).toEqual([3.5, 4]);
    expect(guardBehindPerson(spec, () => false, (k) => kinds[k])).toEqual([]);
  });

  it("leaves a text the caller marked behind_person, and an unknown scene kind", () => {
    const { spec } = buildDraftSpec(two, gaya);
    expect(guardBehindPerson(spec, (t) => t.start === 0, (k) => kinds[k])).toEqual([]);
    const fresh = buildDraftSpec(two, gaya).spec;
    expect(guardBehindPerson(fresh, () => false, () => null)).toEqual([]);
  });
});

describe("text behind a person vs the organization's laptop", () => {
  const spec = () =>
    buildDraftSpec(
      {
        ...input,
        shots: [{ file_key: "Sate/woman.mp4", in: 0, out: 30 }],
        texts: [
          { text: "HOOK", start: 0, end: 2.6, style: "hook" as const },
          { text: "momen 20", start: 20, end: 24, style: "hook" as const, behind_person: true },
        ],
      },
      { teks, motion: '{"hook":"behind_person"}' },
    ).spec;

  it("windows match the Agent's: one per moment", async () => {
    const { behindWindows } = await import("../src/tools/render/draft");
    expect(behindWindows(spec().texts)).toEqual([
      { start: 0, end: 2.85 },
      { start: 19.75, end: 24.25 },
    ]);
  });

  it("models not ready: every text in front with the normal hook look, and a warning", async () => {
    const { limitBehindToAgent } = await import("../src/tools/render/draft");
    const s = spec();
    const w = limitBehindToAgent(s, { agent_version: "0.1.50", models_ready: false });
    expect(s.texts.some((t) => t.behind_person)).toBe(false);
    expect(s.texts[0]!.style).toBe("hook");
    expect(w.join("\n")).toMatch(/belum siap memisahkan orang/);
  });

  it("an Agent before 0.1.53 keeps only the first moment; 0.1.53 keeps both; no laptop known leaves it", async () => {
    const { limitBehindToAgent } = await import("../src/tools/render/draft");
    const old = spec();
    expect(limitBehindToAgent(old, { agent_version: "0.1.50", models_ready: true }).join("\n")).toMatch(/butuh Agent 0.1.53/);
    expect(old.texts.filter((t) => t.behind_person).map((t) => t.start)).toEqual([0]);
    const now = spec();
    expect(limitBehindToAgent(now, { agent_version: "0.1.53", models_ready: true })).toEqual([]);
    expect(now.texts.filter((t) => t.behind_person).map((t) => t.start)).toEqual([0, 20]);
    const none = spec();
    expect(limitBehindToAgent(none, null)).toEqual([]);
    expect(none.texts.filter((t) => t.behind_person)).toHaveLength(2);
  });

  it("warns past 10 s of text behind the person", () => {
    const { warnings } = buildDraftSpec(
      { ...input, texts: [{ text: "lama", start: 0, end: 12, style: "hook" as const, behind_person: true }] },
      { teks },
    );
    expect(warnings.join("\n")).toMatch(/total 12.0 dtk \(lebih dari 10 dtk\)/);
  });
});
