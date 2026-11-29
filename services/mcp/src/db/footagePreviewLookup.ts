import type { SupabaseClient } from "@supabase/supabase-js";
import type { FootagePreviewLookup } from "../tools/footage/confirmation";

/** Owner, tool, and expiry of one footage preview. The payload stays unread. */
export function supabaseFootagePreviewLookup(admin: SupabaseClient): FootagePreviewLookup {
  return async (previewId) => {
    const { data, error } = await admin
      .from("mcp_footage_previews")
      .select("user_id, organization_id, tool, expires_at")
      .eq("id", previewId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      userId: String(data.user_id),
      organizationId: String(data.organization_id),
      tool: String(data.tool),
      expiresAt: String(data.expires_at),
    };
  };
}
