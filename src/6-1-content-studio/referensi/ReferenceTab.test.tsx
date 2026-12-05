import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildLocations, buildMenus } from "../library/libraryData";
import { parseShotJob } from "../shots/shotData";
import { parseReference } from "./referenceData";
import { ReferenceTab } from "./ReferenceTab";

const menus = buildMenus(
  [
    {
      id: "m1",
      external_id: "sate-kambing",
      name: "Sate Kambing",
      aliases: [],
      created_at: "a",
    },
  ],
  [{ menu_id: "m1", field_key: "main", body: "Goat satay", position: 0 }],
  [
    {
      id: "p1",
      menu_id: "m1",
      file_path: "foto/sate.png",
      label: "Sate",
      storage_path: null,
      position: 0,
    },
  ],
);
const locations = buildLocations(
  [{ id: "l1", external_id: "pik1-foodcourt", name: "PIK1", created_at: "a" }],
  [
    {
      id: "f1",
      location_id: "l1",
      file_path: "foto/teras.jpg",
      label: "Teras",
      storage_path: null,
      description: "",
      areas: ["Ruang makan"],
      position: 0,
    },
    {
      id: "f2",
      location_id: "l1",
      file_path: "foto/grill.jpg",
      label: "Grill",
      storage_path: null,
      description: "",
      areas: ["Panggangan"],
      position: 1,
    },
  ],
  [],
);
const ref = parseReference("r4", {
  judul: "Rocky's BBQ — Masa kehabisan",
  durasi: 66,
  ada_vo: true,
  bahasa: "Indonesia",
  file: "ref_r4.mp4",
  struktur: [{ a: 0, b: 7, bagian: "Hook", isi: "Dua kali" }],
  vo: [{ a: 0, b: 2, t: "Dua kali datang" }],
  kenapa: ["Kelangkaan"],
  editing: ["Cut cepat"],
  beats: [
    {
      a: 0,
      b: 3,
      hook: true,
      peran: "Hook",
      jenis: "Proses",
      visual: "Asap tebal",
      kenapa: "Narik mata",
      sate: {
        ide: "Tukang sate kipas bara",
        action: "Close-up fan.",
        lokasi: "pik1-foodcourt",
        produk: "sate-kambing",
        area: "Panggangan",
      },
    },
  ],
  mg: [
    {
      a: 0.5,
      b: 3,
      jenis: "Subtitle",
      nama: "Subtitle krem",
      animasi: "Tanpa animasi.",
      font: { asli: "Sans", mirip: ["Poppins Bold"], warna: ["#FAF8B2"] },
    },
  ],
});

let jobsDoc: Record<string, unknown>;
let jobs: ReturnType<typeof parseShotJob>[] = [];
const styleSaves: Array<{ key: string; body: string }> = [];

vi.mock("../library/useLibraryData", () => ({
  useLibraryData: () => ({
    data: { menus, locations, photos: {} },
    isPending: false,
    error: null,
  }),
}));
let referenceJobs: Array<{
  file: string;
  status: string;
  error: string | null;
}> = [];
let refsShown = [ref];
let refsLoading = false;
const reviewCalls: string[] = [];
vi.mock("./useReferenceData", () => ({
  useReferenceData: () =>
    refsLoading
      ? { data: undefined, isPending: true, error: null }
      : {
          data: { refs: refsShown, images: {} },
          isPending: false,
          error: null,
        },
  useReferenceJobs: () => ({
    data: referenceJobs,
    isPending: false,
    error: null,
  }),
  useReferenceReview: () => ({
    busy: null,
    approve: async (id: string) => void reviewCalls.push("approve:" + id),
    reanalyze: async (id: string) => void reviewCalls.push("reanalyze:" + id),
  }),
}));
vi.mock("../shots/useShotData", () => ({
  useShotData: () => ({
    data: { fields: {}, jobs, stored: {} },
    isPending: false,
    error: null,
  }),
}));
vi.mock("../shots/useShotSave", () => ({
  useShotSave: () => ({
    status: "idle",
    saveJob: (
      _id: string,
      edit: (d: Record<string, unknown>) => {
        doc: Record<string, unknown>;
        result?: unknown;
      },
    ) => {
      const r = edit(jobsDoc);
      jobsDoc = r.doc;
      return Promise.resolve(r.result);
    },
  }),
}));
vi.mock("./ComponentTuner", () => ({
  default: (p: {
    component: { label: string };
    onSave: (t: unknown) => void;
  }) => (
    <div role="dialog" aria-label={`Atur ${p.component.label}`}>
      <button
        type="button"
        onClick={() => p.onSave({ hook: { color: "#FF5500" } })}
      >
        Simpan tes
      </button>
    </div>
  ),
}));
vi.mock("./useStyleData", () => ({
  STYLE_BOXES: [
    { key: "vo", label: "Gaya VO / naskah" },
    { key: "teks", label: "Gaya teks & motion graphic" },
  ],
  useStyleData: () => ({
    data: [
      {
        id: "s1",
        field_key: "vo",
        body: "VO santai",
        position: 0,
        updated_at: "t",
      },
      {
        id: "s2",
        field_key: "teks",
        body: "- Hook kuning",
        position: 1,
        updated_at: "t",
      },
    ],
    isPending: false,
  }),
  useStyleHistory: () => ({
    data: [
      {
        id: "h1",
        field_key: "teks",
        body: "- Caption emas lama",
        replaced_at: "2026-11-20T10:00:00Z",
      },
    ],
  }),
  useStyleSave: () => ({
    saving: false,
    save: (key: string, body: string) => {
      styleSaves.push({ key, body });
      return Promise.resolve("saved");
    },
  }),
}));
vi.mock("../agent/useAgentData", () => ({
  useAgentDevices: () => ({ data: [] }),
}));
vi.mock("@/shared/lib/supabaseClient", () => ({ supabase: {} }));
vi.mock("@/shared/auth/hooks/useOrgBootstrapPending", () => ({
  useOrgBootstrapPending: () => ({ organizationId: "org-1" }),
}));

let referensiFiles = ["baru.MOV"];
let playStatus = 200;

const renderTab = () =>
  render(
    <div className="ck">
      <ReferenceTab headLeft={<h1>Content Studio</h1>} />
    </div>,
  );

const cleanupAndRender = () => {
  cleanup();
  return renderTab();
};

beforeEach(() => {
  jobsDoc = { judul: "Hari 6", shots: [{ id: "P01", judul: "Hook" }] };
  jobs = [parseShotJob("hari-6", jobsDoc)];
  styleSaves.length = 0;
  referensiFiles = ["baru.MOV"];
  referenceJobs = [];
  refsShown = [ref];
  refsLoading = false;
  reviewCalls.length = 0;
  playStatus = 200;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/agent-previews/manifest.json"))
        return new Response(
          JSON.stringify({
            components: [
              {
                key: "hook_pop",
                seconds: 2.5,
                styles: { hook: { size: 16 } },
                texts: [],
                settings: [],
              },
              {
                key: "menu_label",
                seconds: 3,
                styles: { menu: { size: 8 } },
                texts: [],
                settings: [],
              },
            ],
          }),
          { status: 200 },
        );
      if (url.endsWith("/health"))
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      if (url.includes("/referensi/list"))
        return new Response(JSON.stringify({ files: referensiFiles }), {
          status: 200,
        });
      return new Response("ok", { status: playStatus });
    }),
  );
});

describe("ReferenceTab", () => {
  it("does not flash laptop files as belum dianalisa while the saved references are still loading", async () => {
    referensiFiles = ["ref_r4.mp4", "baru.MOV"];
    refsLoading = true;
    renderTab();
    await waitFor(() => expect(screen.getAllByText("memuat…").length).toBe(2));
    // give the Agent's file list time to arrive
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText("ref_r4.mp4")).toBeNull();
    expect(screen.queryByText("belum dianalisa")).toBeNull();

    refsLoading = false;
    cleanupAndRender();
    expect(await screen.findByText("baru.MOV")).toBeTruthy();
    expect(screen.queryByText("ref_r4.mp4")).toBeNull();
    expect(screen.getAllByText("belum dianalisa")).toHaveLength(1);
  });

  it("while a draft is analysed again: badge says menganalisa ulang with a spinner, no Setujui / Analisa ulang", async () => {
    const draft = parseReference("r5", {
      judul: "Draft AI",
      file: "draft.mp4",
      status: "draft",
      file_hash: "a".repeat(64),
    });
    refsShown = [draft];
    referenceJobs = [{ file: "draft.mp4", status: "queued", error: null }];
    renderTab();
    const badge = await screen.findByText("menganalisa ulang");
    expect(badge.querySelector(".spin")).toBeTruthy();
    expect(screen.queryByText("draft")).toBeNull();
    fireEvent.click(screen.getByText("Draft AI"));
    expect(screen.getByRole("status").querySelector(".spin")).toBeTruthy();
    expect(screen.queryByText("Setujui")).toBeNull();
    expect(screen.queryByText("Analisa ulang")).toBeNull();
  });

  it("shows the claims to check above the reference, and a second jumps the video there", async () => {
    const draft = parseReference("r5", {
      judul: "Porkhouse",
      file: "pork.mp4",
      status: "draft",
      catatan:
        'Pakai gaya hook-nya saja.\nKlaim perlu dicek (29.1 dtk): "Kulit crispy tanpa cuka" — Klaim teknik.',
    });
    refsShown = [draft];
    renderTab();
    fireEvent.click(await screen.findByText("Porkhouse"));
    // in the column next to the video, above Struktur
    expect(
      screen.getByText("Klaim perlu dicek (1)").closest(".rcol"),
    ).toBeTruthy();
    expect(screen.getByText('"Kulit crispy tanpa cuka"')).toBeTruthy();
    expect(screen.getByText("Pakai gaya hook-nya saja.")).toBeTruthy();
    fireEvent.click(screen.getByTitle("Putar bagian ini"));
    expect(await screen.findByText(/Muter berulang 0:29/)).toBeTruthy();
  });

  it("offers a quiet Analisa ulang link on an approved reference, asking once before it runs", async () => {
    const approved = parseReference("r1", {
      judul: "Uji klaim AdiOctane",
      file: "a.mp4",
      file_hash: "c".repeat(64),
      durasi: 132,
    });
    refsShown = [approved];
    renderTab();
    fireEvent.click(await screen.findByText("Uji klaim AdiOctane"));
    expect(screen.queryByText("Setujui")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Analisa ulang" }));
    expect(reviewCalls).toEqual([]);
    expect(
      screen.getByText("Ganti hasil ini dengan analisa baru (jadi draft)?"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(screen.getByRole("button", { name: "Analisa ulang" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Analisa ulang" }));
    fireEvent.click(screen.getByRole("button", { name: "Ya, analisa ulang" }));
    await waitFor(() => expect(reviewCalls).toEqual(["reanalyze:r1"]));
  });

  it("has no Analisa ulang link for an approved reference the Agent never reported", async () => {
    refsShown = [parseReference("r1", { judul: "Manual lama", file: "a.mp4" })];
    renderTab();
    fireEvent.click(await screen.findByText("Manual lama"));
    expect(screen.queryByRole("button", { name: "Analisa ulang" })).toBeNull();
  });

  it("marks a draft reference and approves it", async () => {
    const draft = parseReference("r5", {
      judul: "Draft AI",
      file: "draft.mp4",
      status: "draft",
      file_hash: "a".repeat(64),
    });
    refsShown = [ref, draft];
    renderTab();
    expect(await screen.findByText("draft")).toBeTruthy();
    fireEvent.click(screen.getByText("Draft AI"));
    fireEvent.click(screen.getByText("Setujui"));
    await waitFor(() => expect(reviewCalls).toEqual(["approve:r5"]));
    fireEvent.click(screen.getByText("Analisa ulang"));
    await waitFor(() =>
      expect(reviewCalls).toEqual(["approve:r5", "reanalyze:r5"]),
    );
  });

  it("hides the bar of approved references, and shows it while one is analysed again", async () => {
    renderTab();
    fireEvent.click(await screen.findByText("Rocky's BBQ — Masa kehabisan"));
    // approved: no review bar at all
    expect(screen.queryByText("Disetujui.")).toBeNull();
    expect(screen.queryByText("Analisa ulang")).toBeNull();

    const reported = parseReference("r6", {
      judul: "Dilaporkan",
      file: "lapor.mp4",
      file_hash: "b".repeat(64),
    });
    refsShown = [reported];
    referenceJobs = [{ file: "lapor.mp4", status: "running", error: null }];
    cleanupAndRender();
    fireEvent.click(await screen.findByText("Dilaporkan"));
    expect(screen.getByText("Menganalisa ulang")).toBeTruthy();
    expect(screen.queryByText("Analisa ulang")).toBeNull();
  });

  it("shows the analysis status of videos the Agent reported, even ones this laptop does not list", async () => {
    referenceJobs = [
      { file: "baru.MOV", status: "queued", error: null },
      { file: "lain.mp4", status: "failed", error: "durasi lebih dari 90 dtk" },
      { file: "ref_r4.mp4", status: "queued", error: null },
    ];
    renderTab();
    expect(await screen.findByText("baru.MOV")).toBeTruthy();
    expect(screen.getByText("antre analisa")).toBeTruthy();
    expect(screen.getByText("lain.mp4")).toBeTruthy();
    expect(screen.getByText("gagal analisa").getAttribute("title")).toBe(
      "durasi lebih dari 90 dtk",
    );
    expect(screen.queryByText("belum dianalisa")).toBeNull();
  });

  it("plays a reference from the agent and lists a video that is not analysed yet", async () => {
    renderTab();
    expect(await screen.findByText("baru.MOV")).toBeTruthy();
    expect(screen.getByText("belum dianalisa")).toBeTruthy();
    fireEvent.click(screen.getByText("Rocky's BBQ — Masa kehabisan"));
    expect(screen.getByText("Dua kali datang")).toBeTruthy();
    expect(screen.getByText("Kelangkaan")).toBeTruthy();
    expect(screen.getByText("Visual menarik (1)")).toBeTruthy();
    await waitFor(() => {
      const video = document.querySelector("video");
      expect(video?.getAttribute("src")).toContain("127.0.0.1:47331/referensi");
      expect(video?.getAttribute("src")).toContain("org=org-1");
      expect(video?.getAttribute("src")).toContain("key=ref_r4.mp4");
    });
    expect(document.querySelectorAll(".rvph > *")).toHaveLength(0);
  });

  it("says the file is missing when the agent does not have it", async () => {
    playStatus = 404;
    renderTab();
    await screen.findByText(/Laptop/);
    fireEvent.click(screen.getByText("Rocky's BBQ — Masa kehabisan"));
    expect(
      await screen.findByText("File tidak ada di folder referensi"),
    ).toBeTruthy();
    // Only the reference player counts; component previews (.smp / .pv) are separate videos.
    expect(document.querySelector("video:not(.smp):not(.pv)")).toBeNull();
  });

  it("puts a visual into the active Shot List job like katalog.html beatPakai()", async () => {
    renderTab();
    fireEvent.click(screen.getByText("★ Bank Visual"));
    await act(async () => {
      fireEvent.click(screen.getByText("＋ Pakai di Shot List"));
    });
    const shots = jobsDoc.shots as Array<Record<string, unknown>>;
    expect(shots[1]).toMatchObject({
      id: "P02",
      judul: "Hook — Tukang sate kipas bara",
      action: "Close-up fan.",
      menu: "sate-kambing",
      lokasi: "pik1-foodcourt",
      area: "Panggangan",
      fotos: ["foto/sate.png", "foto/grill.jpg"],
      dari: "r4#0",
    });
    expect(screen.getByText("Masuk ke Hari 6 sebagai P02")).toBeTruthy();
  });

  it("says so when there is no active job", () => {
    jobs = [];
    renderTab();
    fireEvent.click(screen.getByText("★ Bank Visual"));
    fireEvent.click(screen.getByText("＋ Pakai di Shot List"));
    expect(
      screen.getAllByText(/Belum ada job aktif di Shot List/).length,
    ).toBeGreaterThan(0);
  });

  it("Gaya baku shows the Motion standar and links to Bank Motion Graphic", () => {
    renderTab();
    expect(screen.getByText("Motion standar")).toBeTruthy();
    expect(screen.getAllByText("belum dipilih")).toHaveLength(2);
    fireEvent.click(screen.getByText("Ganti di Bank Motion Graphic →"));
    expect(screen.getAllByText("pilih satu standar")).toHaveLength(2);
  });

  it("Bank Motion Graphic: Jadiin standar saves the pick per role, and Gaya baku shows it", async () => {
    renderTab();
    fireEvent.click(screen.getByText("★ Bank Motion Graphic"));
    expect(screen.getByText("Subtitle per frasa")).toBeTruthy();
    expect(screen.getByTitle("Mirip 1 motion di referensi")).toBeTruthy();
    expect(screen.getByTitle("Otomatis untuk label nama menu")).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        screen.getByLabelText("Jadikan Subtitle pop standar Subtitle"),
      );
    });
    expect(styleSaves).toEqual([
      { key: "motion", body: '{"subtitle":"subtitle_pop"}' },
    ]);
    expect(
      screen.getAllByText(/Standar Subtitle: Subtitle pop/).length,
    ).toBeGreaterThan(0);
  });

  it("Bank Motion Graphic: Peran and Sumber chips filter the cards", () => {
    renderTab();
    fireEvent.click(screen.getByText("★ Bank Motion Graphic"));
    const peran = screen.getByRole("group", { name: "Filter peran" });
    const sumber = screen.getByLabelText("Filter sumber");
    fireEvent.click(within(peran).getByRole("button", { name: /^Penutup/ }));
    expect(screen.getByText("Tombol WhatsApp")).toBeTruthy();
    expect(screen.queryByText("Hook pop")).toBeNull();
    expect(
      screen.queryByText(/Dari referensi, belum ada komponennya/),
    ).toBeNull();
    fireEvent.change(sumber, { target: { value: "rendercomp" } });
    expect(
      screen.getByText(/Belum ada komponen Penutup dari RenderComp/),
    ).toBeTruthy();
    fireEvent.click(within(peran).getByRole("button", { name: /^Semua/ }));
    fireEvent.change(sumber, { target: { value: "" } });
    expect(screen.getByText("Hook pop")).toBeTruthy();
    expect(
      screen.getByText(/Dari referensi, belum ada komponennya/),
    ).toBeTruthy();
  });

  it("Bank Motion Graphic: Atur saves the tuning with the pick", async () => {
    renderTab();
    fireEvent.click(screen.getByText("★ Bank Motion Graphic"));
    fireEvent.click(screen.getByLabelText("Atur Hook pop + getar"));
    const dialog = await screen.findByRole("dialog", {
      name: "Atur Hook pop + getar",
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Simpan tes"));
    });
    expect(styleSaves).toEqual([
      {
        key: "motion",
        body: '{"hook":"hook_pop","settings":{"hook_pop":{"hook":{"color":"#FF5500"}}}}',
      },
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Bank Motion Graphic: automatic labels can be tuned too (no standard pick)", async () => {
    renderTab();
    fireEvent.click(screen.getByText("★ Bank Motion Graphic"));
    expect(screen.queryByLabelText("Atur Transisi halftone")).toBeNull();
    fireEvent.click(screen.getByLabelText("Atur Label nama menu"));
    const dialog = await screen.findByRole("dialog", {
      name: "Atur Label nama menu",
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByText("Simpan tes"));
    });
    expect(styleSaves).toEqual([
      {
        key: "motion",
        body: '{"settings":{"menu_label":{"hook":{"color":"#FF5500"}}}}',
      },
    ]);
  });

  it("shows a box's older versions and restores one into the editor before saving", async () => {
    renderTab();
    fireEvent.click(screen.getByText("Riwayat (1)"));
    fireEvent.click(screen.getByText("Lihat"));
    expect(screen.getByText("- Caption emas lama")).toBeTruthy();
    fireEvent.click(screen.getByText("Balikin ke versi ini"));
    expect(
      (screen.getByLabelText("Aturan 1") as HTMLTextAreaElement).value,
    ).toBe("Caption emas lama");
    expect(styleSaves).toHaveLength(0);
    await act(async () => {
      fireEvent.click(screen.getByText("Simpan"));
    });
    expect(styleSaves).toEqual([{ key: "teks", body: "- Caption emas lama" }]);
  });
});
