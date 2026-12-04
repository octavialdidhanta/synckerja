/** Reference videos from catalog_references.document (the original referensi.json), same shape as katalog.html REF. */
import { parseToneDocument, type Tone } from "./tone";

export interface RefSegment {
  a: number;
  b: number;
}

export interface RefBeat extends RefSegment {
  index: number;
  hook: boolean;
  peran: string;
  jenis: string;
  visual: string;
  kenapa: string;
  thumbPath: string | null;
  sate: { ide: string; action: string; produk: string; lokasi: string; area: string };
}

export interface RefFont {
  asli: string;
  mirip: string[];
  warna: string[];
  catatan: string;
}

export interface RefMotion extends RefSegment {
  index: number;
  jenis: string;
  nama: string;
  deskripsi: string;
  animasi: string;
  kenapa: string;
  sate: string;
  /** how to build it: Remotion, SAM 2 + RVM, chroma key, Python effect … */
  cara: string;
  /** Agent component key Claude wrote on the document (see agentComponents.ts); empty = decide from the wording. */
  komponen: string;
  /** Differences from that component, written by the analyzer (Agent 0.1.49+); null = older document, guess them. */
  beda: string[] | null;
  font: RefFont | null;
  thumbPath: string | null;
  samplePath: string | null;
}

export interface Reference {
  id: string;
  judul: string;
  kreator: string;
  durasi: number;
  adaVo: boolean;
  bahasa: string;
  file: string;
  struktur: Array<RefSegment & { bagian: string; isi: string }>;
  vo: Array<RefSegment & { t: string }>;
  kenapa: string[];
  editing: string[];
  beats: RefBeat[];
  mg: RefMotion[];
  /** Null until Claude writes a tone object on the document. */
  tone: Tone | null;
  /** document.status: "draft" = written by AI, not checked yet. Older documents without a status are approved. */
  status: ReferenceStatus;
  /** document.file_hash is set: the Agent reported this video, so it can be analysed again. */
  canReanalyze: boolean;
  /** Claims said or shown in the video that are not on the organization's approved list (AI analysis). */
  klaim: RefClaim[];
  /** Other notes from the analysis (document.catatan without the claim lines). */
  catatan: string[];
}

export interface RefClaim {
  detik: number;
  teks: string;
  alasan: string;
}

const CLAIM_LINE = /^Klaim perlu dicek \(([\d.,]+) dtk\):\s*"(.+)"\s*[—–-]\s*(.*)$/;

/**
 * Claims from document.klaim_perlu_cek, or from the "Klaim perlu dicek (12 dtk): "…" — alasan." lines the Agent
 * writes in catatan (Agent 0.1.42+). The remaining catatan lines are the notes.
 */
export function parseClaimsAndNotes(doc: Record<string, unknown>): { klaim: RefClaim[]; catatan: string[] } {
  const klaim: RefClaim[] = [];
  const catatan: string[] = [];
  const tidy = (x: string) => x.trim().replace(/\.+$/, "");
  for (const line of (typeof doc.catatan === "string" ? doc.catatan : "").split(/\n+/)) {
    const t = line.trim();
    if (!t) continue;
    const m = CLAIM_LINE.exec(t);
    if (m) klaim.push({ detik: Number(m[1]!.replace(",", ".")) || 0, teks: m[2]!.trim(), alasan: tidy(m[3]!) });
    else catatan.push(t);
  }
  if (Array.isArray(doc.klaim_perlu_cek)) {
    for (const k of doc.klaim_perlu_cek) {
      if (!k || typeof k !== "object") continue;
      const o = k as Record<string, unknown>;
      const teks = typeof o.teks === "string" ? o.teks.trim() : "";
      if (teks && !klaim.some((x) => x.teks === teks)) {
        klaim.push({ detik: Number(o.detik) || 0, teks, alasan: typeof o.alasan === "string" ? tidy(o.alasan) : "" });
      }
    }
  }
  return { klaim: klaim.sort((a, b) => a.detik - b.detik), catatan };
}

export type ReferenceStatus = "draft" | "approved";

/** Roles of a visual, in katalog.html PERAN order. */
export const PERAN = ["Hook", "Bukti proses", "Produk", "Detail", "Reveal", "Reaksi", "Penutup"];

/** Motion graphic kinds shown as filters, in this order; unknown kinds come after. */
export const MG_JENIS = [
  "Subtitle",
  "Hook",
  "Label / judul",
  "Chat",
  "Stiker / panah",
  "Transisi",
  "Teks di belakang orang",
  "Green screen / ganti background",
  "Lainnya",
];

type Doc = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const list = (v: unknown): Doc[] => (Array.isArray(v) ? v.filter((x): x is Doc => Boolean(x) && typeof x === "object") : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const path = (v: unknown) => (typeof v === "string" && v ? v : null);

export function parseReference(externalId: string, doc: Doc): Reference {
  return {
    id: externalId,
    judul: str(doc.judul) || externalId,
    kreator: str(doc.kreator),
    durasi: num(doc.durasi),
    adaVo: doc.ada_vo === true,
    bahasa: str(doc.bahasa),
    file: str(doc.file),
    struktur: list(doc.struktur).map((s) => ({ a: num(s.a), b: num(s.b), bagian: str(s.bagian), isi: str(s.isi) })),
    vo: list(doc.vo).map((v) => ({ a: num(v.a), b: num(v.b), t: str(v.t) })),
    kenapa: strings(doc.kenapa),
    editing: strings(doc.editing),
    beats: list(doc.beats).map((x, index) => {
      // "untuk" = how this beat fits the active organization; older Sate Sultan documents call it "sate".
      const own = x.untuk ?? x.sate;
      const s = (own && typeof own === "object" ? own : {}) as Doc;
      return {
        index,
        a: num(x.a),
        b: num(x.b),
        hook: x.hook === true,
        peran: str(x.peran),
        jenis: str(x.jenis),
        visual: str(x.visual),
        kenapa: str(x.kenapa),
        thumbPath: path(x.storage_path),
        sate: { ide: str(s.ide), action: str(s.action), produk: str(s.produk), lokasi: str(s.lokasi), area: str(s.area) },
      };
    }),
    mg: list(doc.mg).map((x, index) => {
      const f = x.font && typeof x.font === "object" ? (x.font as Doc) : null;
      return {
        index,
        a: num(x.a),
        b: num(x.b),
        jenis: str(x.jenis) || "Lainnya",
        nama: str(x.nama),
        deskripsi: str(x.deskripsi),
        animasi: str(x.animasi),
        kenapa: str(x.kenapa),
        sate: str(x.untuk) || str(x.sate),
        cara: str(x.cara_bikin) || str(x.cara),
        komponen: str(x.komponen),
        beda: Array.isArray(x.beda) ? strings(x.beda) : null,
        font: f ? { asli: str(f.asli), mirip: strings(f.mirip), warna: strings(f.warna), catatan: str(f.catatan) } : null,
        thumbPath: path(x.storage_path),
        samplePath: path(x.sample_storage_path),
      };
    }),
    tone: parseToneDocument(doc.tone, externalId),
    status: doc.status === "draft" ? "draft" : "approved",
    canReanalyze: typeof doc.file_hash === "string" && /^[0-9a-f]{64}$/.test(doc.file_hash),
    ...parseClaimsAndNotes(doc),
  };
}

/** "1:05" like katalog.html fmtT(). */
export function fmtT(s: number): string {
  const t = Math.max(0, Number(s) || 0);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
}

/** Filter chips for the motion graphic bank: kinds that exist, in MG_JENIS order, with counts. */
export function motionKinds(all: RefMotion[]): Array<{ jenis: string; n: number }> {
  const present = [...new Set(all.map((m) => m.jenis))];
  const ordered = [...MG_JENIS.filter((j) => present.includes(j)), ...present.filter((j) => !MG_JENIS.includes(j))];
  return ordered.map((jenis) => ({ jenis, n: all.filter((m) => m.jenis === jenis).length }));
}

/** The line katalog.html mgStd() adds to the Gaya teks box. */
export function standardLine(ref: Reference, m: RefMotion): string {
  const font = m.font ? ` Font mirip ${m.font.mirip[0] ?? m.font.asli}, warna ${m.font.warna.join(" / ")}.` : "";
  return `- ${m.jenis} (dari ${ref.judul.split(" — ")[0]}): ${m.nama}. ${m.animasi}${font}`;
}

/** Video files in the referensi folder that no reference points at yet: waiting for Claude's analysis. */
export function unanalyzedFiles(files: string[], refs: Reference[]): string[] {
  const known = new Set(refs.map((r) => r.file.toLowerCase()));
  return files.filter((f) => /\.(mp4|mov|m4v|webm)$/i.test(f) && !known.has(f.toLowerCase()));
}

/** A video the Agent reported from the referensi folder (agent_jobs kind reference_analysis). */
export interface ReferenceJob {
  file: string;
  status: string;
  error: string | null;
}

export type PendingStatus = "new" | "queued" | "running" | "failed";

export interface PendingReference {
  file: string;
  status: PendingStatus;
  error: string | null;
}

const PENDING_LABEL: Record<PendingStatus, string> = {
  new: "belum dianalisa",
  queued: "antre analisa",
  running: "menganalisa",
  failed: "gagal analisa",
};

export function pendingLabel(status: PendingStatus): string {
  return PENDING_LABEL[status];
}

/**
 * Videos without a reference document: the files the local Agent lists, plus the files the Agent already reported to
 * Synckerja (so they still show when this laptop's Agent is not reachable), each with its analysis status.
 */
export function pendingReferences(files: string[], refs: Reference[], jobs: ReferenceJob[]): PendingReference[] {
  const known = new Set(refs.map((r) => r.file.toLowerCase()));
  const byFile = new Map<string, ReferenceJob>();
  for (const j of jobs) if (j.status !== "cancelled") byFile.set(j.file.toLowerCase(), j);
  const out = new Map<string, PendingReference>();
  const add = (file: string) => {
    const key = file.toLowerCase();
    if (known.has(key) || out.has(key)) return;
    const j = byFile.get(key);
    const status: PendingStatus =
      j?.status === "queued" || j?.status === "running" || j?.status === "failed" ? j.status : "new";
    out.set(key, { file, status, error: status === "failed" ? (j?.error ?? null) : null });
  };
  for (const f of unanalyzedFiles(files, refs)) add(f);
  for (const j of byFile.values()) if (j.status !== "done") add(j.file);
  return [...out.values()];
}

const REANALYSIS_LABEL: Record<string, string> = {
  // Queued counts as working too: the person already asked for it, and the Agent takes it on its next idle round.
  queued: "menganalisa ulang",
  running: "menganalisa ulang",
  failed: "analisa ulang gagal",
};

/** Status of a new analysis of a reference that already has a document (queued, running or failed), or null. */
export function reanalysisState(ref: Reference, jobs: ReferenceJob[]): { label: string; busy: boolean; error: string | null } | null {
  const file = ref.file.toLowerCase();
  if (!file) return null;
  const j = [...jobs].reverse().find((x) => x.file.toLowerCase() === file);
  if (!j || !REANALYSIS_LABEL[j.status]) return null;
  return { label: REANALYSIS_LABEL[j.status]!, busy: j.status === "queued" || j.status === "running", error: j.status === "failed" ? j.error : null };
}
