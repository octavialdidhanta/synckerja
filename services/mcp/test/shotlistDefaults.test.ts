import { describe, expect, it } from "vitest";
import { previewCatalogShotlistUpsertResult } from "../src/tools/catalog/libraryWrite";
import { applyShotlistDefaults, catalogPresetPhotoLookup } from "../src/tools/catalog/shotlistShots";

const none = async () => null;

describe("shot list defaults and the CTA preset", () => {
  it("copies document lokasi and area onto shots that omit them, and leaves a shot value", async () => {
    const filled = await applyShotlistDefaults({
      lokasi: "pik1-foodcourt",
      area: "Ruang makan",
      shots: [
        { id: "S01", action: "A", fotos: ["foto/a.jpg"] },
        { id: "S02", action: "B", fotos: ["foto/b.jpg"], lokasi: "dapur", area: "Panggangan" },
      ],
    }, none);
    expect(filled.defaultsApplied).toMatchObject({ lokasi: "pik1-foodcourt", area: "Ruang makan", rekam: "ugc" });
    const shots = filled.document.shots as Array<{ lokasi: string; area: string }>;
    expect(shots[0]).toMatchObject({ lokasi: "pik1-foodcourt", area: "Ruang makan" });
    expect(shots[1]).toMatchObject({ lokasi: "dapur", area: "Panggangan" });
  });

  it("defaults rekam to ugc and keeps cinematic", async () => {
    const plain = await applyShotlistDefaults({ shots: [] }, none);
    expect(plain.document.rekam).toBe("ugc");
    const cine = await applyShotlistDefaults({ rekam: "cinematic", shots: [] }, none);
    expect(cine.document.rekam).toBe("cinematic");
    expect(cine.defaultsApplied.rekam).toBeUndefined();
  });

  it("fills cta_pik1 from the matching location photo and keeps a sent action and lokasi", async () => {
    const filled = await applyShotlistDefaults({
      shots: [
        { id: "S09", preset: "cta_pik1" },
        { id: "S10", preset: "cta_pik1", action: "Hold on the sign.", lokasi: "gerbang" },
      ],
    }, async (lokasi, namePart) => {
      expect(lokasi).toBe("pik1-foodcourt");
      expect(namePart).toBe("panggangan-emblem");
      return "foto/panggangan-emblem.jpg";
    });
    const shots = filled.document.shots as Array<Record<string, unknown>>;
    expect(shots[0]).toMatchObject({
      judul: "CTA PIK1",
      area: "Panggangan",
      lokasi: "pik1-foodcourt",
      action: "Close-up of the grill emblem, slight push in. No person is visible.",
      fotos: ["foto/panggangan-emblem.jpg"],
    });
    expect(shots[1]).toMatchObject({ action: "Hold on the sign.", lokasi: "gerbang", area: "Panggangan" });
    expect(filled.presetsFilled.map((row) => row.id)).toEqual(["S09", "S10"]);
  });

  it("leaves fotos empty when the emblem photo is not in the catalog", async () => {
    const filled = await applyShotlistDefaults({ shots: [{ id: "S09", preset: "cta_pik1" }] }, none);
    expect(filled.document.shots).toEqual([
      expect.objectContaining({ id: "S09", judul: "CTA PIK1", lokasi: "pik1-foodcourt" }),
    ]);
    expect((filled.document.shots as Array<Record<string, unknown>>)[0]?.fotos).toBeUndefined();
  });

  it("refuses an unknown preset and does not sign", async () => {
    let called = false;
    const result = await previewCatalogShotlistUpsertResult(
      { organizationId: "o" } as never,
      { external_id: "7f2c78aa", document: { shots: [{ id: "S01", preset: "cta_lain", action: "A", fotos: ["foto/a.jpg"] }] } },
      async () => {
        called = true;
        return {} as never;
      },
      (async () => ({})) as never,
    );
    expect(called).toBe(false);
    expect(result).toMatchObject({ error: "shot_preset_unknown", shots: ["S01"] });
  });

  it("reads the emblem file from the location and treats a missing location as no photo", async () => {
    const found = catalogPresetPhotoLookup(async () => ({
      photos: [
        { file_path: "foto/lain.jpg", label: "lain", position: 1 },
        { file_path: "foto/panggangan-emblem.jpg", label: "emblem", position: 2 },
      ],
    }));
    expect(await found("pik1-foodcourt", "panggangan-emblem")).toBe("foto/panggangan-emblem.jpg");
    const missing = catalogPresetPhotoLookup(async () => {
      throw new Error("not_found");
    });
    expect(await missing("pik1-foodcourt", "panggangan-emblem")).toBeNull();
  });
});
