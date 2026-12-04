import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  extractAgentToken,
  isUuid,
  mapRpcError,
  parseAuthRow,
  parseFileKeys,
  parseHeartbeat,
  parseMediaDone,
  parseReferenceMediaDone,
  parseReferenceFinish,
  parseReferenceRegister,
  parseStripDone,
  routePath,
  sha256Hex,
  AGENT_MIN_VERSION,
  versionOlderThan,
  MODELS_BUCKET,
  MODELS_PREFIX,
  modelPublishers,
  parseModelPublish,
  type ModelFile,
} from "./logic.ts";
import { AgentReleaseError, latestAgentRelease } from "../_shared/agentRelease.ts";

/**
 * API for the Synckerja Agent (laptop program). Spec: github.com/octavialdidhanta/synckerja-agent SPEC.md.
 *
 * Auth: Authorization: Bearer sk_agent_<prefix>_<secret> (created in Office → Settings → Agent).
 * The organization always comes from the token, never from the request.
 * Server-to-server only: requests carrying a browser Origin are refused.
 *
 *   GET  /v1/whoami      → organization, scopes, token expiry
 *   POST /v1/heartbeat   → { device_name, agent_version, platform, tools, last_error } + X-Agent-Device: <uuid>
 *   GET  /v1/release     → { version, zip_url } latest Agent release; zip_url is GitHub's pre-signed link (minutes)
 *   GET  /v1/models      → { manifest | null, urls, can_publish } person-matte models (SAM 2 + RVM), signed part URLs (1 h)
 *   POST /v1/models/publish-start { files: [{ name, size, sha256 }] } → signed upload URLs per part (AGENT_MODEL_PUBLISHERS only)
 *   POST /v1/models/publish-done  { files }   → checks every part's size, then writes the manifest
 *   Work routes answer 426 update_required when X-Agent-Version is below AGENT_MIN_VERSION.
 *   The floor is 0.0.0 until a self-updating release is installed, so current laptops are not rejected.
 *
 * Footage (scope "catalog"), step 3: the Agent adds inbox clips, and moves a hidden clip out of the watched folder.
 *   POST /v1/footage/check         { file_keys }                    → which already exist
 *   POST /v1/footage/register      { clip }  (footage.clips.create)  → asset_id + scene ids
 *   POST /v1/footage/media-upload  { asset_id }                      → signed upload URLs (preview + thumbs)
 *   POST /v1/footage/media-done    { asset_id, preview, scene_ids }  → link the uploaded files
 *   POST /v1/footage/strip-todo    { limit }                         → next clips whose scenes need a strip + upload URLs
 *   POST /v1/footage/strip-done    { asset_id, done, failed }        → link the uploaded strips (layout) / note failures
 *
 * AI tags (scope "catalog"), step 4: only clips still "belum" (never a person's tags).
 *   GET  /v1/catalog/context       tag defs, scene kinds, menus, locations, bans, tagged examples, open shotlists,
 *                                  products (Produk tab names), location_photos (Lokasi tab photos + descriptions)
 *   GET  /v1/footage/untagged      clips waiting for AI tags
 *   POST /v1/footage/tags          { asset_id, tags, shot_match? }   → saved as "perlu dicek"; shot_match
 *                                  { external_id, shot_id, confidence, reason } links the clip to an open shot
 *
 * Reference images (scope "catalog"): pictures a reference document names as "_thumbs/<file>.jpg" on the laptop.
 *   POST /v1/references/media-todo { limit, skip? }               → references with images not in storage + upload URLs
 *   POST /v1/references/media-done { external_id, files }         → write the storage paths of the uploaded files
 *
 * Inbox → bank (scope "catalog"), step 5: only after the video using the clip is final.
 *   GET  /v1/footage/movable       inbox clips whose content is final
 *   POST /v1/footage/moved         { asset_id, new_file_key }        → after the laptop moved the file
 *   GET  /v1/footage/file-tasks    hide / restore / purge for laptop files
 *   POST /v1/footage/file-task     { asset_id, result, hold_key? }   → after the file moved or was missing
 *
 * Render queue (scope "render"), step 6. claim_token proves the Agent still owns the job.
 *   POST /v1/jobs/claim                                              → oldest queued job (or a stale one), or null
 *   POST /v1/jobs/<id>/progress     { claim_token, progress, stage, log } → { continue } (false = cancelled)
 *   POST /v1/jobs/<id>/upload-start { claim_token, file_name, size_bytes } → one-time upload URL for the plan
 *   POST /v1/jobs/<id>/stills-upload { claim_token }                 → signed upload URL for the still-preview sheet
 *   POST /v1/jobs/<id>/vo-clips      { claim_token }                 → newest VO clip per row of the job's plan (download URLs)
 *   POST /v1/jobs/<id>/usage        { claim_token, shots: [{ file_key, in, out }] } → footage usage for the plan
 *   POST /v1/jobs/<id>/finish       { claim_token, ok, result, error, log, final? }  final: do not retry
 * Late upload: a finished render skipped because the brief was not approved goes up once it is approved,
 * from the laptop (X-Agent-Device) that rendered it, without rendering again.
 *   GET  /v1/jobs/late-uploads                                       → [{ job_id, title, plan_id, output_file }]
 *   POST /v1/jobs/<id>/late-upload-start  { file_name, size_bytes, missing? } → { late_claim, upload } (upload null + reason)
 *        missing: true records that the laptop lost the file; nothing is uploaded and the job is not listed again.
 *   POST /v1/jobs/<id>/late-upload-finish { late_claim, ok, version_no?, error?, final? }
 *
 * Reference analysis (scope "catalog"):
 *   POST /v1/references/register              { files: [{ file, hash, size }] } → state per file (queued / analyzed / …)
 *   POST /v1/references/jobs/claim            → { job: { id, claim_token, spec }, context: { organization, products, locations, claims } }
 *   POST /v1/references/jobs/<id>/progress    { claim_token, progress, stage } → { continue }
 *   POST /v1/references/jobs/<id>/finish      { claim_token, ok, document?, usage?, error?, final? } → saved as draft r<n>
 */

const MCP_PUBLIC_URL = (Deno.env.get("MCP_PUBLIC_URL") ?? "https://mcp.synckerja.com").replace(/\/+$/, "");
const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;

const BUCKET = "catalog-media";

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function fail(status: number, code: string, message: string): Response {
  return json({ ok: false, code, message }, status);
}

type PlanUploadStart =
  | { upload: Record<string, unknown>; reason?: undefined }
  | { upload: null; reason: string };

/** One-time upload URL for a new version on a content plan, in the name of the person who confirmed the render. */
async function startPlanUpload(input: {
  planId: string;
  userId: string;
  organizationId: string;
  fileName: string;
  size: number;
}): Promise<PlanUploadStart> {
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/content-plan-media-upload`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      action: "start",
      plan_id: input.planId,
      file_name: input.fileName,
      mime_type: "video/mp4",
      size_bytes: input.size,
      organization_id: input.organizationId,
      mcp_user_id: input.userId,
      internal_secret: Deno.env.get("SCHEDULED_POSTS_INTERNAL_SECRET") ?? "",
    }),
  });
  const up = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof up.ticket !== "string") {
    return { upload: null, reason: typeof up.error === "string" ? up.error : `upload_start_${res.status}` };
  }
  return {
    upload: {
      upload_url: `${MCP_PUBLIC_URL}/uploads/${up.ticket}`,
      chunk_bytes: UPLOAD_CHUNK_BYTES,
      version_no: up.version_no,
      folder_url: up.folder_url,
      expires_at: up.expires_at,
    },
  };
}

Deno.serve(async (req) => {
  if (req.headers.get("Origin")) {
    return fail(403, "browser_request_rejected", "agent-api hanya untuk program Agent, bukan browser.");
  }

  const token = extractAgentToken(req.headers.get("Authorization"));
  if (!token) return fail(401, "unauthorized", "Token Agent tidak ada atau formatnya salah.");

  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const { data: authRow, error: authError } = await admin.rpc("agent_auth", { p_token_hash: await sha256Hex(token) });
  if (authError) {
    console.error("agent_auth failed", authError.message);
    return fail(500, "internal_error", "Gagal cek token.");
  }
  const ctx = parseAuthRow(authRow);
  if (!ctx) return fail(401, "unauthorized", "Token Agent tidak dikenali, dicabut, atau kadaluarsa.");

  const path = routePath(new URL(req.url).pathname);

  try {
    if (req.method === "GET" && path === "/v1/whoami") {
      const { data: org } = await admin.from("organizations").select("name").eq("id", ctx.organizationId).maybeSingle();
      return json({
        ok: true,
        organization_id: ctx.organizationId,
        organization_name: (org as { name?: string } | null)?.name ?? null,
        scopes: ctx.scopes,
        expires_at: ctx.expiresAt,
      });
    }

    // Tray "Cek versi baru": the laptop only has its org token, never a GitHub token.
    if (req.method === "GET" && path === "/v1/release") {
      try {
        const r = await latestAgentRelease(Deno.env.get("AGENT_RELEASE_GITHUB_TOKEN") ?? "", ["zip"]);
        return json({ ok: true, version: r.version, published_at: r.publishedAt, zip_url: r.zipUrl });
      } catch (e) {
        if (e instanceof AgentReleaseError) {
          console.error("agent release", e.code, e.message);
          return fail(e.code === "not_configured" ? 503 : 502, e.code, e.message);
        }
        throw e;
      }
    }

    // Person-matte models (teks di belakang orang): download for every laptop, publish only from an owner laptop.
    if (req.method === "GET" && path === "/v1/models") {
      const canPublish = modelPublishers(Deno.env.get("AGENT_MODEL_PUBLISHERS")).has(ctx.organizationId.toLowerCase());
      const { data: blob } = await admin.storage.from(MODELS_BUCKET).download(`${MODELS_PREFIX}/manifest.json`);
      if (!blob) return json({ ok: true, manifest: null, can_publish: canPublish });
      const manifest = JSON.parse(await blob.text()) as { version: string; files: ModelFile[] };
      const paths = manifest.files.flatMap((f) => f.parts.map((p) => p.path));
      const { data: signed, error: sErr } = await admin.storage.from(MODELS_BUCKET).createSignedUrls(paths, 3600);
      if (sErr || !signed) {
        console.error("models sign", sErr?.message);
        return fail(500, "internal_error", "Gagal siapkan unduhan model.");
      }
      const urls: Record<string, string> = {};
      for (const s of signed) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
      return json({ ok: true, manifest, urls, can_publish: canPublish });
    }

    if (req.method === "POST" && (path === "/v1/models/publish-start" || path === "/v1/models/publish-done")) {
      if (!modelPublishers(Deno.env.get("AGENT_MODEL_PUBLISHERS")).has(ctx.organizationId.toLowerCase())) {
        return fail(403, "forbidden", "Organisasi ini tidak boleh menerbitkan model.");
      }
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return fail(400, "invalid_json", "Body harus JSON.");
      }
      const files = parseModelPublish(body);
      if (!files) return fail(400, "invalid_input", "files harus berisi kelima file model dengan size dan sha256.");

      if (path === "/v1/models/publish-start") {
        const uploads: Array<{ path: string; size: number; upload_url: string }> = [];
        for (const f of files) {
          for (const p of f.parts) {
            const { data: up, error: uErr } = await admin.storage.from(MODELS_BUCKET).createSignedUploadUrl(p.path, { upsert: true });
            if (uErr || !up) {
              console.error("models upload sign", uErr?.message);
              return fail(500, "internal_error", "Gagal siapkan unggahan model.");
            }
            uploads.push({ path: p.path, size: p.size, upload_url: up.signedUrl });
          }
        }
        return json({ ok: true, uploads });
      }

      // publish-done: every part must be in storage with its size before the manifest makes it visible.
      for (const f of files) {
        const dir = f.name.includes("/") ? `${MODELS_PREFIX}/${f.name.slice(0, f.name.lastIndexOf("/"))}` : MODELS_PREFIX;
        const { data: listed, error: lErr } = await admin.storage.from(MODELS_BUCKET).list(dir, { limit: 1000 });
        if (lErr) return fail(500, "internal_error", "Gagal cek unggahan model.");
        const sizes = new Map((listed ?? []).map((o) => [`${dir}/${o.name}`, Number((o.metadata as { size?: number } | null)?.size ?? -1)]));
        const bad = f.parts.find((p) => sizes.get(p.path) !== p.size);
        if (bad) return fail(409, "incomplete_upload", `Bagian ${bad.path} belum lengkap.`);
      }
      const manifest = { version: MODELS_PREFIX, published_at: new Date().toISOString(), files };
      const { error: mErr } = await admin.storage
        .from(MODELS_BUCKET)
        .upload(`${MODELS_PREFIX}/manifest.json`, new Blob([JSON.stringify(manifest)], { type: "application/json" }), { upsert: true });
      if (mErr) return fail(500, "internal_error", "Gagal simpan manifest model.");
      return json({ ok: true, manifest });
    }

    if (req.method === "POST" && path === "/v1/heartbeat") {
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return fail(400, "invalid_json", "Body harus JSON.");
      }
      const parsed = parseHeartbeat(body, req.headers.get("X-Agent-Device"));
      if (!parsed.ok) return fail(400, "invalid_input", parsed.error);
      const h = parsed.value;
      const outdated = versionOlderThan(h.agentVersion, AGENT_MIN_VERSION);
      const { data, error } = await admin.rpc("agent_heartbeat", {
        p_token_id: ctx.tokenId,
        p_device_key: h.deviceKey,
        p_name: h.name,
        p_agent_version: h.agentVersion,
        p_platform: h.platform,
        p_tools: h.tools,
        p_last_error: h.lastError,
      });
      if (error) {
        if (error.message.includes("token_inactive")) return fail(401, "unauthorized", "Token sudah tidak aktif.");
        if (error.message.includes("invalid_input")) return fail(400, "invalid_input", "Data heartbeat tidak valid.");
        console.error("agent_heartbeat failed", error.message);
        return fail(500, "internal_error", "Gagal simpan heartbeat.");
      }
      const marked = await admin.from("agent_devices").update({ update_required: outdated }).eq("device_key", h.deviceKey);
      if (marked.error) console.error("update_required", marked.error.message);
      return json({
        ok: true,
        ...(data as Record<string, unknown>),
        update_required: outdated,
        min_version: AGENT_MIN_VERSION,
      });
    }

    if (versionOlderThan(req.headers.get("X-Agent-Version"), AGENT_MIN_VERSION)) {
      return json(
        {
          ok: false,
          code: "update_required",
          message: "Agent ini perlu memasang rilis yang lebih baru.",
          min_version: AGENT_MIN_VERSION,
        },
        426,
      );
    }

    if (req.method === "GET" && path === "/v1/footage/file-tasks") {
      if (!ctx.scopes.includes("catalog")) return fail(403, "forbidden", "Token ini tidak punya akses katalog.");
      const { data, error } = await admin.rpc("agent_footage_file_tasks", { p_token_id: ctx.tokenId });
      if (error) {
        const m = mapRpcError(error.message);
        if (m.status === 500) console.error("agent_footage_file_tasks", error.message);
        return fail(m.status, m.code, "Gagal baca tugas file.");
      }
      return json({ ok: true, ...(data as Record<string, unknown>) });
    }

    if (req.method === "GET" && (path === "/v1/catalog/context" || path === "/v1/footage/untagged" || path === "/v1/footage/movable")) {
      if (!ctx.scopes.includes("catalog")) return fail(403, "forbidden", "Token ini tidak punya akses katalog.");
      if (path === "/v1/footage/movable") {
        const { data, error } = await admin.rpc("agent_footage_movable", { p_token_id: ctx.tokenId });
        if (error) {
          const m = mapRpcError(error.message);
          if (m.status === 500) console.error("agent_footage_movable", error.message);
          return fail(m.status, m.code, "Gagal baca daftar pindahan.");
        }
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }
      if (path === "/v1/footage/untagged") {
        const { data, error } = await admin.rpc("agent_footage_untagged", { p_token_id: ctx.tokenId, p_limit: 10 });
        if (error) {
          const m = mapRpcError(error.message);
          return fail(m.status, m.code, "Gagal baca antrian tag.");
        }
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }
      const { data, error } = await admin.rpc("agent_catalog_context", { p_token_id: ctx.tokenId });
      if (error) {
        const m = mapRpcError(error.message);
        if (m.status === 500) console.error("agent_catalog_context", error.message);
        return fail(m.status, m.code, "Gagal baca konteks katalog.");
      }
      const c = data as Record<string, unknown> & { location_thumbs?: Array<{ location: string; path: string }> };
      const thumbs = c.location_thumbs ?? [];
      const signed = thumbs.length
        ? await admin.storage.from(BUCKET).createSignedUrls(thumbs.map((t) => t.path), 3600)
        : { data: [] as Array<{ signedUrl: string | null }> };
      // Open shot lists: the tagger links new footage to the shot it was made for. Never blocks the context.
      const { data: shotlists, error: slErr } = await admin.rpc("agent_open_shotlists", { p_token_id: ctx.tokenId });
      if (slErr) console.error("agent_open_shotlists", slErr.message);
      // Product names of the Produk tab and the Lokasi tab photos (the AI's reference per location). Never blocks.
      const { data: extrasData, error: exErr } = await admin.rpc("agent_catalog_extras", { p_token_id: ctx.tokenId });
      if (exErr) console.error("agent_catalog_extras", exErr.message);
      const extras = (exErr ? {} : (extrasData ?? {})) as {
        products?: Array<{ name: string; aliases: string[] }>;
        location_photos?: Array<{ label: string; name: string; description: string; path: string }>;
      };
      const photos = extras.location_photos ?? [];
      const photoUrls = photos.length
        ? await admin.storage.from(BUCKET).createSignedUrls(photos.map((p) => p.path), 3600)
        : { data: [] as Array<{ signedUrl: string | null }> };
      return json({
        ok: true,
        ...c,
        shotlists: slErr ? [] : (shotlists ?? []),
        products: extras.products ?? [],
        location_photos: photos
          .map((p, i) => ({ location: p.label, name: p.name, description: p.description, url: photoUrls.data?.[i]?.signedUrl ?? null }))
          .filter((p) => p.url),
        location_thumbs: thumbs
          .map((t, i) => ({ location: t.location, url: signed.data?.[i]?.signedUrl ?? null }))
          .filter((t) => t.url),
      });
    }

    const lateRoute = /^\/v1\/jobs\/(late-uploads|([0-9a-f-]{36})\/(late-upload-start|late-upload-finish))$/i.exec(path);
    if (lateRoute) {
      if (!ctx.scopes.includes("render")) return fail(403, "forbidden", "Token ini tidak punya akses render.");
      const device = req.headers.get("X-Agent-Device") ?? "";
      if (!isUuid(device)) return fail(400, "invalid_input", "X-Agent-Device harus UUID.");
      const lateErr = (fn: string, message: string) => {
        const m = mapRpcError(message);
        if (m.status === 500) console.error(fn, message);
        return fail(m.status, m.code, m.status === 500 ? "Gagal simpan ke Synckerja." : m.code);
      };

      if (lateRoute[1] === "late-uploads") {
        if (req.method !== "GET") return fail(405, "method_not_allowed", "Pakai GET.");
        const { data, error } = await admin.rpc("agent_late_uploads", { p_token_id: ctx.tokenId, p_device_key: device });
        if (error) return lateErr("agent_late_uploads", error.message);
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }

      if (req.method !== "POST") return fail(405, "method_not_allowed", "Pakai POST.");
      let body: Record<string, unknown> = {};
      try {
        body = ((await req.json()) ?? {}) as Record<string, unknown>;
      } catch {
        body = {};
      }
      const jobId = lateRoute[2]!;
      if (!isUuid(jobId)) return fail(400, "invalid_input", "job id harus UUID.");

      if (lateRoute[3]!.toLowerCase() === "late-upload-start") {
        const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0, 200) : "";
        const size = typeof body.size_bytes === "number" ? body.size_bytes : NaN;
        if (!fileName || !Number.isFinite(size) || size <= 0) return fail(400, "invalid_input", "file_name dan size_bytes wajib.");
        const { data: claimed, error: cErr } = await admin.rpc("agent_late_upload_claim", {
          p_token_id: ctx.tokenId, p_device_key: device, p_job_id: jobId,
        });
        if (cErr) return lateErr("agent_late_upload_claim", cErr.message);
        const c = claimed as { claim: string | null; plan_id?: string; user_id?: string | null; reason?: string };
        if (!c.claim || !c.plan_id) return json({ ok: true, late_claim: null, upload: null, reason: c.reason ?? "not_eligible" });
        const giveUp = async (reason: string) => {
          await admin.rpc("agent_late_upload_finish", {
            p_token_id: ctx.tokenId, p_job_id: jobId, p_claim: c.claim, p_ok: false,
            p_version_no: null, p_error: reason, p_final: false,
          });
          return json({ ok: true, late_claim: null, upload: null, reason });
        };
        // The laptop no longer has the file: record it so the job is not listed again (no upload is started).
        if (body.missing === true) {
          await admin.rpc("agent_late_upload_finish", {
            p_token_id: ctx.tokenId, p_job_id: jobId, p_claim: c.claim, p_ok: false,
            p_version_no: null, p_error: "file_missing", p_final: true,
          });
          return json({ ok: true, late_claim: null, upload: null, reason: "file_missing" });
        }
        if (!c.user_id) return giveUp("no_user");
        const started = await startPlanUpload({
          planId: c.plan_id, userId: c.user_id, organizationId: ctx.organizationId, fileName, size,
        });
        if (!started.upload) return giveUp(started.reason);
        return json({ ok: true, late_claim: c.claim, upload: started.upload });
      }

      // late-upload-finish
      if (!isUuid(body.late_claim)) return fail(400, "invalid_input", "late_claim harus UUID.");
      const version = typeof body.version_no === "number" && Number.isFinite(body.version_no) ? Math.round(body.version_no) : null;
      const { data, error } = await admin.rpc("agent_late_upload_finish", {
        p_token_id: ctx.tokenId, p_job_id: jobId, p_claim: body.late_claim,
        p_ok: body.ok === true, p_version_no: version,
        p_error: typeof body.error === "string" ? body.error.slice(0, 500) : null,
        p_final: body.final === true,
      });
      if (error) return lateErr("agent_late_upload_finish", error.message);
      return json({ ok: true, ...(data as Record<string, unknown>) });
    }

    const jobRoute = /^\/v1\/jobs\/(claim|([0-9a-f-]{36})\/(progress|finish|upload-start|usage|stills-upload|vo-clips))$/i.exec(path);
    if (req.method === "POST" && jobRoute) {
      if (!ctx.scopes.includes("render")) return fail(403, "forbidden", "Token ini tidak punya akses render.");
      let body: Record<string, unknown> = {};
      try {
        body = ((await req.json()) ?? {}) as Record<string, unknown>;
      } catch {
        body = {};
      }
      const rpcErr = (fn: string, message: string) => {
        const m = mapRpcError(message);
        if (m.status === 500) console.error(fn, message);
        return fail(m.status, m.code, m.status === 500 ? "Gagal simpan ke Synckerja." : m.code);
      };

      if (jobRoute[1] === "claim") {
        const device = req.headers.get("X-Agent-Device") ?? "";
        if (!isUuid(device)) return fail(400, "invalid_input", "X-Agent-Device harus UUID.");
        const { data, error } = await admin.rpc("agent_job_claim", { p_token_id: ctx.tokenId, p_device_key: device });
        if (error) return rpcErr("agent_job_claim", error.message);
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }

      const jobId = jobRoute[2]!;
      const action = jobRoute[3]!.toLowerCase();
      const claimToken = body.claim_token;
      if (!isUuid(jobId) || !isUuid(claimToken)) return fail(400, "invalid_input", "job id dan claim_token harus UUID.");
      const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(-max) : null);

      if (action === "progress") {
        const progress = typeof body.progress === "number" && Number.isFinite(body.progress) ? Math.round(body.progress) : null;
        const { data, error } = await admin.rpc("agent_job_progress", {
          p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken,
          p_progress: progress, p_stage: text(body.stage, 80), p_log: text(body.log, 20000),
        });
        if (error) return rpcErr("agent_job_progress", error.message);
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }

      if (action === "usage") {
        if (!Array.isArray(body.shots)) return fail(400, "invalid_input", "shots wajib array.");
        const { data, error } = await admin.rpc("agent_job_log_usage", {
          p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken, p_shots: body.shots,
        });
        if (error) return rpcErr("agent_job_log_usage", error.message);
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }

      if (action === "finish") {
        if (typeof body.ok !== "boolean") return fail(400, "invalid_input", "ok wajib boolean.");
        const result = body.result && typeof body.result === "object" && !Array.isArray(body.result) ? body.result : null;
        const { data, error } = await admin.rpc("agent_job_finish", {
          p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken, p_ok: body.ok,
          p_result: result, p_error: text(body.error, 2000), p_log: text(body.log, 20000),
          // Only sent when true, so an Agent that never sends final keeps working before and after the migration.
          ...(body.final === true ? { p_final: true } : {}),
        });
        if (error) return rpcErr("agent_job_finish", error.message);
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }

      if (action === "vo-clips") {
        // Newest VO clip per storyboard row of the job's plan, with a short-lived download link each.
        const { data, error } = await admin.rpc("agent_job_vo_clips", {
          p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken,
        });
        if (error) return rpcErr("agent_job_vo_clips", error.message);
        const rows = ((data as { clips?: unknown[] })?.clips ?? []) as Array<{
          clip_id: string; row_index: number; file_name: string | null; storage_path: string;
        }>;
        // Same file name as render.jobs.draft writes into vo_parts (mp3FileName in the MCP server).
        const mp3Name = (name: string | null, row: number) => {
          const base = String(name ?? "").trim().replace(/\.[a-z0-9]+$/i, "").trim();
          return `${base || `vo-${row + 1}`}.mp3`;
        };
        const signed = rows.length
          ? await admin.storage.from("brief-visual-images").createSignedUrls(rows.map((r) => r.storage_path), 600)
          : { data: [], error: null };
        if (signed.error) {
          console.error("vo-clips sign", signed.error.message);
          return fail(500, "internal_error", "Gagal siapkan unduhan VO.");
        }
        return json({
          ok: true,
          clips: rows
            .map((r, i) => ({
              clip_id: r.clip_id,
              row_index: r.row_index,
              file_name: mp3Name(r.file_name, r.row_index),
              url: signed.data?.[i]?.signedUrl ?? null,
            }))
            .filter((c) => c.url),
        });
      }

      if (action === "stills-upload") {
        // Still-preview sheet: one JPEG per job, so Claude and Office can see it without the laptop.
        const { data: target, error: tErr } = await admin.rpc("agent_job_stills_target", {
          p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken,
        });
        if (tErr) return rpcErr("agent_job_stills_target", tErr.message);
        const t = target as { path: string | null; reason?: string };
        if (!t.path) return json({ ok: true, upload: null, reason: t.reason ?? "not_stills" });
        const { data: signed, error: sErr } = await admin.storage.from(BUCKET).createSignedUploadUrl(t.path, { upsert: true });
        if (sErr || !signed) {
          console.error("stills-upload sign", sErr?.message);
          return fail(500, "internal_error", "Gagal siapkan unggahan still.");
        }
        return json({ ok: true, upload: { path: t.path, upload_url: signed.signedUrl, max_bytes: 8 * 1024 * 1024 } });
      }

      // upload-start: a new version on the job's content plan, uploaded in the name of whoever confirmed the job.
      const fileName = typeof body.file_name === "string" ? body.file_name.trim().slice(0, 200) : "";
      const size = typeof body.size_bytes === "number" ? body.size_bytes : NaN;
      if (!fileName || !Number.isFinite(size) || size <= 0) return fail(400, "invalid_input", "file_name dan size_bytes wajib.");
      const { data: target, error: tErr } = await admin.rpc("agent_job_upload_target", {
        p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken,
      });
      if (tErr) return rpcErr("agent_job_upload_target", tErr.message);
      const t = target as { plan_id: string | null; user_id?: string | null; reason?: string };
      if (!t.plan_id) return json({ ok: true, upload: null, reason: t.reason ?? "no_plan" });
      if (!t.user_id) return json({ ok: true, upload: null, reason: "no_user" });
      const started = await startPlanUpload({
        planId: t.plan_id,
        userId: t.user_id,
        organizationId: ctx.organizationId,
        fileName,
        size,
      });
      if (!started.upload) return json({ ok: true, upload: null, reason: started.reason });
      return json({ ok: true, upload: started.upload });
    }

    // Reference images (scope "catalog"): pictures a reference document names on the laptop (_thumbs/<file>.jpg)
    // but that are not in storage yet. The Agent uploads each file to its signed URL, then reports the file names.
    // New reference videos (scope "catalog"): the Agent reports each video in the referensi folder with its sha256.
    // A new file content becomes one queued reference_analysis job; the answer gives each file's state.
    if (req.method === "POST" && path === "/v1/references/register") {
      if (!ctx.scopes.includes("catalog")) return fail(403, "forbidden", "Token ini tidak punya akses katalog.");
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return fail(400, "invalid_json", "Body harus JSON.");
      }
      const files = parseReferenceRegister(body);
      if (!files) return fail(400, "invalid_input", "files wajib: maks 100, tiap item { file: nama video, hash: sha256 }.");
      const { data, error } = await admin.rpc("agent_reference_register", { p_token_id: ctx.tokenId, p_files: files });
      if (error) {
        const m = mapRpcError(error.message);
        if (m.status === 500) console.error("agent_reference_register", error.message);
        return fail(m.status, m.code, m.status === 500 ? "Gagal simpan ke Synckerja." : m.code);
      }
      return json({ ok: true, ...(data as Record<string, unknown>) });
    }

    // Reference analysis on the laptop (scope "catalog"): claim a queued reference_analysis job with the org's
    // products, locations and approved claims; report progress; finish with the document (saved as draft) and usage.
    const refJob = /^\/v1\/references\/jobs\/(claim|([0-9a-f-]{36})\/(progress|finish))$/i.exec(path);
    if (req.method === "POST" && refJob) {
      if (!ctx.scopes.includes("catalog")) return fail(403, "forbidden", "Token ini tidak punya akses katalog.");
      let body: Record<string, unknown> = {};
      try {
        body = ((await req.json()) ?? {}) as Record<string, unknown>;
      } catch {
        body = {};
      }
      const rpcErr = (fn: string, message: string) => {
        const m = mapRpcError(message);
        if (m.status === 500) console.error(fn, message);
        return fail(m.status, m.code, m.status === 500 ? "Gagal simpan ke Synckerja." : m.code);
      };
      if (refJob[1] === "claim") {
        const device = req.headers.get("X-Agent-Device") ?? "";
        if (!isUuid(device)) return fail(400, "invalid_input", "X-Agent-Device harus UUID.");
        const { data, error } = await admin.rpc("agent_reference_job_claim", { p_token_id: ctx.tokenId, p_device_key: device });
        if (error) return rpcErr("agent_reference_job_claim", error.message);
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }
      const jobId = refJob[2]!;
      const claimToken = body.claim_token;
      if (!isUuid(jobId) || !isUuid(claimToken)) return fail(400, "invalid_input", "job id dan claim_token harus UUID.");
      if (refJob[3]!.toLowerCase() === "progress") {
        const progress = typeof body.progress === "number" && Number.isFinite(body.progress) ? Math.round(body.progress) : null;
        const { data, error } = await admin.rpc("agent_reference_job_progress", {
          p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken, p_progress: progress,
          p_stage: typeof body.stage === "string" ? body.stage.slice(0, 80) : null,
        });
        if (error) return rpcErr("agent_reference_job_progress", error.message);
        return json({ ok: true, ...(data as Record<string, unknown>) });
      }
      const finish = parseReferenceFinish(body);
      if (!finish) return fail(400, "invalid_input", "ok wajib boolean; ok=true butuh document (objek).");
      const { data, error } = await admin.rpc("agent_reference_job_finish", {
        p_token_id: ctx.tokenId, p_job_id: jobId, p_claim_token: claimToken, p_ok: finish.ok,
        p_document: finish.document, p_usage: finish.usage, p_error: finish.error, p_final: finish.final,
      });
      if (error) return rpcErr("agent_reference_job_finish", error.message);
      return json({ ok: true, ...(data as Record<string, unknown>) });
    }

    if (req.method === "POST" && (path === "/v1/references/media-todo" || path === "/v1/references/media-done")) {
      if (!ctx.scopes.includes("catalog")) return fail(403, "forbidden", "Token ini tidak punya akses katalog.");
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        body = {};
      }
      const refErr = (fn: string, message: string) => {
        const m = mapRpcError(message);
        if (m.status === 500) console.error(fn, message);
        return fail(m.status, m.code, m.status === 500 ? "Gagal simpan ke Synckerja." : m.code);
      };

      if (path === "/v1/references/media-todo") {
        const b = (body ?? {}) as Record<string, unknown>;
        const limit = typeof b.limit === "number" && Number.isInteger(b.limit) ? b.limit : 3;
        const skip = Array.isArray(b.skip)
          ? b.skip.filter((s): s is string => typeof s === "string" && s.length > 0 && s.length <= 80).slice(0, 200)
          : [];
        const { data, error } = await admin.rpc("agent_reference_media_todo", {
          p_token_id: ctx.tokenId,
          p_limit: limit,
          p_skip: skip,
        });
        if (error) return refErr("agent_reference_media_todo", error.message);
        const t = data as {
          remaining: number;
          references: Array<{
            external_id: string;
            file: string | null;
            items: Array<{ file: string; path: string }>;
          }>;
        };
        const sign = async (objectPath: string) => {
          const { data: s, error: e } = await admin.storage.from(BUCKET).createSignedUploadUrl(objectPath, { upsert: true });
          if (e || !s) throw new Error(`sign ${objectPath}: ${e?.message ?? "no data"}`);
          return s.signedUrl;
        };
        return json({
          ok: true,
          remaining: t.remaining,
          max_bytes: 5 * 1024 * 1024,
          references: await Promise.all(
            t.references.map(async (r) => {
              // One upload per file name: a sample can reuse a thumb.
              const files = [...new Map(r.items.map((i) => [i.file, i.path])).entries()];
              return {
                external_id: r.external_id,
                file: r.file,
                images: await Promise.all(files.map(async ([file, p]) => ({ file, path: p, upload_url: await sign(p) }))),
              };
            }),
          ),
        });
      }

      const d = parseReferenceMediaDone(body);
      if (!d) return fail(400, "invalid_input", "external_id dan files (array nama file) wajib.");
      const { data, error } = await admin.rpc("agent_reference_media_done", {
        p_token_id: ctx.tokenId,
        p_external_id: d.externalId,
        p_files: d.files,
      });
      if (error) return refErr("agent_reference_media_done", error.message);
      return json({ ok: true, ...(data as Record<string, unknown>) });
    }

    if (req.method === "POST" && path.startsWith("/v1/footage/")) {
      if (!ctx.scopes.includes("catalog")) return fail(403, "forbidden", "Token ini tidak punya akses katalog.");
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return fail(400, "invalid_json", "Body harus JSON.");
      }
      type RpcResult = { error: Response; data?: undefined } | { error?: undefined; data: Record<string, unknown> };
      const rpc = async (fn: string, args: Record<string, unknown>): Promise<RpcResult> => {
        const { data, error } = await admin.rpc(fn, { p_token_id: ctx.tokenId, ...args });
        if (error) {
          const m = mapRpcError(error.message);
          if (m.status === 500) console.error(fn, error.message);
          return { error: fail(m.status, m.code, m.status === 500 ? "Gagal simpan ke Synckerja." : m.code) };
        }
        return { data: data as Record<string, unknown> };
      };

      if (path === "/v1/footage/check") {
        const keys = parseFileKeys(body);
        if (!keys) return fail(400, "invalid_input", "file_keys harus array teks (maks 500).");
        const r = await rpc("agent_footage_check", { p_file_keys: keys });
        return r.error ?? json({ ok: true, ...r.data });
      }

      if (path === "/v1/footage/register") {
        const clip = (body as Record<string, unknown> | null)?.clip;
        if (!clip || typeof clip !== "object" || Array.isArray(clip)) return fail(400, "invalid_input", "clip wajib object.");
        const r = await rpc("agent_footage_register", { p_input: clip });
        return r.error ?? json({ ok: true, ...r.data });
      }

      if (path === "/v1/footage/media-upload") {
        const assetId = (body as Record<string, unknown> | null)?.asset_id;
        if (!isUuid(assetId)) return fail(400, "invalid_input", "asset_id harus UUID.");
        const r = await rpc("agent_footage_media_targets", { p_asset_id: assetId });
        if (r.error) return r.error;
        const t = r.data as {
          preview_path: string | null;
          scenes: Array<{ scene_id: string; scene_index: number; start_seconds: number; end_seconds: number | null; thumb_path: string }>;
        };
        const sign = async (objectPath: string) => {
          const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(objectPath, { upsert: true });
          if (error || !data) throw new Error(`sign ${objectPath}: ${error?.message ?? "no data"}`);
          return data.signedUrl;
        };
        return json({
          ok: true,
          asset_id: assetId,
          max_bytes: 5 * 1024 * 1024,
          preview: t.preview_path ? { path: t.preview_path, upload_url: await sign(t.preview_path) } : null,
          scenes: await Promise.all(
            t.scenes.map(async (s) => ({
              scene_id: s.scene_id,
              scene_index: s.scene_index,
              start_seconds: Number(s.start_seconds),
              end_seconds: s.end_seconds === null ? null : Number(s.end_seconds),
              path: s.thumb_path,
              upload_url: await sign(s.thumb_path),
            })),
          ),
        });
      }

      if (path === "/v1/footage/tags") {
        const b = body as Record<string, unknown> | null;
        if (!isUuid(b?.asset_id) || !b?.tags || typeof b.tags !== "object" || Array.isArray(b.tags)) {
          return fail(400, "invalid_input", "asset_id (UUID) dan tags (object) wajib.");
        }
        const r = await rpc("agent_footage_tags", { p_asset_id: b.asset_id, p_input: b.tags });
        if (r.error) return r.error;
        // Which open shot this clip is for: the file name first, then the tagger's shot_match. Never fails the tags.
        const shotMatch = b.shot_match && typeof b.shot_match === "object" && !Array.isArray(b.shot_match) ? b.shot_match : null;
        const { data: matched, error: mErr } = await admin.rpc("agent_footage_shot_match", {
          p_token_id: ctx.tokenId, p_asset_id: b.asset_id, p_match: shotMatch,
        });
        if (mErr) console.error("agent_footage_shot_match", mErr.message);
        return json({ ok: true, ...r.data, shot_match: mErr ? null : matched });
      }

      if (path === "/v1/footage/file-task") {
        const b = body as Record<string, unknown> | null;
        const result = b?.result;
        const allowed = result === "held" || result === "missing" || result === "back" || result === "purged";
        if (!isUuid(b?.asset_id) || !allowed) {
          return fail(400, "invalid_input", "asset_id (UUID) dan result (held|missing|back|purged) wajib.");
        }
        if (b.hold_key != null && (typeof b.hold_key !== "string" || b.hold_key.length > 250)) {
          return fail(400, "invalid_input", "hold_key tidak valid.");
        }
        const r = await rpc("agent_footage_file_task_done", {
          p_asset_id: b.asset_id,
          p_result: result,
          p_hold_key: typeof b.hold_key === "string" ? b.hold_key : null,
        });
        return r.error ?? json({ ok: true, ...r.data });
      }

      if (path === "/v1/footage/moved") {
        const b = body as Record<string, unknown> | null;
        if (!isUuid(b?.asset_id) || typeof b?.new_file_key !== "string" || b.new_file_key.length > 2000) {
          return fail(400, "invalid_input", "asset_id (UUID) dan new_file_key wajib.");
        }
        const r = await rpc("agent_footage_moved", { p_asset_id: b.asset_id, p_new_file_key: b.new_file_key });
        return r.error ?? json({ ok: true, ...r.data });
      }

      if (path === "/v1/footage/strip-todo") {
        const raw = (body as Record<string, unknown> | null)?.limit;
        const limit = typeof raw === "number" && Number.isInteger(raw) ? raw : 3;
        const r = await rpc("agent_footage_strip_todo", { p_limit: limit });
        if (r.error) return r.error;
        const t = r.data as {
          remaining: number;
          assets: Array<{
            asset_id: string;
            file_key: string;
            storage_status: string;
            scenes: Array<{ scene_id: string; scene_index: number; start_seconds: number; end_seconds: number; strip_path: string }>;
          }>;
        };
        const sign = async (objectPath: string) => {
          const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(objectPath, { upsert: true });
          if (error || !data) throw new Error(`sign ${objectPath}: ${error?.message ?? "no data"}`);
          return data.signedUrl;
        };
        return json({
          ok: true,
          remaining: t.remaining,
          max_bytes: 5 * 1024 * 1024,
          assets: await Promise.all(
            t.assets.map(async (a) => ({
              asset_id: a.asset_id,
              file_key: a.file_key,
              storage_status: a.storage_status,
              scenes: await Promise.all(
                a.scenes.map(async (s) => ({
                  scene_id: s.scene_id,
                  scene_index: s.scene_index,
                  start_seconds: Number(s.start_seconds),
                  end_seconds: Number(s.end_seconds),
                  path: s.strip_path,
                  upload_url: await sign(s.strip_path),
                })),
              ),
            })),
          ),
        });
      }

      if (path === "/v1/footage/strip-done") {
        const d = parseStripDone(body);
        if (!d) return fail(400, "invalid_input", "asset_id, done, failed tidak valid.");
        const r = await rpc("agent_footage_strip_done", { p_asset_id: d.assetId, p_done: d.done, p_failed: d.failed });
        return r.error ?? json({ ok: true, ...r.data });
      }

      if (path === "/v1/footage/media-done") {
        const d = parseMediaDone(body);
        if (!d) return fail(400, "invalid_input", "asset_id, preview, scene_ids tidak valid.");
        const r = await rpc("agent_footage_media_done", {
          p_asset_id: d.assetId,
          p_preview: d.preview,
          p_scene_ids: d.sceneIds,
        });
        return r.error ?? json({ ok: true, ...r.data });
      }
    }

    return fail(404, "not_found", `Endpoint ${req.method} ${path} tidak ada.`);
  } catch (e) {
    console.error("agent-api error", e instanceof Error ? e.message : String(e));
    return fail(500, "internal_error", "Terjadi kesalahan.");
  }
});
