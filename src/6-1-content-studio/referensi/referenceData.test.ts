import { describe, expect, it } from "vitest";
import { loopSeekTo } from "./ReferenceDetail";
import { fmtT, motionKinds, parseClaimsAndNotes, parseReference, standardLine, unanalyzedFiles, pendingReferences, reanalysisState } from "./referenceData";

const r4 = parseReference("r4", {
  judul: "Rocky's BBQ — \"Masa kehabisan mulu\"",
  kreator: "@rockys",
  durasi: 66.3,
  ada_vo: true,
  bahasa: "Indonesia",
  file: "ref_rockys-bbq_masa-kehabisan_cewek.mp4",
  struktur: [{ a: 0, b: 7, bagian: "Hook (kelangkaan)", isi: "Dua kali datang…" }],
  vo: [{ a: 0, b: 2.6, t: "Dua kali datang ke sini" }],
  kenapa: ["Kelangkaan"],
  editing: ["Cut cepat"],
  beats: [
    {
      a: 0,
      b: 3,
      hook: true,
      peran: "Hook",
      jenis: "Proses dramatis",
      visual: "Asap",
      kenapa: "Gerakan besar",
      storage_path: "org/thumbs/references/r4/refb_r4_00.jpg",
      sate: { ide: "Kipas bara", action: "Close-up…", lokasi: "pik1-foodcourt", produk: "sate-kambing", area: "Panggangan" },
    },
  ],
  mg: [
    {
      a: 0.5,
      b: 63.4,
      jenis: "Subtitle",
      nama: "Subtitle krem",
      animasi: "Tanpa animasi.",
      font: { asli: "Sans bulat", mirip: ["Poppins Bold", "Montserrat Bold"], warna: ["#FAF8B2", "#282000"] },
      storage_path: "org/thumbs/references/r4/refmg_r4_00.jpg",
      sample_storage_path: "org/thumbs/references/r4/refmg_r4_00_sate.jpg",
      cara_bikin: "Remotion",
    },
    { a: 1, b: 2, jenis: "Teks di belakang orang", nama: "Behind", komponen: "behind_person", beda: ["keluar dengan glitch", 3] },
    { a: 1, b: 2, nama: "Tanpa jenis" },
  ],
});

describe("referenceData", () => {
  it("parses the referensi.json shape with storage paths and cara bikin", () => {
    expect(r4).toMatchObject({ id: "r4", adaVo: true, durasi: 66.3, file: "ref_rockys-bbq_masa-kehabisan_cewek.mp4" });
    expect(r4.beats[0]).toMatchObject({ index: 0, hook: true, thumbPath: "org/thumbs/references/r4/refb_r4_00.jpg", sate: { produk: "sate-kambing" } });
    expect(r4.mg[1]).toMatchObject({ komponen: "behind_person", beda: ["keluar dengan glitch"] });
    expect(r4.mg[0]!.beda).toBeNull(); // older document: no list from the analyzer
    expect(r4.mg[0]).toMatchObject({ cara: "Remotion", samplePath: "org/thumbs/references/r4/refmg_r4_00_sate.jpg", font: { mirip: ["Poppins Bold", "Montserrat Bold"] } });
    expect(r4.mg[2].jenis).toBe("Lainnya");
    expect(r4.tone).toBeNull();
    expect(parseReference("r9", {})).toMatchObject({ judul: "r9", beats: [], mg: [], vo: [], tone: null });
    // Other organizations write the org-specific part as "untuk" instead of Sate Sultan's "sate".
    const other = parseReference("r1", {
      beats: [{ a: 0, b: 8, untuk: { ide: "Talent pegang botol di depan mobil" } }],
      mg: [{ a: 0, b: 8, nama: "Hook", untuk: "Hook pertanyaan skeptis" }],
    });
    expect(other.beats[0].sate).toMatchObject({ ide: "Talent pegang botol di depan mobil", produk: "", action: "" });
    expect(other.mg[0].sate).toBe("Hook pertanyaan skeptis");
    expect(
      parseReference("r4", {
        judul: "Ada tone",
        tone: { at: 2, ugc: "warm practical light", cine: "filmic tungsten", swatches: [{ nama: "Amber", hex: "#C45A2A" }] },
      }).tone,
    ).toMatchObject({ sumber: "r4", at: 2, ugc: "warm practical light", swatches: [{ nama: "Amber", hex: "#C45A2A" }] });
  });

  it("orders motion graphic filters like the step list, with counts", () => {
    expect(motionKinds(r4.mg)).toEqual([
      { jenis: "Subtitle", n: 1 },
      { jenis: "Teks di belakang orang", n: 1 },
      { jenis: "Lainnya", n: 1 },
    ]);
  });

  it("writes the Jadiin standar line like katalog.html mgStd()", () => {
    expect(standardLine(r4, r4.mg[0])).toBe(
      "- Subtitle (dari Rocky's BBQ): Subtitle krem. Tanpa animasi. Font mirip Poppins Bold, warna #FAF8B2 / #282000.",
    );
  });

  it("lists videos in the folder that no reference uses yet", () => {
    expect(unanalyzedFiles(["desktop.ini", "REF_ROCKYS-BBQ_masa-kehabisan_cewek.mp4", "baru.MOV", "catatan.txt"], [r4])).toEqual(["baru.MOV"]);
  });

  it("formats seconds as m:ss", () => {
    expect(fmtT(66.3)).toBe("1:06");
    expect(fmtT(0)).toBe("0:00");
  });
});

describe("loopSeekTo", () => {
  it("snaps back when playhead reaches the segment end", () => {
    expect(loopSeekTo(4.96, [0, 5])).toBe(0);
    expect(loopSeekTo(5, [0, 5])).toBe(0);
    expect(loopSeekTo(2, [0, 5])).toBeNull();
    expect(loopSeekTo(5, null)).toBeNull();
    expect(loopSeekTo(5, [5, 5])).toBeNull();
  });
});

describe("pendingReferences", () => {
  const refs = [parseReference("r1", { judul: "A", file: "ref_a.mp4" })];
  it("merges laptop files and reported files, skipping analysed and cancelled ones", () => {
    const rows = pendingReferences(["baru.mp4", "REF_A.mp4", "catatan.txt"], refs, [
      { file: "baru.mp4", status: "running", error: null },
      { file: "server.mov", status: "queued", error: null },
      { file: "batal.mp4", status: "cancelled", error: null },
      { file: "ref_a.mp4", status: "queued", error: null },
      { file: "gagal.mp4", status: "failed", error: "rusak" },
    ]);
    expect(rows).toEqual([
      { file: "baru.mp4", status: "running", error: null },
      { file: "server.mov", status: "queued", error: null },
      { file: "gagal.mp4", status: "failed", error: "rusak" },
    ]);
  });
  it("marks a laptop file nobody reported yet as new", () => {
    expect(pendingReferences(["x.mp4"], [], [])).toEqual([{ file: "x.mp4", status: "new", error: null }]);
  });
});

describe("review status", () => {
  it("reads draft, treats older documents as approved, and needs a sha256 to analyse again", () => {
    const parse = parseReference;
    expect(parse("r1", { judul: "x", status: "draft" }).status).toBe("draft");
    expect(parse("r1", { judul: "x" }).status).toBe("approved");
    expect(parse("r1", { judul: "x", status: "aneh" }).status).toBe("approved");
    expect(parse("r1", { judul: "x" }).canReanalyze).toBe(false);
    expect(parse("r1", { judul: "x", file_hash: "nope" }).canReanalyze).toBe(false);
    expect(parse("r1", { judul: "x", file_hash: "c".repeat(64) }).canReanalyze).toBe(true);
  });

  it("finds a new analysis of a document's file", () => {
    const parse = parseReference;
    const r = parse("r1", { judul: "x", file: "A.mp4" });
    expect(reanalysisState(r, [])).toBeNull();
    expect(reanalysisState(r, [{ file: "a.mp4", status: "done", error: null }])).toBeNull();
    expect(reanalysisState(r, [{ file: "a.mp4", status: "queued", error: null }])).toEqual({ label: "menganalisa ulang", busy: true, error: null });
    expect(reanalysisState(r, [{ file: "a.mp4", status: "failed", error: "kredit habis" }])).toEqual({
      label: "analisa ulang gagal",
      busy: false,
      error: "kredit habis",
    });
  });
});

describe("claims to check", () => {
  it("reads the claim lines the Agent writes in catatan and keeps the other notes", () => {
    const catatan = [
      "Referensi ini produk babi dari akun lain.",
      'Klaim perlu dicek (29.1 dtk): "Kulit crispy tanpa cuka" — Klaim teknik/hasil, tidak ada di daftar klaim..',
      'Klaim perlu dicek (3 dtk): "Butuh 3 hari" — Klaim durasi proses.',
    ].join("\n");
    expect(parseClaimsAndNotes({ catatan })).toEqual({
      klaim: [
        { detik: 3, teks: "Butuh 3 hari", alasan: "Klaim durasi proses" },
        { detik: 29.1, teks: "Kulit crispy tanpa cuka", alasan: "Klaim teknik/hasil, tidak ada di daftar klaim" },
      ],
      catatan: ["Referensi ini produk babi dari akun lain."],
    });
  });

  it("also reads a structured klaim_perlu_cek, without duplicates", () => {
    const r = parseReference("r1", {
      judul: "x",
      catatan: 'Klaim perlu dicek (5 dtk): "A" — b.',
      klaim_perlu_cek: [{ teks: "A", detik: 5, alasan: "b" }, { teks: "C", detik: 1, alasan: "d" }],
    });
    expect(r.klaim.map((k) => k.teks)).toEqual(["C", "A"]);
    expect(parseReference("r2", { judul: "y" })).toMatchObject({ klaim: [], catatan: [] });
  });
});
