import { describe, expect, it } from "vitest";
import { hideTalentMessage, shotsUsingFiles } from "./talentData";

describe("talent hide", () => {
  it("counts a shot once when it uses any of the files", () => {
    const docs = [
      { shots: [{ id: "P01", fotos: ["foto/talent/a.jpg", "foto/meja.jpg"] }, { id: "P02", fotos: ["foto/meja.jpg"] }] },
      { shots: [{ id: "P01", fotos: ["foto/talent/b.jpg"] }] },
    ];
    expect(shotsUsingFiles(docs, new Set(["foto/talent/a.jpg", "foto/talent/b.jpg"]))).toBe(2);
    expect(shotsUsingFiles(docs, new Set(["foto/tidak-ada.jpg"]))).toBe(0);
  });

  it("names the shot count only when a shot still uses the file", () => {
    expect(hideTalentMessage("photo", 0)).toBe("Hapus foto ini dari daftar? Bisa dikembalikan selama 30 hari.");
    expect(hideTalentMessage("name", 3)).toContain("3 shot masih memakai fotonya");
    expect(hideTalentMessage("photo", 1)).toContain("Teks shot tidak diubah");
  });
});
