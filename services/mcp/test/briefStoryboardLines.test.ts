import { describe, expect, it } from "vitest";
import { signContentConfirmation, verifyContentConfirmation } from "../src/tools/content/contentConfirmation";
import {
  briefCreateFromConfirmation,
  createBriefInput,
  fillBriefFromStoryboard,
  joinedVoiceOver,
  storyboardLines,
} from "../src/tools/content/briefsCreate";

const sequences = [
  {
    name: "Hook",
    shots: [
      { timing: "0-3", vo: "Sumsumnya masih nyangkut?" },
      { timing: "3-6", vo: "(suara asli)" },
      { timing: "6-9", vo: "Coba cara ini." },
    ],
  },
];

const brief = {
  title: "Sop Sumsum Uji",
  content_type_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  sequences,
};

describe("voice over copied from the storyboard", () => {
  it("joins every spoken cell, including a marker, when voice_over is omitted", () => {
    const lines = storyboardLines(sequences);
    expect(joinedVoiceOver(lines)).toBe("Sumsumnya masih nyangkut?\n(suara asli)\nCoba cara ini.");
    const filled = fillBriefFromStoryboard(brief, null);
    expect(filled.voiceOverFilled).toBe(true);
    expect(filled.input.voice_over).toBe(joinedVoiceOver(lines));
  });

  it("keeps a voice over the caller already sent", () => {
    const filled = fillBriefFromStoryboard({ ...brief, voice_over: "Naskah sendiri." }, null);
    expect(filled.voiceOverFilled).toBe(false);
    expect(filled.input.voice_over).toBe("Naskah sendiri.");
  });

  it("copies vo and timing by row order, and by an explicit row", () => {
    const filled = fillBriefFromStoryboard(brief, {
      shots: [
        { id: "S01", action: "A", fotos: ["foto/a.jpg"] },
        { id: "S02", action: "B", fotos: ["foto/b.jpg"], row: 2 },
      ],
    });
    expect(filled.shotLinesFilled).toEqual([
      { id: "S01", vo: "Sumsumnya masih nyangkut?", timing: "0-3" },
      { id: "S02", vo: "Coba cara ini.", timing: "6-9" },
    ]);
  });

  it("does not replace vo or timing that was sent", () => {
    const filled = fillBriefFromStoryboard(brief, {
      shots: [{ id: "S01", action: "A", fotos: ["foto/a.jpg"], vo: "Sudah ada.", timing: "1-2" }],
    });
    expect(filled.shotLinesFilled).toEqual([]);
    expect((filled.shotlist?.shots as Array<{ vo: string; timing: string }>)[0]).toMatchObject({
      vo: "Sudah ada.",
      timing: "1-2",
    });
  });

  it("leaves a shot past the storyboard blank and still returns the shot list", () => {
    const filled = fillBriefFromStoryboard(brief, {
      shots: [
        { id: "S01", action: "A", fotos: ["foto/a.jpg"] },
        { id: "S02", action: "B", fotos: ["foto/b.jpg"] },
        { id: "S03", action: "C", fotos: ["foto/c.jpg"] },
        { id: "S04", action: "D", fotos: ["foto/d.jpg"] },
      ],
    });
    const shots = filled.shotlist?.shots as Array<{ id: string; vo?: string; timing?: string }>;
    expect(shots[3]).toEqual({ id: "S04", action: "D", fotos: ["foto/d.jpg"] });
    expect(filled.shotLinesFilled.map((line) => line.id)).toEqual(["S01", "S02", "S03"]);
  });

  it("accepts a joined voice over longer than the client limit when the save is confirmed", async () => {
    const voiceOver = "a".repeat(2001);
    expect(createBriefInput.safeParse({ ...brief, voice_over: voiceOver }).success).toBe(false);
    const secret = "storyboard-lines";
    const identity = { userId: "user-1", organizationId: "org-1" };
    const signed = await signContentConfirmation(secret, identity, "content.briefs.create", {
      input: { ...brief, voice_over: voiceOver },
      shotlist: null,
    });
    const verified = await verifyContentConfirmation(secret, identity, "content.briefs.create", signed.confirm_token);
    expect(briefCreateFromConfirmation(verified.payload).input.voice_over).toBe(voiceOver);
  });
});
