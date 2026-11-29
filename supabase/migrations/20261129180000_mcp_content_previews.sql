-- MCP content previews: the preview row holds the payload, the confirm token only carries its id.
-- Before this, content.briefs.create.preview put the whole brief and shot list inside the token
-- (30-40 KB), and the client had to send that text back on content.briefs.create.

CREATE TABLE public.mcp_content_previews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  tool text NOT NULL,
  payload jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mcp_content_previews_tool_check CHECK (
    tool IN (
      'content.briefs.create',
      'content.briefs.update',
      'catalog.product.fields.update'
    )
  ),
  CONSTRAINT mcp_content_previews_payload_check CHECK (jsonb_typeof(payload) = 'object')
);

COMMENT ON TABLE public.mcp_content_previews IS
  'Unsaved content write shown to the user. Expires in 15 minutes. The confirm token carries only the id.';

CREATE INDEX mcp_content_previews_org_expires_idx
  ON public.mcp_content_previews (organization_id, expires_at);

ALTER TABLE public.mcp_content_previews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.mcp_content_previews FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.mcp_content_previews TO service_role;
