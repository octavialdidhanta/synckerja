import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  signContentConfirmation,
  verifyContentConfirmation,
  type ContentPreviewStore,
} from "../src/tools/content/contentConfirmation";

const secret = "test-secret-at-least-16";
const identity = { userId: "user-1", organizationId: "org-1" };

function memoryStore() {
  const rows = new Map<string, { identity: typeof identity; tool: string; payload: Record<string, unknown>; expiresAt: string }>();
  const store: ContentPreviewStore = {
    async save(who, tool, payload, expiresAt) {
      const id = crypto.randomUUID();
      rows.set(id, { identity: who, tool, payload, expiresAt });
      return id;
    },
    async load(who, tool, previewId, now) {
      const row = rows.get(previewId);
      if (!row || row.tool !== tool || row.identity.userId !== who.userId || row.identity.organizationId !== who.organizationId) {
        throw new Error("confirmation_invalid");
      }
      if (new Date(row.expiresAt).getTime() <= now.getTime()) throw new Error("confirmation_expired");
      return row.payload;
    },
  };
  return { store, rows };
}

describe("content confirmation with a preview store", () => {
  const bigPayload = {
    input: { title: "Hari 1", sequences: [{ name: "Hook", shots: [{ vo: "x".repeat(20_000) }] }] },
    shotlist: { shots: Array.from({ length: 8 }, (_, i) => ({ id: `S0${i}`, action: "y".repeat(2_000) })) },
  };

  it("keeps the token short and returns the stored payload", async () => {
    const { store, rows } = memoryStore();
    const signed = await signContentConfirmation(secret, identity, "content.briefs.create", bigPayload, new Date(), store);
    expect(signed.confirm_token).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(rows.size).toBe(1);
    const verified = await verifyContentConfirmation(secret, identity, "content.briefs.create", signed.confirm_token, new Date(), store);
    expect(verified.payload).toEqual(bigPayload);
    expect(rows.has(verified.confirmId)).toBe(true);
  });

  it("refuses another tool, user or organization", async () => {
    const { store } = memoryStore();
    const signed = await signContentConfirmation(secret, identity, "content.briefs.create", bigPayload, new Date(), store);
    await expect(
      verifyContentConfirmation(secret, identity, "content.briefs.update", signed.confirm_token, new Date(), store),
    ).rejects.toThrow("confirmation_invalid");
    await expect(
      verifyContentConfirmation(secret, { ...identity, userId: "user-2" }, "content.briefs.create", signed.confirm_token, new Date(), store),
    ).rejects.toThrow("confirmation_invalid");
    await expect(
      verifyContentConfirmation(secret, { ...identity, organizationId: "org-2" }, "content.briefs.create", signed.confirm_token, new Date(), store),
    ).rejects.toThrow("confirmation_invalid");
  });

  it("expires after 15 minutes", async () => {
    const { store } = memoryStore();
    const issued = new Date("2026-11-29T10:00:00Z");
    const signed = await signContentConfirmation(secret, identity, "content.briefs.create", bigPayload, issued, store);
    await expect(
      verifyContentConfirmation(secret, identity, "content.briefs.create", signed.confirm_token, new Date("2026-11-29T10:16:00Z"), store),
    ).rejects.toThrow("confirmation_expired");
  });

  it("still verifies a signed token that only names the stored preview", async () => {
    const { store, rows } = memoryStore();
    const id = crypto.randomUUID();
    const payload = { input: { title: "Hari 1" } };
    rows.set(id, {
      identity,
      tool: "content.briefs.create",
      payload,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const token = await new SignJWT({
      typ: "mcp_content_confirmation",
      tool: "content.briefs.create",
      org: identity.organizationId,
      pid: id,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(identity.userId)
      .setJti(id)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(new TextEncoder().encode(`${secret}:mcp_content_confirmation`));
    const verified = await verifyContentConfirmation(secret, identity, "content.briefs.create", token, new Date(), store);
    expect(verified.payload).toEqual(payload);
    expect(verified.confirmId).toBe(id);
  });

  it("still verifies an older token that carries the payload", async () => {
    const { store } = memoryStore();
    const legacy = await signContentConfirmation(secret, identity, "content.briefs.create", bigPayload);
    const verified = await verifyContentConfirmation(secret, identity, "content.briefs.create", legacy.confirm_token, new Date(), store);
    expect(verified.payload).toEqual(bigPayload);
  });

  it("refuses a short token when no store is available", async () => {
    const { store } = memoryStore();
    const signed = await signContentConfirmation(secret, identity, "content.briefs.create", bigPayload, new Date(), store);
    await expect(
      verifyContentConfirmation(secret, identity, "content.briefs.create", signed.confirm_token),
    ).rejects.toThrow("confirmation_invalid");
  });
});
