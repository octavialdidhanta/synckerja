import { describe, expect, it } from "vitest";
import { MCP_TOOLS } from "../src/mcp/registry";
import { MCP_SERVER_INSTRUCTIONS } from "../src/mcp/instructions";
import { PLAYBOOKS, playbookGetResult } from "../src/tools/playbook/playbookGet";

const toolNames = new Set<string>(MCP_TOOLS.map((t) => t.name));

/** Dotted tool names such as render.jobs.draft or footage.scenes.upsert_batch.preview. */
function mentionedTools(text: string): string[] {
  const hits = text.match(/\b[a-z][a-z_]*(?:\.[a-z][a-z_]*)+\b/g) ?? [];
  return [...new Set(hits)];
}

describe("playbook.get", () => {
  it("serves the video edit playbook with a version", () => {
    const r = playbookGetResult({ task: "video_edit" });
    expect(r.task).toBe("video_edit");
    expect(r.version).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(r.playbook.length).toBeGreaterThan(500);
    expect(r.playbook).toContain("The cine line is grade only");
    expect(r.playbook).toContain("Do not write an @ filename in action");
    expect(r.playbook).toContain("The shot vo is the same sentence as that row's VO cell in the brief");
    expect(r.playbook).not.toContain("cine carries the movie grade");
    expect(r.playbook).toContain("one TALENT block per checked person");
    expect(r.playbook).toContain("A photo ref is the angle of that photo");
    expect(r.playbook).toContain("catalog.talent.list");
    expect(r.playbook).toContain("catalog.talent.photos.view");
    expect(r.playbook).not.toContain("same person in every shot");
    expect(() => playbookGetResult({ task: "nope" })).toThrow("invalid_input");
  });

  it("checks moving scenes on the strip, finds named footage before any folder, and saves a pillar", () => {
    const video = playbookGetResult({ task: "video_edit" }).playbook;
    expect(video).toContain("Before a scene goes into a draft, look at its footage.scenes.strip");
    expect(video).toContain("Never ask for access to a laptop folder just to find footage");
    expect(video).toContain("content.pillars.balance");
    expect(video).toContain("with the content_pillar_id of the chosen concept");
    expect(playbookGetResult({ task: "ad_followup" }).playbook).toContain("content.pillars.balance");
  });

  it("serves the ad follow-up playbook that reads ads, briefs and chats before any concept", () => {
    const r = playbookGetResult({ task: "ad_followup" });
    expect(r.version).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    const order = ["ads.performance.breakdown", "content.briefs.get", "inbox.messages.list", "comments.list", "product_knowledge.list"].map((t) =>
      r.playbook.indexOf(t),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(playbookGetResult({ task: "video_edit" }).playbook).toContain("task ad_followup");
  });

  it("only names tools that exist, so a renamed or removed tool fails here before a tenant sees it", () => {
    for (const [task, p] of Object.entries(PLAYBOOKS)) {
      const unknown = mentionedTools(p.body).filter((n) => !toolNames.has(n));
      expect(unknown, `playbook ${task}`).toEqual([]);
    }
  });

  it("stays organization-neutral: no tenant names, laptop paths or brand-only rules", () => {
    for (const p of Object.values(PLAYBOOKS)) {
      expect(p.body).not.toMatch(/sate sultan|pik ?[12]\b|sate babi|hijab|[A-Z]:\\/i);
    }
  });

  it("is announced to every client in the server instructions", () => {
    expect(MCP_SERVER_INSTRUCTIONS).toContain("playbook.get");
    expect(toolNames.has("playbook.get")).toBe(true);
  });
});
