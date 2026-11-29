import { describe, expect, it } from "vitest";
import { checkShotlistShots, fillMissingShotFotos, normalizeShotlistDocument, type ShotFotoCatalog } from "../src/tools/catalog/shotlistShots";
import { previewCatalogShotlistUpsertResult } from "../src/tools/catalog/libraryWrite";

const TALENT = "THE TALENT (same person in every shot): an Indonesian man in his mid-30s.\nClose-up: he lifts the bone.";

describe("shot list shots", () => {
  it("refuses shots without fotos or action and names them", () => {
    const r = checkShotlistShots({
      shots: [
        { id: "S01", action: "Top-down on the table.", fotos: ["foto/a.jpg"] },
        { id: "S02", action: "Close-up of the bowl." },
        { id: "S03", action: "", fotos: [] },
      ],
    });
    expect(r.errors.map((e) => [e.code, e.shots])).toEqual([
      ["shot_fotos_missing", ["S02"]],
      ["shot_action_missing", ["S03"]],
    ]);
  });

  it("warns (never blocks) when a person shot has no THE TALENT block", () => {
    const r = checkShotlistShots({
      shots: [
        { id: "S01", action: "Side close-up: he sucks the marrow out.", fotos: [] },
        { id: "S02", action: TALENT, fotos: [] },
        { id: "S03", action: "A waitress sets the bowl down; she does not look at the lens.", fotos: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => [w.code, w.shots])).toEqual([["shot_talent_block_missing", ["S01"]]]);
  });

  it("does not warn on a hands-only shot", () => {
    const r = checkShotlistShots({
      shots: [{ id: "S01", action: "Close-up: only the hands are visible as he lifts the bone.", fotos: ["foto/a.jpg"] }],
    });
    expect(r.warnings).toEqual([]);
    expect(r.errors).toEqual([]);
  });

  it("fills angle, bicara, done and def like Content Studio and keeps an existing def", () => {
    const doc = normalizeShotlistDocument({
      judul: "Job",
      shots: [
        { id: "S01", action: "A", menu: "sup", area: "Ruang makan", lokasi: "pik1", fotos: ["foto/a.jpg"], footage: { file_key: "x" } },
        { id: "S02", action: "B", fotos: [], angle: 2, bicara: true, def: { action: "old" } },
      ],
    });
    expect(doc.shots[0]).toMatchObject({
      angle: 1,
      bicara: false,
      done: false,
      footage: { file_key: "x" },
      def: { action: "A", menu: "sup", area: "Ruang makan", lokasi: "pik1", fotos: ["foto/a.jpg"], bicara: false, angle: 1 },
    });
    expect(doc.shots[1]).toMatchObject({ angle: 2, bicara: true, def: { action: "old" } });
  });

  it("catalog.shotlist.upsert.preview returns shotlist_check_failed without touching the database", async () => {
    let called = false;
    const result = await previewCatalogShotlistUpsertResult(
      { organizationId: "o" } as never,
      { external_id: "7f2c78aa", document: { shots: [{ id: "S01", action: "Bowl." }] } },
      async () => {
        called = true;
        return {} as never;
      },
      (async () => ({})) as never,
    );
    expect(called).toBe(false);
    expect(result.error).toBe("shotlist_check_failed");
  });

  it("saves the normalized document", async () => {
    let saved: Record<string, unknown> | null = null;
    await previewCatalogShotlistUpsertResult(
      { organizationId: "o" } as never,
      { external_id: "7f2c78aa", document: { shots: [{ id: "S01", action: "Bowl.", fotos: ["foto/a.jpg"] }] } },
      async (_ctx, input) => {
        saved = input.document as Record<string, unknown>;
        return { preview_id: "p", expires_at: "2026-11-28T00:00:00Z" } as never;
      },
      (async () => ({ confirm_token: "t" })) as never,
    );
    expect((saved as unknown as { shots: Record<string, unknown>[] }).shots[0]).toMatchObject({ angle: 1, bicara: false, done: false });
  });
});

const catalog: ShotFotoCatalog = {
  products: [{ id: "sop-sumsum", name: "Sop Sumsum", photos: ["foto/sop-a.jpg", "foto/sop-b.jpg"] }],
  locations: [{
    id: "pik1",
    name: "PIK1",
    photos: [
      { file: "foto/meja.jpg", areas: ["Ruang makan"], position: 2 },
      { file: "foto/panggangan.jpg", areas: ["Panggangan"], position: 1 },
      { file: "foto/panggangan-2.jpg", areas: ["Panggangan"], position: 3 },
    ],
  }],
  talents: [{ id: "aldi", name: "Aldi", photos: ["foto/talent/aldi.jpg"] }],
};

describe("shot fotos filled from the catalog", () => {
  it("fills product photos, the first location photo of the area, and a named talent", () => {
    const { document, filled } = fillMissingShotFotos({
      lokasi: "pik1",
      shots: [{ id: "S01", action: "Bowl.", menu: "sop-sumsum", area: "Panggangan", talent: "Aldi" }],
    }, catalog);
    expect(filled).toEqual([{ id: "S01", fotos: ["foto/sop-a.jpg", "foto/sop-b.jpg", "foto/panggangan.jpg", "foto/talent/aldi.jpg"] }]);
    expect((document.shots as unknown as Array<{ fotos: string[] }>)[0]?.fotos).toEqual(filled[0]?.fotos);
  });

  it("keeps a sent fotos list, including an empty phone shot, and adds no face when talent is omitted", () => {
    const { document, filled } = fillMissingShotFotos({
      shots: [
        { id: "S01", menu: "sop-sumsum", lokasi: "pik1", area: "Panggangan", fotos: ["foto/chosen.jpg"] },
        { id: "S02", menu: "sop-sumsum", lokasi: "pik1", area: "Panggangan", fotos: [] },
        { id: "S03", menu: "sop-sumsum", lokasi: "pik1", area: "Panggangan" },
      ],
    }, catalog);
    const shots = document.shots as Array<{ id: string; fotos?: string[] }>;
    expect(shots[0]?.fotos).toEqual(["foto/chosen.jpg"]);
    expect(shots[1]?.fotos).toEqual([]);
    expect(shots[2]?.fotos).toEqual(["foto/sop-a.jpg", "foto/sop-b.jpg", "foto/panggangan.jpg"]);
    expect(filled.map((row) => row.id)).toEqual(["S03"]);
  });

  it("leaves an unknown menu, location, or area unfilled so the check still fails", () => {
    const missing = (shot: Record<string, unknown>) => {
      const { document } = fillMissingShotFotos({ shots: [shot] }, catalog);
      return checkShotlistShots(document).errors.map((error) => error.code);
    };
    expect(missing({ id: "S01", action: "Bowl.", menu: "rawon", lokasi: "pik1", area: "Panggangan" })).toEqual(["shot_fotos_missing"]);
    expect(missing({ id: "S01", action: "Bowl.", menu: "sop-sumsum", lokasi: "pik9", area: "Panggangan" })).toEqual(["shot_fotos_missing"]);
    expect(missing({ id: "S01", action: "Bowl.", menu: "sop-sumsum", lokasi: "pik1", area: "Dapur" })).toEqual(["shot_fotos_missing"]);
  });

  it("does not preview a shot list the catalog cannot fill", async () => {
    let called = false;
    const result = await previewCatalogShotlistUpsertResult(
      { organizationId: "o" } as never,
      { external_id: "7f2c78aa", document: { shots: [{ id: "S01", action: "Bowl.", menu: "rawon", lokasi: "pik1", area: "Panggangan" }] } },
      async () => {
        called = true;
        return {} as never;
      },
      (async () => ({})) as never,
      {
        product: async () => null,
        location: async () => null,
        talents: async () => [],
      },
    );
    expect(called).toBe(false);
    expect(result.error).toBe("shotlist_check_failed");
  });
});
