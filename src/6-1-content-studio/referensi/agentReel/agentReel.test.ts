import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("AgentReel copy", () => {
  it("is the Agent's file unchanged (re-copy with scripts/sync-agent-reel.sh)", () => {
    const dir = path.resolve(__dirname);
    const text = readFileSync(path.join(dir, "AgentReel.tsx"), "utf8");
    const marker = "guards the copy against edits.\n */\n";
    const body = text.slice(text.indexOf(marker) + marker.length);
    const { sha256 } = JSON.parse(
      readFileSync(path.join(dir, "source.json"), "utf8"),
    ) as { sha256: string };
    expect(createHash("sha256").update(body).digest("hex")).toBe(sha256);
  });
});
