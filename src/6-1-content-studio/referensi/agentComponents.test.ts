import { describe, expect, it } from "vitest";
import {
  AGENT_COMPONENTS,
  bankComponents,
  compareVersion,
  componentFor,
  componentGaps,
  componentTaskTitle,
  motionStatus,
  newestAgentVersion,
  parseMotionPicks,
} from "./agentComponents";

const m = (
  jenis: string,
  nama: string,
  animasi = "",
  extra: { komponen?: string; deskripsi?: string; cara?: string } = {},
) => ({
  jenis,
  nama,
  animasi,
  deskripsi: extra.deskripsi ?? "",
  cara: extra.cara ?? "",
  komponen: extra.komponen,
});

describe("compareVersion", () => {
  it("orders dotted versions numerically", () => {
    expect(compareVersion("0.1.38", "0.1.23")).toBeGreaterThan(0);
    expect(compareVersion("0.1.9", "0.1.10")).toBeLessThan(0);
    expect(compareVersion("0.2", "0.2.0")).toBe(0);
  });
});

describe("componentFor", () => {
  it("maps the three current bank items (Rocky's BBQ) to Agent components", () => {
    expect(
      componentFor(
        m(
          "Subtitle",
          "Subtitle krem + bayangan tegas",
          "Tanpa animasi, langsung ganti tiap frasa (cut).",
        ),
      ),
    ).toBe("subtitle");
    expect(
      componentFor(
        m(
          "Label / judul",
          "Nama menu ketik (typewriter) di kotak kuning",
          "Huruf diketik satu per satu",
        ),
      ),
    ).toBe("judul_ketik");
    expect(
      componentFor(
        m(
          "Transisi",
          "Halftone (titik-titik) memudar ke putih",
          "titik halftone muncul",
        ),
      ),
    ).toBe("halftone");
  });

  it("returns null for kinds the Agent has no component for", () => {
    expect(
      componentFor(
        m("Chat", "Bubble WhatsApp mengetik", "muncul mengetik… lalu pesan"),
      ),
    ).toBeNull();
    expect(
      componentFor(m("Stiker / panah", "Panah ke makanan", "garis digambar")),
    ).toBeNull();
    expect(
      componentFor(m("Transisi", "Whip pan blur", "geser cepat")),
    ).toBeNull();
  });

  it("lets an explicit komponen win, and ignores an unknown one", () => {
    expect(
      componentFor(m("Lainnya", "Tombol chat", "", { komponen: "wa_button" })),
    ).toBe("wa_button");
    expect(
      componentFor(m("Subtitle", "x", "", { komponen: "counter_angka" })),
    ).toBeNull();
  });

  it("picks the hook and subtitle variants from the wording", () => {
    expect(
      componentFor(
        m(
          "Hook",
          "STOP THE HOOK!",
          "Muncul cepat, pop/scale, lalu blur keluar.",
        ),
      ),
    ).toBe("hook_condensed_blur");
    expect(componentFor(m("Hook", "Hook kuning", "Muncul pop."))).toBe(
      "hook_pop_plain",
    );
    expect(componentFor(m("Hook", "Hook getar", "pop lalu getar kecil"))).toBe(
      "hook_pop",
    );
    expect(
      componentFor(
        m("Hook", "HOOK besar", "", {
          deskripsi: "Huruf di belakang kepala kreator.",
        }),
      ),
    ).toBe("behind_person");
    expect(componentFor(m("Subtitle", "Subtitle pop", "tiap frasa pop"))).toBe(
      "subtitle_pop",
    );
  });

  it("reads the Motion standar picks and drops what does not fit the role", () => {
    expect(
      parseMotionPicks(
        '{"hook":"behind_person","subtitle":"subtitle_highlight"}',
      ),
    ).toEqual({ hook: "behind_person", subtitle: "subtitle_highlight" });
    expect(parseMotionPicks('{"hook":"subtitle","subtitle":"panel"}')).toEqual(
      {},
    );
    expect(parseMotionPicks("{oops")).toEqual({});
    expect(parseMotionPicks(undefined)).toEqual({});
  });

  it("spots the highlighted-word subtitle", () => {
    expect(
      componentFor(
        m(
          "Subtitle",
          "Subtitle karaoke",
          "kata yang lagi diucapkan jadi kuning",
        ),
      ),
    ).toBe("subtitle_highlight");
  });
});

describe("motionStatus", () => {
  const wa = m("Lainnya", "Tombol WA", "", { komponen: "wa_button" });
  it("is bisa when the laptop Agent is new enough or unknown", () => {
    expect(motionStatus(wa, "0.1.38").state).toBe("bisa");
    expect(motionStatus(wa, null).state).toBe("bisa");
  });
  it("asks for an update when the laptop Agent is older than the component", () => {
    const s = motionStatus(wa, "0.1.20");
    expect(s.state).toBe("update");
  });
  it("is belum when no component exists", () => {
    expect(motionStatus(m("Chat", "Bubble WA"), "0.1.38").state).toBe("belum");
  });

  const ok = { ok: true };
  const renderOk = {
    ffmpeg: ok,
    ffprobe: ok,
    remotion: ok,
    chromium: ok,
    fonts: ok,
  };
  const behind = m("Teks di belakang orang", "HOOK di belakang kepala");

  it("asks for laptop setup when the Agent is new enough but the matting models are missing", () => {
    const s = motionStatus(behind, [
      {
        version: "0.1.47",
        tools: {
          ...renderOk,
          onnxruntime: ok,
          sam2: { ok: false },
          rvm: { ok: false },
        },
      },
    ]);
    expect(s.state).toBe("setup");
    if (s.state === "setup") expect(s.missing).toEqual(["sam2", "rvm"]);
  });

  it("is bisa when any one laptop has everything", () => {
    const tenantLaptop = {
      version: "0.1.47",
      tools: { ...renderOk, sam2: { ok: false } },
    };
    const ownerLaptop = {
      version: "0.1.47",
      tools: { ...renderOk, onnxruntime: ok, sam2: ok, rvm: ok },
    };
    expect(motionStatus(behind, [tenantLaptop, ownerLaptop]).state).toBe(
      "bisa",
    );
  });

  it("flags missing fonts for ordinary components, and treats an empty report as unknown", () => {
    expect(
      motionStatus(wa, [
        {
          version: "0.1.44",
          tools: { ...renderOk, fonts: { ok: false, detail: "tidak ada" } },
        },
      ]).state,
    ).toBe("setup");
    expect(motionStatus(wa, [{ version: "0.1.44", tools: {} }]).state).toBe(
      "bisa",
    );
    expect(motionStatus(wa, []).state).toBe("bisa");
  });
});

describe("componentGaps", () => {
  it("names a font the Agent does not ship and effects no component has", () => {
    const gaps = componentGaps({
      animasi: "Muncul cepat, ukuran membesar (pop/scale), lalu blur keluar.",
      deskripsi: "'STOP THE' outline tanpa isi, 'HOOK!' kuning tebal.",
      cara: "",
      font: {
        asli: "Script tebal",
        mirip: ["Pacifico"],
        warna: [],
        catatan: "",
      },
    });
    expect(gaps).toEqual([
      "font Pacifico belum ada (Agent pakai Poppins / Instrument Serif / Anton)",
      "efek blur belum ada",
      "teks outline tanpa isi belum ada",
    ]);
  });
  it("leaves out what the nearest component already does", () => {
    const stop = {
      animasi:
        "Muncul cepat menyusul gerakan tangan, membesar (pop/scale), lalu blur keluar.",
      deskripsi: "'STOP THE' outline tanpa isi, 'HOOK!' kuning tebal.",
      cara: "",
      font: {
        asli: "Sans condensed",
        mirip: ["Anton", "Bebas Neue"],
        warna: [],
        catatan: "",
      },
    };
    expect(componentGaps(stop, "hook_condensed_blur")).toEqual([]);
  });

  it("is empty when font and motion match", () => {
    expect(
      componentGaps({
        animasi: "Ganti per frasa, tanpa efek.",
        deskripsi: "",
        cara: "",
        font: {
          asli: "Sans",
          mirip: ["Montserrat", "Poppins"],
          warna: [],
          catatan: "",
        },
      }),
    ).toEqual([]);
  });
});

describe("helpers", () => {
  it("picks the newest laptop version", () => {
    expect(newestAgentVersion(["0.1.30", null, "0.1.38", "0.1.9"])).toBe(
      "0.1.38",
    );
    expect(newestAgentVersion([null, undefined])).toBeNull();
  });
  it("names the task after the motion", () => {
    expect(componentTaskTitle({ nama: "Bubble WhatsApp mengetik" })).toBe(
      "Bikin komponen motion: Bubble WhatsApp mengetik",
    );
  });
});

describe("Bank Motion Graphic filters", () => {
  it("filters by group and source together, and every component has a group", async () => {
    const { AGENT_COMPONENTS, COMPONENT_GROUPS, filterComponents } =
      await import("./agentComponents");
    const groups = new Set(COMPONENT_GROUPS.map((g) => g.group));
    for (const c of AGENT_COMPONENTS)
      expect(groups.has(c.group), c.key).toBe(true);
    expect(filterComponents(AGENT_COMPONENTS, null, null)).toHaveLength(
      AGENT_COMPONENTS.length,
    );
    expect(
      filterComponents(AGENT_COMPONENTS, "hook", null).map((c) => c.key),
    ).toEqual([
      "hook_pop_plain",
      "hook_pop",
      "hook_condensed_blur",
      "behind_person",
    ]);
    expect(
      filterComponents(AGENT_COMPONENTS, "penutup", "bawaan").map((c) => c.key),
    ).toEqual(["wa_button", "lokasi_rise"]);
    expect(filterComponents(AGENT_COMPONENTS, null, "rendercomp")).toEqual([]);
    // Roles you can pick a standard for sit in the group of the same name.
    for (const c of AGENT_COMPONENTS) if (c.role) expect(c.group).toBe(c.role);
  });
});

describe("bankComponents", () => {
  it("hides Hook di belakang orang unless it is the brand's standard", () => {
    const keys = (picks: Record<string, string>) =>
      bankComponents(AGENT_COMPONENTS, picks).map((c) => c.key);
    expect(keys({ hook: "hook_pop" })).not.toContain("behind_person");
    expect(keys({ hook: "behind_person" })).toContain("behind_person");
  });
});
