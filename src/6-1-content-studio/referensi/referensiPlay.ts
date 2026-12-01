/** Reference videos served by the Synckerja Agent on this laptop. The page never picks a folder. */
import { AGENT_PLAY_ORIGIN, probeAgent } from "../footage/localPlay";

export type ReferensiRoot = "checking" | "ready" | "offline" | "pending" | "other-org" | "no-root" | "no-route";
export type ReferensiFileProbe = "ok" | "missing" | "other-org" | "pending" | "offline";

export function referensiPlayUrl(organizationId: string, fileKey: string): string {
  const q = new URLSearchParams({ org: organizationId, key: fileKey });
  return `${AGENT_PLAY_ORIGIN}/referensi?${q}`;
}

export function referensiListUrl(organizationId: string): string {
  const q = new URLSearchParams({ org: organizationId });
  return `${AGENT_PLAY_ORIGIN}/referensi/list?${q}`;
}

export function referensiRootLabel(root: ReferensiRoot): string {
  if (root === "ready") return "Laptop";
  if (root === "pending") return "Agent belum tersambung ke organisasi ini";
  if (root === "other-org") return "Laptop ini bukan untuk organisasi ini";
  if (root === "no-root") return "Folder referensi belum diatur di Agent";
  if (root === "no-route") return "Agent belum bisa memutar referensi";
  if (root === "checking") return "Menyambungkan Agent…";
  return "Agent belum jalan";
}

export function referensiFileError(probe: ReferensiFileProbe): string | null {
  if (probe === "ok") return null;
  if (probe === "missing") return "File tidak ada di folder referensi";
  if (probe === "other-org") return "Laptop ini bukan untuk organisasi ini";
  if (probe === "pending") return "Agent belum tersambung ke organisasi ini";
  return "Agent belum jalan";
}

/**
 * Names of video files directly inside the org referensi folder, or why the folder cannot be read. Files the Agent
 * knows are copies of a video that already has a reference document are left out.
 */
export async function loadReferensiFolder(
  organizationId: string,
): Promise<{ root: "ready"; files: string[] } | { root: Exclude<ReferensiRoot, "checking" | "ready"> }> {
  if (!(await probeAgent())) return { root: "offline" };
  try {
    const response = await fetch(referensiListUrl(organizationId));
    const text = await response.text();
    if (response.status === 200) {
      const body = JSON.parse(text) as { files?: unknown; same_as?: unknown };
      // Agent 0.1.44+: files whose content already has a reference document under another name (a renamed copy).
      const sameAs = body.same_as && typeof body.same_as === "object" ? (body.same_as as Record<string, unknown>) : {};
      const files = Array.isArray(body.files)
        ? body.files.filter((f): f is string => typeof f === "string" && f.length > 0 && typeof sameAs[f] !== "string")
        : [];
      return { root: "ready", files };
    }
    if (response.status === 403) return { root: "other-org" };
    if (response.status === 503) return { root: "pending" };
    if (response.status === 404 && text.includes("no_root")) return { root: "no-root" };
    if (response.status === 404) return { root: "no-route" };
    return { root: "offline" };
  } catch {
    return { root: "offline" };
  }
}

export async function probeReferensi(organizationId: string, fileKey: string): Promise<ReferensiFileProbe> {
  try {
    const response = await fetch(referensiPlayUrl(organizationId, fileKey), { headers: { Range: "bytes=0-0" } });
    void response.body?.cancel();
    if (response.status === 200 || response.status === 206) return "ok";
    if (response.status === 404) return "missing";
    if (response.status === 403) return "other-org";
    if (response.status === 503) return "pending";
    return "offline";
  } catch {
    return "offline";
  }
}
