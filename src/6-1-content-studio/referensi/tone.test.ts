import { describe, expect, it } from "vitest";
import { paletteFromPixels } from "./toneSample";
import { formatToneBody, gradeOnly, parseToneBody, parseToneDocument, ugcColorText, withMeasuredSwatches } from "./tone";

const doc = {
  at: 3.2,
  ugc: "warm practical kitchen light, slightly punchy",
  cine: "warm tungsten, amber highlights, muted teal shadows, filmic highlight roll-off",
  jaga: "Keep the food colors true to the reference photos.",
  aksen: "#c45a2a",
  swatches: [
    { nama: "Amber", hex: "#C45A2A" },
    { nama: "Shadow", hex: "#1B3A4A" },
  ],
};

describe("tone", () => {
  it("reads a reference tone and ignores a document without sentences", () => {
    expect(parseToneDocument(doc, "r4")).toMatchObject({
      sumber: "r4",
      at: 3.2,
      aksen: "#C45A2A",
      measured: false,
      swatches: [
        { nama: "Amber", hex: "#C45A2A" },
        { nama: "Shadow", hex: "#1B3A4A" },
      ],
    });
    expect(parseToneDocument({}, "r4")).toBeNull();
    expect(parseToneDocument(null, "r4")).toBeNull();
  });

  it("round-trips the gaya baku body, including whether the palette was measured", () => {
    const tone = parseToneDocument(doc, "r4");
    expect(tone).not.toBeNull();
    const pinned = withMeasuredSwatches(tone!, ["#112233", "#AABBCC"]);
    const again = parseToneBody(formatToneBody(pinned));
    expect(again).toMatchObject({
      sumber: "r4",
      at: 3.2,
      ugc: doc.ugc,
      cine: doc.cine,
      jaga: doc.jaga,
      aksen: "#112233",
      measured: true,
      swatches: [
        { nama: "Amber", hex: "#112233" },
        { nama: "Shadow", hex: "#AABBCC" },
      ],
    });
    expect(parseToneBody("")).toBeNull();
  });

  it("drops movie-grade words from the UGC color sentence", () => {
    expect(ugcColorText("warm light, filmic highlight, shallow depth of field")).toBe("warm light, highlight");
  });

  it("keeps cinematic grade words and drops room and food clauses", () => {
    expect(
      gradeOnly("dark low-key, warm practical lamps, saturated orange food, near-black background, amber highlights"),
    ).toBe("amber highlights");
    expect(gradeOnly("warm tungsten, amber highlights, muted teal shadows")).toBe(
      "warm tungsten, amber highlights, muted teal shadows",
    );
  });
});

describe("paletteFromPixels", () => {
  it("keeps colors that are far apart and skips near-duplicates", () => {
    const px = new Uint8ClampedArray(8 * 4);
    for (let i = 0; i < 4; i++) {
      px[i * 4] = 200;
      px[i * 4 + 1] = 40;
      px[i * 4 + 2] = 20;
      px[i * 4 + 3] = 255;
    }
    for (let i = 4; i < 8; i++) {
      px[i * 4] = 20;
      px[i * 4 + 1] = 40;
      px[i * 4 + 2] = 80;
      px[i * 4 + 3] = 255;
    }
    const colors = paletteFromPixels(px, 5);
    expect(colors).toHaveLength(2);
    expect(colors[0]).toMatch(/^#[0-9A-F]{6}$/);
  });
});