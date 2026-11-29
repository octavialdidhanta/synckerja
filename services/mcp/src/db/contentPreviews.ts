import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContentPreviewStore } from "../tools/content/contentConfirmation";

/** Old preview rows are cleaned on write; a row is only read back by its id, owner and tool. */
export function supabaseContentPreviewStore(admin: SupabaseClient): ContentPreviewStore {
  return {
    async save(identity, tool, payload, expiresAt) {
      const { data, error } = await admin
        .from("mcp_content_previews")
        .insert({
          organization_id: identity.organizationId,
          user_id: identity.userId,
          tool,
          payload,
          expires_at: expiresAt,
        })
        .select("id")
        .single();
      if (error || !data?.id) throw new Error("preview_store_failed");
      // Best effort: drop this organization's expired previews.
      void admin
        .from("mcp_content_previews")
        .delete()
        .eq("organization_id", identity.organizationId)
        .lt("expires_at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
        .then(() => undefined, () => undefined);
      return String(data.id);
    },
    async load(identity, tool, previewId, now) {
      const { data, error } = await admin
        .from("mcp_content_previews")
        .select("payload, expires_at")
        .eq("id", previewId)
        .eq("organization_id", identity.organizationId)
        .eq("user_id", identity.userId)
        .eq("tool", tool)
        .maybeSingle();
      if (error || !data) throw new Error("confirmation_invalid");
      if (new Date(String(data.expires_at)).getTime() <= now.getTime()) throw new Error("confirmation_expired");
      const payload = data.payload;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("confirmation_invalid");
      return payload as Record<string, unknown>;
    },
  };
}
