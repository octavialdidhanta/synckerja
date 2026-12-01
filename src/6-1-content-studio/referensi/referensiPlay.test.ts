import { afterEach, describe, expect, it, vi } from "vitest";
import { loadReferensiFolder, probeReferensi, referensiListUrl, referensiPlayUrl } from "./referensiPlay";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("referensiPlay", () => {
  it("builds the agent urls with the organization and the file key", () => {
    expect(referensiPlayUrl("org-1", "ref_r4.mp4")).toBe("http://127.0.0.1:47331/referensi?org=org-1&key=ref_r4.mp4");
    expect(referensiListUrl("org-1")).toBe("http://127.0.0.1:47331/referensi/list?org=org-1");
  });

  it("lists files when the agent folder is ready", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
        return new Response(JSON.stringify({ files: ["baru.mp4"] }), { status: 200 });
      }),
    );
    await expect(loadReferensiFolder("org-1")).resolves.toEqual({ root: "ready", files: ["baru.mp4"] });
  });

  it("leaves out copies of a video that already has a reference document (Agent same_as)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
        return new Response(
          JSON.stringify({ files: ["referensi adichem1.mp4", "referensi adichem2.mp4", "baru.mp4"], same_as: { "referensi adichem2.mp4": "r1" } }),
          { status: 200 },
        );
      }),
    );
    await expect(loadReferensiFolder("org-1")).resolves.toEqual({ root: "ready", files: ["referensi adichem1.mp4", "baru.mp4"] });
  });

  it("reads no_root when the organization has no referensi folder yet", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/health")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
        return new Response("no_root", { status: 404 });
      }),
    );
    await expect(loadReferensiFolder("org-1")).resolves.toEqual({ root: "no-root" });
  });

  it("reports a missing file separately from an agent that has no referensi route", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 404 })),
    );
    await expect(probeReferensi("org-1", "hilang.mp4")).resolves.toBe("missing");
  });
});
