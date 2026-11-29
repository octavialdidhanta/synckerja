import { describe, expect, it } from "vitest";
import { buildLocations, buildMenus } from "@/6-1-content-studio/library/libraryData";
import { parseShotJob } from "@/6-1-content-studio/shots/shotData";
import type { Tone } from "@/6-1-content-studio/referensi/tone";
import { buildShotStillPrompt, buildShotVideoPrompt, motionAction, shotForPlanRow, stillAction, stillRefs } from "@/6-1-dashboard/lib/shotStillPhoto";

const tone: Tone = {
  sumber: "r4",
  at: 1,
  ugc: "warm practical light",
  cine: "dark low-key near a kitchen, warm practical lamps, amber highlights",
  jaga: "Keep the broth pale.",
  aksen: "",
  swatches: [],
  measured: false,
};

describe("stillAction", () => {
  it("drops a dolly and keeps the close-up of the bowl", () => {
    expect(stillAction("Close-up of the bowl on the blue table. The camera dollies in.")).toBe(
      "Close-up of the bowl on the blue table.",
    );
  });

  it("keeps a hands-only sentence and the first sentence when every line is a move", () => {
    expect(stillAction("Close-up: only the hands are visible. He lifts the bone.")).toBe(
      "Close-up: only the hands are visible. He lifts the bone.",
    );
    expect(stillAction("The camera dollies in. A pan across the table.")).toBe("The camera dollies in.");
  });
});

describe("shot still prompt", () => {
  const menus = buildMenus(
    [{ id: "m1", external_id: "sup-sumsum", name: "Sup Sumsum", aliases: [], created_at: "a" }],
    [],
    [{ id: "p1", menu_id: "m1", file_path: "foto/sup.jpg", label: "Sup", storage_path: "org/photos/p1.jpg", ref: null, position: 0 }],
  );
  const locations = buildLocations(
    [{ id: "l1", external_id: "teras", name: "Teras", created_at: "a" }],
    [
      { id: "f1", location_id: "l1", file_path: "foto/teras.jpg", label: "Meja", storage_path: null, ref: null, description: "", areas: ["Ruang makan"], position: 0 },
      { id: "f2", location_id: "l1", file_path: "foto/grill.jpg", label: "Grill", storage_path: null, ref: null, description: "", areas: ["Panggangan"], position: 1 },
    ],
    [],
  );
  const job = parseShotJob("plan-1", {
    judul: "Sumsum",
    lokasi: "teras",
    rekam: "cinematic",
    shots: [
      {
        id: "P01",
        action: "Close-up of the bowl. The camera dollies in.",
        menu: ["sup-sumsum"],
        lokasi: "teras",
        area: "Panggangan",
        fotos: ["foto/sup.jpg", "foto/teras.jpg", "foto/grill.jpg", "foto/talent/face.jpg"],
        vo: "Sumsumnya susah keluar?",
      },
    ],
  });

  it("keeps one location photo and writes grade without Follow LOOK first", () => {
    const refs = stillRefs(job.shots[0]!, job, menus, locations, [
      {
        id: "t1",
        externalId: "budi",
        nama: "Budi",
        fotos: [{ id: "a", file: "foto/talent/face.jpg", label: "Budi", storagePath: null, ref: "the man on the left", position: 0 }],
      },
    ]);
    expect(refs.filter((photo) => photo.tp === "Lokasi").map((photo) => photo.file)).toEqual(["foto/grill.jpg"]);
    expect(refs.some((photo) => photo.file === "foto/sup.jpg")).toBe(true);
    const prompt = buildShotStillPrompt({
      still: stillAction(job.shots[0]!.action),
      voice: job.shots[0]!.vo,
      capture: "cinematic",
      tone,
      refs,
    });
    expect(prompt).toContain("Close-up of the bowl.");
    expect(prompt).not.toContain("dollies");
    expect(prompt).toContain("Food color follows the attached product photos.");
    expect(prompt).toContain("The place and the light follow the attached location photo.");
    expect(prompt).toContain("amber highlights");
    expect(prompt).not.toContain("dark low-key");
    expect(prompt).toContain("Keep the broth pale.");
    expect(prompt).toContain("the man on the left");
    expect(prompt).toContain("never draw these words");
    expect(prompt).not.toContain("Follow LOOK first");
    expect(shotForPlanRow([job], "plan-1", 0)?.shot.id).toBe("P01");
    expect(shotForPlanRow([job], "other-plan", 0)).toBeNull();
  });
});

describe("shot video prompt", () => {
  it("keeps the dolly as camera motion and the close-up as framing", () => {
    const action = "Close-up of the bowl on the blue table. The camera dollies in.";
    expect(motionAction(action)).toBe("The camera dollies in.");
    expect(stillAction(action)).toBe("Close-up of the bowl on the blue table.");
    const prompt = buildShotVideoPrompt({
      motion: motionAction(action),
      voice: "Sumsumnya susah keluar?",
      hasEndImage: true,
    });
    expect(prompt).toContain("The camera dollies in.");
    expect(prompt).toContain("Do not change the food color, the place, the light, or the grade.");
    expect(prompt).toContain("Speak this line, and do not draw the words: Sumsumnya susah keluar?");
    expect(prompt).toContain("End on the second photograph.");
    expect(prompt).not.toContain("Follow LOOK first");
    expect(prompt).not.toContain("iPhone 17");
    expect(prompt).not.toContain("Close-up of the bowl");
  });

  it("holds the camera when the action has no move", () => {
    expect(motionAction("Close-up of the bowl.")).toBe("The camera holds.");
  });
});
