import { SignJWT, jwtVerify } from "jose";

/**
 * Preview → confirm for a content brief edit.
 * With a preview store, the payload stays server-side and confirm_token is that row's id.
 * A signed token from before this change still verifies until it expires. Without a store the token
 * carries the payload itself. Inventory tokens are a different type.
 */

export const CONTENT_CONFIRMATION_TTL_SECONDS = 15 * 60;
const CONFIRMATION_TYPE = "mcp_content_confirmation";
const PREVIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ContentConfirmableTool = "content.briefs.update" | "content.briefs.create" | "catalog.product.fields.update";

export type ContentConfirmationIdentity = { userId: string; organizationId: string };

export type SignedContentConfirmation = { confirm_token: string; expires_at: string };

export type VerifiedContentConfirmation = { confirmId: string; payload: Record<string, unknown> };

/** Server-side home of an unsaved preview. load throws confirmation_invalid or confirmation_expired. */
export type ContentPreviewStore = {
  save(
    identity: ContentConfirmationIdentity,
    tool: ContentConfirmableTool,
    payload: Record<string, unknown>,
    expiresAt: string,
  ): Promise<string>;
  load(
    identity: ContentConfirmationIdentity,
    tool: ContentConfirmableTool,
    previewId: string,
    now: Date,
  ): Promise<Record<string, unknown>>;
};

function signingKey(secret: string): Uint8Array {
  return new TextEncoder().encode(`${secret}:${CONFIRMATION_TYPE}`);
}

export async function signContentConfirmation(
  secret: string,
  identity: ContentConfirmationIdentity,
  tool: ContentConfirmableTool,
  payload: Record<string, unknown>,
  now: Date = new Date(),
  store?: ContentPreviewStore,
): Promise<SignedContentConfirmation> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const expiresAt = issuedAt + CONTENT_CONFIRMATION_TTL_SECONDS;
  const expiresIso = new Date(expiresAt * 1000).toISOString();
  if (store) {
    const previewId = await store.save(identity, tool, payload, expiresIso);
    if (!PREVIEW_ID.test(previewId)) throw new Error("preview_store_failed");
    return { confirm_token: previewId, expires_at: expiresIso };
  }
  const claims = { typ: CONFIRMATION_TYPE, tool, org: identity.organizationId, input: payload };
  const jti = crypto.randomUUID();
  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(identity.userId)
    .setJti(jti)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(signingKey(secret));
  return { confirm_token: token, expires_at: expiresIso };
}

/** Throws confirmation_invalid / confirmation_expired. A token for another tool, user, or org never verifies. */
export async function verifyContentConfirmation(
  secret: string,
  identity: ContentConfirmationIdentity,
  tool: ContentConfirmableTool,
  token: string,
  now: Date = new Date(),
  store?: ContentPreviewStore,
): Promise<VerifiedContentConfirmation> {
  const presented = token.trim();
  if (PREVIEW_ID.test(presented)) {
    if (!store) throw new Error("confirmation_invalid");
    const stored = await store.load(identity, tool, presented, now);
    return { confirmId: presented, payload: stored };
  }
  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, signingKey(secret), {
      algorithms: ["HS256"],
      currentDate: now,
    });
    payload = verified.payload as Record<string, unknown>;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "ERR_JWT_EXPIRED") throw new Error("confirmation_expired");
    throw new Error("confirmation_invalid");
  }
  if (
    payload.typ !== CONFIRMATION_TYPE
    || payload.tool !== tool
    || payload.sub !== identity.userId
    || payload.org !== identity.organizationId
    || typeof payload.jti !== "string"
  ) {
    throw new Error("confirmation_invalid");
  }
  if (payload.input && typeof payload.input === "object") {
    return { confirmId: payload.jti, payload: payload.input as Record<string, unknown> };
  }
  if (typeof payload.pid === "string" && payload.pid === payload.jti && PREVIEW_ID.test(payload.pid) && store) {
    const stored = await store.load(identity, tool, payload.pid, now);
    return { confirmId: payload.jti, payload: stored };
  }
  throw new Error("confirmation_invalid");
}
