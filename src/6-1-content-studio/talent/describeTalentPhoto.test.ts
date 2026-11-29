import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDraftFields } from "../../../supabase/functions/_shared/describeCatalogProduct";
import { buildTalentAnglePrompt, talentAnglePhrase } from "../../../supabase/functions/_shared/describeTalentPhoto";

describe("talent photo angle", () => {
  it("asks for the angle only", () => {
    const prompt = buildTalentAnglePrompt();
    expect(prompt).toContain("angle of the body");
    expect(prompt).toContain("Do not describe hair, clothes, expression");
    expect(prompt).toContain("Bahasa Indonesia");
    expect(prompt).toContain("200");
  });

  it("keeps one phrase and cuts it at the box limit", () => {
    const parsed = parseDraftFields('{"fields":{"angle":"  berdiri dari samping  ","hair":"pendek"}}', ["angle"]);
    expect(talentAnglePhrase(parsed.angle ?? "")).toBe("berdiri dari samping");
    expect(talentAnglePhrase(" ")).toBe("");
    expect(talentAnglePhrase("a".repeat(240))).toHaveLength(200);
  });

  it("reads the talent photo and does not write a row", () => {
    const source = readFileSync(resolve("supabase/functions/describe-talent-photo/index.ts"), "utf8");
    expect(source).toContain('.from("catalog-media")');
    expect(source).toContain('.from("catalog_talent_photos")');
    expect(source).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
  });
});
