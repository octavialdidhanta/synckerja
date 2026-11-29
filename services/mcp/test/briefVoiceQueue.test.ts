import { describe, expect, it } from "vitest";
import type { ContentBriefDetail } from "../src/db/contentBriefs";
import {
  BRIEF_CREATE_PREVIEW_NEXT_STEP,
  BRIEF_CREATE_SAVED_NEXT_STEP,
  briefCreateConfirmRequest,
  briefCreateSavedNextStep,
  createBriefToolInput,
} from "../src/tools/content/briefsCreate";
import { queueBriefVoiceAfterCreate } from "../src/tools/content/briefsVoiceGenerate";
import { VIDEO_EDIT_PLAYBOOK, VIDEO_EDIT_PLAYBOOK_VERSION } from "../src/tools/playbook/videoEdit";

const ctx = { userId: "user-1", organizationId: "org-1" } as never;
const planId = "8c5e1b2e-5d7a-4a43-9c55-6a0f8e7a1b20";

function brief(vo: string): ContentBriefDetail {
  return {
    id: planId,
    storyboard: { sequences: [{ name: "Hook", shots: [{ vo }] }] },
  } as ContentBriefDetail;
}

describe("content.briefs.create generate_voice", () => {
  it("accepts the flag with the token and refuses a brief field beside it", () => {
    expect(createBriefToolInput.safeParse({ confirm_token: "t", generate_voice: true }).success).toBe(true);
    expect(briefCreateConfirmRequest({ confirm_token: "t", generate_voice: true })).toEqual({
      confirmToken: "t",
      generateVoice: true,
    });
    expect(briefCreateConfirmRequest({ confirm_token: "t" })?.generateVoice).toBe(false);
    expect(() => briefCreateConfirmRequest({ confirm_token: "t", title: "Hari 1" } as never)).toThrow("invalid_input");
  });

  it("returns queued before the voice batch finishes and starts all_rows once", async () => {
    let release!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const run = (() => pending) as never;
    const calls: unknown[] = [];
    const wrapped = ((...args: unknown[]) => {
      calls.push(args[1]);
      return run();
    }) as never;
    const status = await queueBriefVoiceAfterCreate(ctx, planId, async () => brief("Halo"), async () => {
      throw new Error("should not clip yet");
    }, wrapped);
    expect(status).toBe("queued");
    expect(calls).toEqual([{ plan_id: planId, all_rows: true }]);
    release({ plan_id: planId, clips: [], failed: [], skipped: [], how_to_read: "" });
    await pending;
  });

  it("skips when no row has words to speak", async () => {
    const calls: unknown[] = [];
    const status = await queueBriefVoiceAfterCreate(ctx, planId, async () => brief("(suara asli)"), async () => {
      throw new Error("should not generate");
    }, ((...args: unknown[]) => {
      calls.push(args[1]);
      return Promise.resolve({});
    }) as never);
    expect(status).toBe("skipped");
    expect(calls).toEqual([]);
  });

  it("keeps the old next step when voice is not requested", () => {
    expect(briefCreateSavedNextStep(null)).toBe(BRIEF_CREATE_SAVED_NEXT_STEP);
    expect(BRIEF_CREATE_SAVED_NEXT_STEP).toContain("content.briefs.voice.generate");
    expect(briefCreateSavedNextStep("queued")).not.toContain("Generate the voice over now");
    expect(BRIEF_CREATE_PREVIEW_NEXT_STEP).toContain("generate_voice true");
    expect(BRIEF_CREATE_PREVIEW_NEXT_STEP).toContain("Do not also call content.briefs.voice.generate");
  });

  it("tells a new video to start voice from the save, and an existing video to generate after its own yes", () => {
    expect(VIDEO_EDIT_PLAYBOOK_VERSION).toBe("2026-11-29.6");
    expect(VIDEO_EDIT_PLAYBOOK).toContain("generate_voice true");
    expect(VIDEO_EDIT_PLAYBOOK).toContain("do not also call content.briefs.voice.generate");
    expect(VIDEO_EDIT_PLAYBOOK).toContain("content.briefs.update.preview and catalog.shotlist.upsert.preview");
    expect(VIDEO_EDIT_PLAYBOOK).toContain("Then generate the voice over rows (content.briefs.voice.generate all_rows)");
  });
});
