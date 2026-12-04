/// <reference lib="deno.ns" />
import { deepStrictEqual as assertEquals } from "node:assert";
import {
  extractAgentToken,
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
  versionOlderThan,
} from "./logic.ts";

const TOKEN = "sk_agent_d7e26bf5_d0f976f02de1da33970762164b0fab9a76976c1bc4872210";
const DEVICE = "11111111-1111-1111-1111-111111111111";

Deno.test("extractAgentToken accepts only well-formed agent tokens", () => {
  assertEquals(extractAgentToken(`Bearer ${TOKEN}`), TOKEN);
  assertEquals(extractAgentToken(null), null);
  assertEquals(extractAgentToken(TOKEN), null);
  assertEquals(extractAgentToken("Bearer sk_omni_abc"), null);
  assertEquals(extractAgentToken(`Bearer ${TOKEN}x`), null);
});

Deno.test("sha256Hex matches Postgres digest(..., 'sha256')", async () => {
  assertEquals(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

Deno.test("routePath strips the function prefix", () => {
  assertEquals(routePath("/functions/v1/agent-api/v1/heartbeat"), "/v1/heartbeat");
  assertEquals(routePath("/agent-api/v1/whoami/"), "/v1/whoami");
  assertEquals(routePath("/agent-api"), "/");
});

Deno.test("parseAuthRow keeps known scopes only", () => {
  assertEquals(parseAuthRow(null), null);
  assertEquals(parseAuthRow({ token_id: "t", organization_id: "o", scopes: ["catalog", "admin"] })?.scopes, ["catalog"]);
});

Deno.test("parseHeartbeat validates the device and trims text", () => {
  const ok = parseHeartbeat({ device_name: " Laptop Aldi ", agent_version: "0.1.0", tools: { ffmpeg: { ok: true } } }, DEVICE);
  assertEquals(ok.ok && ok.value.name, "Laptop Aldi");
  assertEquals(ok.ok && ok.value.platform, null);
  assertEquals(parseHeartbeat({ device_name: "x" }, "nope").ok, false);
  assertEquals(parseHeartbeat({ device_name: "" }, DEVICE).ok, false);
  assertEquals(parseHeartbeat({ device_name: "x", tools: [] }, DEVICE).ok, false);
  assertEquals(parseHeartbeat({ device_name: "x", agent_version: 3 }, DEVICE).ok, false);
  assertEquals(parseHeartbeat({ device_name: "x", tools: { big: "a".repeat(30_000) } }, DEVICE).ok, false);
  assertEquals(parseHeartbeat([], DEVICE).ok, false);
});

Deno.test("footage request parsers", () => {
  assertEquals(parseFileKeys({ file_keys: ["INBOX/a.mp4"] }), ["INBOX/a.mp4"]);
  assertEquals(parseFileKeys({ file_keys: [1] }), null);
  assertEquals(parseFileKeys({}), null);
  assertEquals(parseMediaDone({ asset_id: DEVICE, preview: true, scene_ids: [DEVICE] }), {
    assetId: DEVICE,
    preview: true,
    sceneIds: [DEVICE],
  });
  assertEquals(parseMediaDone({ asset_id: DEVICE })?.sceneIds, []);
  assertEquals(parseMediaDone({ asset_id: "x" }), null);
  assertEquals(parseMediaDone({ asset_id: DEVICE, scene_ids: ["x"] }), null);
  assertEquals(mapRpcError("ERROR: file_key_taken"), { status: 409, code: "file_key_taken" });
  assertEquals(mapRpcError("boom").status, 500);
});

Deno.test("version floor stays open until a self-updating release is installed", () => {
  assertEquals(versionOlderThan("0.1.10", "0.0.0"), false);
  assertEquals(versionOlderThan(null, "0.0.0"), false);
  assertEquals(versionOlderThan("0.1.11", "0.1.12"), true);
  assertEquals(versionOlderThan("v0.1.12", "0.1.12"), false);
  assertEquals(versionOlderThan("0.2.0", "0.1.12"), false);
  assertEquals(versionOlderThan(null, "0.1.12"), true);
  assertEquals(versionOlderThan("bukan-versi", "0.1.12"), true);
});

Deno.test("parseStripDone keeps valid strips and failures, refuses bad layouts", () => {
  assertEquals(
    parseStripDone({
      asset_id: DEVICE,
      done: [{ scene_id: DEVICE, fps: 2, frames: 12, cols: 6, labels: true }],
      failed: [{ scene_id: DEVICE, reason: "file hilang" }],
    }),
    {
      assetId: DEVICE,
      done: [{ scene_id: DEVICE, fps: 2, frames: 12, cols: 6, labels: true }],
      failed: [{ scene_id: DEVICE, reason: "file hilang" }],
    },
  );
  assertEquals(parseStripDone({ asset_id: DEVICE }), { assetId: DEVICE, done: [], failed: [] });
  assertEquals(parseStripDone({ asset_id: DEVICE, done: [{ scene_id: DEVICE, fps: 0, frames: 12, cols: 6 }] }), null);
  assertEquals(parseStripDone({ asset_id: DEVICE, done: [{ scene_id: DEVICE, fps: 2, frames: 1.5, cols: 6 }] }), null);
  assertEquals(parseStripDone({ asset_id: "x" }), null);
});

Deno.test("parseReferenceMediaDone takes plain jpg names of one reference", () => {
  assertEquals(parseReferenceMediaDone({ external_id: "r1", files: ["refb_r1_00.jpg", "ref_r1.jpg", "ref_r1.jpg"] }), {
    externalId: "r1",
    files: ["refb_r1_00.jpg", "ref_r1.jpg"],
  });
  assertEquals(parseReferenceMediaDone({ external_id: "r1", files: [] })?.files, []);
  assertEquals(parseReferenceMediaDone({ external_id: "R1", files: [] }), null);
  assertEquals(parseReferenceMediaDone({ external_id: "r1", files: ["../x.jpg"] }), null);
  assertEquals(parseReferenceMediaDone({ external_id: "r1", files: ["sub/x.jpg"] }), null);
  assertEquals(parseReferenceMediaDone({ external_id: "r1", files: ["x.png"] }), null);
  assertEquals(parseReferenceMediaDone({ external_id: "r1" }), null);
});

Deno.test("parseReferenceRegister takes video names with a sha256 each", () => {
  const h = "a".repeat(64);
  assertEquals(parseReferenceRegister({ files: [{ file: "referensi adichem1.mp4", hash: h, size: 123 }] }), [
    { file: "referensi adichem1.mp4", hash: h, size: 123 },
  ]);
  assertEquals(parseReferenceRegister({ files: [{ file: "a.MOV", hash: h }] }), [{ file: "a.MOV", hash: h, size: null }]);
  assertEquals(parseReferenceRegister({ files: [] }), []);
  assertEquals(parseReferenceRegister({ files: [{ file: "../a.mp4", hash: h }] }), null);
  assertEquals(parseReferenceRegister({ files: [{ file: "sub/a.mp4", hash: h }] }), null);
  assertEquals(parseReferenceRegister({ files: [{ file: "a.jpg", hash: h }] }), null);
  assertEquals(parseReferenceRegister({ files: [{ file: "a.mp4", hash: "A".repeat(64) }] }), null);
  assertEquals(parseReferenceRegister({ files: [{ file: " a.mp4", hash: h }] }), null);
  assertEquals(parseReferenceRegister({ files: Array.from({ length: 101 }, () => ({ file: "a.mp4", hash: h })) }), null);
  assertEquals(parseReferenceRegister({}), null);
});

Deno.test("parseReferenceFinish needs ok, and a document when ok", () => {
  assertEquals(parseReferenceFinish({ ok: true, document: { judul: "x" }, usage: { cost_usd: 0.1 } }), {
    ok: true, document: { judul: "x" }, usage: { cost_usd: 0.1 }, error: null, final: false,
  });
  assertEquals(parseReferenceFinish({ ok: true }), null);
  assertEquals(parseReferenceFinish({ ok: true, document: [] }), null);
  assertEquals(parseReferenceFinish({ ok: false, error: "kredit habis", final: true, document: { judul: "x" } }), {
    ok: false, document: null, usage: null, error: "kredit habis", final: true,
  });
  assertEquals(parseReferenceFinish({}), null);
});

import { MODEL_NAMES, MODEL_PART_BYTES, modelPartSizes, modelPublishers, parseModelPublish } from "./logic.ts";

Deno.test("model files are split into parts no bigger than the limit", () => {
  assertEquals(modelPartSizes(10), [10]);
  assertEquals(modelPartSizes(MODEL_PART_BYTES * 2 + 5), [MODEL_PART_BYTES, MODEL_PART_BYTES, 5]);
});

Deno.test("parseModelPublish takes exactly the five model files", () => {
  const sha = "a".repeat(64);
  const files = MODEL_NAMES.map((name) => ({ name, size: MODEL_PART_BYTES * 3 + 1, sha256: sha }));
  const parsed = parseModelPublish({ files });
  assertEquals(parsed?.length, 5);
  assertEquals(parsed?.[0]?.parts.map((p) => p.path), [
    "person/v1/rvm_mobilenetv3_fp32.onnx.part00",
    "person/v1/rvm_mobilenetv3_fp32.onnx.part01",
    "person/v1/rvm_mobilenetv3_fp32.onnx.part02",
    "person/v1/rvm_mobilenetv3_fp32.onnx.part03",
  ]);
  assertEquals(parseModelPublish({ files: files.slice(1) }), null);
  assertEquals(parseModelPublish({ files: [...files.slice(1), { name: "../x", size: 1, sha256: sha }] }), null);
  assertEquals(parseModelPublish({ files: [...files.slice(1), { ...files[0], sha256: "nope" }] }), null);
});

Deno.test("modelPublishers keeps only uuids", () => {
  assertEquals([...modelPublishers(" 5FA70166-0A35-4F0D-94B3-54F19B3F8C30, nope,")], ["5fa70166-0a35-4f0d-94b3-54f19b3f8c30"]);
  assertEquals(modelPublishers(undefined).size, 0);
});
