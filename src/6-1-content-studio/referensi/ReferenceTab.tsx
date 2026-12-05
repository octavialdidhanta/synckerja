/** Referensi tab, ported from katalog.html refList() / refDetail() / bankView() / mgBank() / Gaya baku. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLibraryData } from "../library/useLibraryData";
import { addShotFromReference } from "../shots/shotDocument";
import { splitJobs, type ShotJob } from "../shots/shotData";
import { useShotData } from "../shots/useShotData";
import { useShotSave } from "../shots/useShotSave";
import { BeatCard, MotionCard } from "./ReferenceCards";
import {
  agentComponent,
  componentTaskDescription,
  componentTaskTitle,
  MOTION_ROLES,
  MOTION_STYLE_KEY,
  motionStatus,
  parseMotionPicks,
  parseMotionSettings,
  motionBody,
  type StyleTuning,
  type AgentComponent,
  type Laptop,
} from "./agentComponents";
import { useAgentDevices } from "../agent/useAgentData";
import { supabase } from "@/shared/lib/supabaseClient";
import { useOrgBootstrapPending } from "@/shared/auth/hooks/useOrgBootstrapPending";
import {
  fmtT,
  PERAN,
  pendingLabel,
  pendingReferences,
  reanalysisState,
  standardLine,
  type RefBeat,
  type RefMotion,
  type Reference,
} from "./referenceData";
import {
  loadReferensiFolder,
  referensiPlayUrl,
  referensiRootLabel,
  type ReferensiRoot,
} from "./referensiPlay";
import { StyleBoxes } from "./StyleBoxes";
import {
  formatToneBody,
  parseToneBody,
  withMeasuredSwatches,
  type Tone,
} from "./tone";
import { sampleFrameColorsFromUrl } from "./toneSample";
import {
  useReferenceData,
  useReferenceJobs,
  useReferenceReview,
} from "./useReferenceData";
import { useStyleData, useStyleSave } from "./useStyleData";
import { MotionBank, RefDetail, RefVideo, type Jump } from "./ReferenceDetail";

interface Props {
  headLeft: React.ReactNode;
}

type Sel =
  | { kind: "gaya" }
  | { kind: "mg" }
  | { kind: "bank" }
  | { kind: "ref"; id: string }
  | { kind: "new"; file: string };

export function ReferenceTab({ headLeft }: Props) {
  const data = useReferenceData();
  const lib = useLibraryData();
  const shots = useShotData();
  const style = useStyleData();
  const { save: saveStyle, saving: styleSaving } = useStyleSave();
  const teks = style.data?.find((s) => s.field_key === "teks")?.body ?? "";
  const motionRaw = style.data?.find(
    (s) => s.field_key === MOTION_STYLE_KEY,
  )?.body;
  const motionPicks = parseMotionPicks(motionRaw);
  const motionSettings = parseMotionSettings(motionRaw);
  // Gaya baku as the render draft reads it (field_key → body): Atur starts from what the draft would draw.
  const gayaBlocks = Object.fromEntries(
    (style.data ?? []).map((s) => [s.field_key, s.body ?? ""]),
  );
  const pinnedTone = parseToneBody(
    style.data?.find((s) => s.field_key === "tone")?.body ?? "",
  );
  const { saveJob } = useShotSave();
  const refs = useMemo(() => data.data?.refs ?? [], [data.data]);
  const images = data.data?.images ?? {};
  const menus = lib.data?.menus ?? [];
  const locs = lib.data?.locations ?? [];
  const activeJobs = useMemo(
    () => splitJobs(shots.data?.jobs ?? []).active.filter((j) => !j.tetap),
    [shots.data],
  );

  const [sel, setSel] = useState<Sel>({ kind: "gaya" });
  const [jump, setJump] = useState<Jump | null>(null);
  const [styleEdit, setStyleEdit] = useState<{
    key: string;
    text: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [root, setRoot] = useState<ReferensiRoot>("checking");
  const [files, setFiles] = useState<string[]>([]);
  const { organizationId } = useOrgBootstrapPending();
  const devices = useAgentDevices();
  const laptops = useMemo<Laptop[]>(
    () =>
      (devices.data ?? [])
        .filter((d) => d.agent_devices)
        .map((d) => ({
          version: d.agent_devices!.agent_version,
          tools: d.agent_devices!.tools,
        })),
    [devices.data],
  );

  const flash = useCallback((t: string) => {
    setToast(t);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    if (!organizationId) {
      setRoot("offline");
      setFiles([]);
      return;
    }
    let cancelled = false;
    setRoot("checking");
    setFiles([]);
    void loadReferensiFolder(organizationId).then((result) => {
      if (cancelled) return;
      setRoot(result.root);
      setFiles(result.root === "ready" ? result.files : []);
    });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const referenceJobs = useReferenceJobs();
  const review = useReferenceReview();
  const reviewAction = async (kind: "approve" | "reanalyze", r: Reference) => {
    try {
      if (kind === "approve") {
        await review.approve(r.id);
        flash("Referensi disetujui.");
      } else {
        await review.reanalyze(r.id);
        flash(
          "Masuk antrean analisa ulang. Hasil lama tetap dipakai sampai yang baru jadi.",
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      flash(
        msg.includes("not_reported")
          ? "Video ini belum dilaporkan Synckerja Agent. Pastikan file-nya ada di folder referensi."
          : "Gagal menyimpan. Cek koneksi, lalu coba lagi.",
      );
    }
  };
  // Only once both the saved references and the Agent's jobs are in: before that every laptop file would briefly
  // look "belum dianalisa" (refs still empty) or lose its "antre analisa" status.
  const listReady =
    Boolean(data.data) &&
    (referenceJobs.data !== undefined || Boolean(referenceJobs.error));
  const pending = useMemo(
    () =>
      listReady ? pendingReferences(files, refs, referenceJobs.data ?? []) : [],
    [listReady, files, refs, referenceJobs.data],
  );
  const allBeats = useMemo(
    () => refs.flatMap((r) => r.beats.map((x) => ({ r, x }))),
    [refs],
  );
  const allMg = useMemo(
    () => refs.flatMap((r) => r.mg.map((x) => ({ r, x }))),
    [refs],
  );
  const current =
    sel.kind === "ref" ? (refs.find((r) => r.id === sel.id) ?? null) : null;

  const openRef = (r: Reference, j: Jump) => {
    setSel({ kind: "ref", id: r.id });
    setJump(j);
    if (j.loop) flash(`Muter berulang ${fmtT(j.loop[0])}–${fmtT(j.loop[1])}`);
  };

  const setJumpLoop = (j: Jump) => {
    setJump(j);
    if (j.loop) flash(`Muter berulang ${fmtT(j.loop[0])}–${fmtT(j.loop[1])}`);
  };

  // katalog.html beatPakai(): the visual becomes a new shot in an active Shot List job.
  const pakaiBeat = async (r: Reference, x: RefBeat, job: ShotJob) => {
    const m = x.sate.produk
      ? menus.find((q) => q.externalId === x.sate.produk)
      : null;
    const l = locs.find((q) => q.externalId === x.sate.lokasi);
    const fotos = [
      ...(m?.fotos[0] ? [m.fotos[0].file] : []),
      ...(l?.fotos ?? [])
        .filter((f) => (f.area ?? []).includes(x.sate.area))
        .slice(0, 1)
        .map((f) => f.file),
    ];
    try {
      const id = await saveJob<string>(job.id, (doc) => {
        const res = addShotFromReference(doc, {
          judul: `${x.peran} — ${x.sate.ide.slice(0, 48)}`,
          action: x.sate.action,
          menu: x.sate.produk,
          area: x.sate.area,
          lokasi: x.sate.lokasi,
          fotos,
          dari: `${r.id}#${x.index}`,
        });
        return { doc: res.doc, result: res.id };
      });
      flash(`Masuk ke ${job.judul} sebagai ${id}`);
    } catch (e) {
      flash(
        e instanceof Error && e.message === "changed_elsewhere"
          ? "Shot list barusan diubah di tempat lain. Udah dimuat ulang, klik Pakai lagi."
          : "Gagal masukin ke Shot List. Cek koneksi, lalu coba lagi.",
      );
    }
  };

  // katalog.html mgStd(): open the Gaya teks box with the new line added, for the user to clean up and save.
  const pinTone = async (r: Reference, tone: Tone) => {
    let next = { ...tone, sumber: r.id };
    if (root === "ready" && organizationId && r.file) {
      try {
        const hexes = await sampleFrameColorsFromUrl(
          referensiPlayUrl(organizationId, r.file),
          tone.at,
        );
        next = withMeasuredSwatches(next, hexes);
      } catch {
        next = { ...next, measured: false };
      }
    }
    try {
      const result = await saveStyle("tone", formatToneBody(next));
      flash(
        result === "saved"
          ? next.measured
            ? "Tone dipakai. Palet diukur dari frame."
            : "Tone dipakai. Palet masih perkiraan."
          : "Gaya baku barusan diubah di tempat lain. Muat ulang, lalu pakai lagi.",
      );
    } catch {
      flash("Gagal menyimpan tone. Cek koneksi, lalu coba lagi.");
    }
  };

  // A standard the Agent cannot render yet also opens one task "Bikin komponen motion: …" (once per name).
  const openComponentTask = async (
    r: Reference,
    m: RefMotion,
  ): Promise<"dibuat" | "sudah_ada" | "gagal"> => {
    if (!organizationId) return "gagal";
    const title = componentTaskTitle(m);
    try {
      const { data: existing, error: findError } = await supabase
        .from("daily_tasks")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("title", title)
        .neq("status", "completed")
        .limit(1);
      if (findError) throw findError;
      if (existing && existing.length > 0) return "sudah_ada";
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase.from("daily_tasks").insert({
        organization_id: organizationId,
        title,
        description: componentTaskDescription(r.judul, m),
        priority: "medium",
        status: "pending",
        created_by: auth.user?.id ?? null,
      });
      if (error) throw error;
      return "dibuat";
    } catch {
      return "gagal";
    }
  };

  /** A reference motion with no Agent component: its line goes into Gaya teks and a "Bikin komponen" task is made. */
  const makeStandard = async (r: Reference, m: RefMotion) => {
    setSel({ kind: "gaya" });
    setStyleEdit({ key: "teks", text: `${teks}\n${standardLine(r, m)}` });
    const task = await openComponentTask(r, m);
    flash(
      task === "dibuat"
        ? 'Baris baru ditambah di Gaya teks. Agent belum bisa bikin ini, jadi task "Bikin komponen" dibuat.'
        : task === "sudah_ada"
          ? 'Baris baru ditambah di Gaya teks. Task "Bikin komponen" untuk ini sudah ada.'
          : 'Baris baru ditambah di Gaya teks, tapi task "Bikin komponen" gagal dibuat. Coba lagi.',
    );
  };

  /** Makes a Hook / Subtitle component the brand's Motion standar (Gaya baku "motion", read by the render draft). */
  const makeComponentStandard = async (c: AgentComponent) => {
    if (!c.role) return;
    const role = MOTION_ROLES.find((x) => x.role === c.role)!;
    const before = agentComponent(motionPicks[c.role]);
    try {
      const res = await saveStyle(
        MOTION_STYLE_KEY,
        motionBody({ ...motionPicks, [c.role]: c.key }, motionSettings),
      );
      flash(
        res === "saved"
          ? `Standar ${role.label}: ${c.label}${before ? ` (sebelumnya ${before.label})` : ""}. Video berikutnya otomatis pakai ini.`
          : "Motion standar barusan diubah di tempat lain. Udah dimuat ulang, cek lalu pilih lagi.",
      );
    } catch {
      flash("Gagal simpan Motion standar. Cek koneksi, lalu coba lagi.");
    }
  };

  /** Bank Motion Graphic → Atur: save the tuning and make the component the standard of its role. */
  const tuneComponent = async (
    c: AgentComponent,
    tuning: Record<string, StyleTuning>,
  ): Promise<boolean> => {
    const role = c.role ? MOTION_ROLES.find((x) => x.role === c.role)! : null;
    try {
      const res = await saveStyle(
        MOTION_STYLE_KEY,
        motionBody(c.role ? { ...motionPicks, [c.role]: c.key } : motionPicks, {
          ...motionSettings,
          [c.key]: tuning,
        }),
      );
      flash(
        res !== "saved"
          ? "Motion standar barusan diubah di tempat lain. Udah dimuat ulang, buka Atur lagi."
          : role
            ? `Setelan ${c.label} disimpan dan jadi standar ${role.label}. Video berikutnya otomatis pakai ini.`
            : `Setelan ${c.label} disimpan. Video berikutnya otomatis pakai ini.`,
      );
      return res === "saved";
    } catch {
      flash("Gagal simpan setelan. Cek koneksi, lalu coba lagi.");
      return false;
    }
  };

  const beatCard = (r: Reference, x: RefBeat, inBank: boolean) => (
    <BeatCard
      key={`${r.id}-b${x.index}`}
      reference={r}
      beat={x}
      image={x.thumbPath ? images[x.thumbPath] : undefined}
      showSource={inBank}
      menus={menus}
      locs={locs}
      jobs={activeJobs}
      onSeek={() => {
        const end = x.b > x.a ? x.b : x.a + 2;
        openRef(r, { t: x.a, loop: [x.a, end], key: Date.now() });
      }}
      onUse={(job) => void pakaiBeat(r, x, job)}
      onNoJob={() => flash("Belum ada job aktif di Shot List")}
    />
  );
  const motionCard = (r: Reference, x: RefMotion, inBank: boolean) => (
    <MotionCard
      key={`${r.id}-m${x.index}`}
      reference={r}
      motion={x}
      image={x.thumbPath ? images[x.thumbPath] : undefined}
      sample={x.samplePath ? images[x.samplePath] : undefined}
      showSource={inBank}
      status={motionStatus(x, laptops)}
      onLoop={() => openRef(r, { t: x.a, loop: [x.a, x.b], key: Date.now() })}
      picks={motionPicks}
      saving={styleSaving}
      onStandard={() => void makeStandard(r, x)}
      onComponentStandard={(c) => void makeComponentStandard(c)}
    />
  );

  const isOn = (s: Sel) => JSON.stringify(s) === JSON.stringify(sel);

  return (
    <>
      <header className="ck-head">
        {headLeft}
        <div className="top-r">
          <span className="live">
            <span
              className={root === "ready" ? "livok" : "livno"}
              title="Video referensi diputar dari folder organisasi di Synckerja Agent"
            >
              {root === "ready" ? "● " : ""}
              {referensiRootLabel(root)}
            </span>
          </span>
        </div>
      </header>
      <div className="pmw ref">
        <div className="pml ref-list">
          <div className="ref-list-top">
            <div className="lh">
              <span>Referensi</span>
            </div>
          </div>
          <div className="ref-rows seamless-scroll">
            <div
              className={"ref-pin" + (isOn({ kind: "gaya" }) ? " on" : "")}
              onClick={() => setSel({ kind: "gaya" })}
            >
              <b title="Gaya baku">★ Gaya baku</b>
              <span className="ref-meta">rangkuman semua referensi</span>
            </div>
            <div
              className={"ref-pin" + (isOn({ kind: "mg" }) ? " on" : "")}
              onClick={() => setSel({ kind: "mg" })}
            >
              <b title="Bank Motion Graphic">★ Bank Motion Graphic</b>
              <span className="ref-meta">
                {data.data
                  ? `${allMg.length} motion graphic dari semua referensi`
                  : "memuat…"}
              </span>
            </div>
            <div
              className={"ref-pin" + (isOn({ kind: "bank" }) ? " on" : "")}
              onClick={() => setSel({ kind: "bank" })}
            >
              <b title="Bank Visual">★ Bank Visual</b>
              <span className="ref-meta">
                {data.data
                  ? `${allBeats.length} visual dari semua referensi`
                  : "memuat…"}
              </span>
            </div>
            <div className="ref-gap" aria-hidden />
            {data.isPending ? <div className="loading">Memuat…</div> : null}
            {data.error ? (
              <div className="empty">
                Gagal memuat. Coba muat ulang halaman.
              </div>
            ) : null}
            {refs.map((r) => (
              <div
                key={r.id}
                className={
                  "ref-row" + (isOn({ kind: "ref", id: r.id }) ? " on" : "")
                }
                onClick={() => openRef(r, { t: 0 })}
              >
                <span className="ref-title" title={r.judul}>
                  {r.judul}
                </span>
                <span className="ref-meta">
                  {fmtT(r.durasi)} · {r.adaVo ? "ada VO" : "tanpa VO"} ·{" "}
                  {r.bahasa}
                </span>
                {(() => {
                  const again = reanalysisState(r, referenceJobs.data ?? []);
                  if (again?.busy) {
                    return (
                      <span className="badge-new">
                        <span className="spin" aria-hidden />
                        {again.label}
                      </span>
                    );
                  }
                  return r.status === "draft" ? (
                    <span
                      className="badge-new"
                      title="Hasil analisa AI, belum dicek"
                    >
                      draft
                    </span>
                  ) : null;
                })()}
              </div>
            ))}
            {pending.map((p) => (
              <div
                key={p.file}
                className={
                  "ref-row" + (isOn({ kind: "new", file: p.file }) ? " on" : "")
                }
                onClick={() => setSel({ kind: "new", file: p.file })}
              >
                <span className="ref-title" title={p.file}>
                  {p.file}
                </span>
                <span className="badge-new" title={p.error ?? undefined}>
                  {p.status === "running" ? (
                    <span className="spin" aria-hidden />
                  ) : null}
                  {pendingLabel(p.status)}
                </span>
              </div>
            ))}
            <div className="hint2 ref-foot">
              Taruh video baru di folder referensi organisasi pada Synckerja
              Agent, terus minta Claude: <b>"analisa referensi baru"</b>.
            </div>
          </div>
        </div>
        <div className="pmr">
          {sel.kind === "gaya" ? (
            <StyleBoxes
              edit={styleEdit}
              setEdit={setStyleEdit}
              onSaved={flash}
              motion={MOTION_ROLES.map(({ role, label }) => ({
                label,
                pick: agentComponent(motionPicks[role])?.label ?? null,
              }))}
              onOpenMotion={() => setSel({ kind: "mg" })}
            />
          ) : sel.kind === "bank" ? (
            <>
              <h2>★ Bank Visual</h2>
              <div className="sub">
                Semua visual menarik dari referensi, dikelompokkan per peran.
                Klik gambar buat lihat di videonya, klik{" "}
                <b>Pakai di Shot List</b> buat masukin ke job.
              </div>
              {!activeJobs.length ? (
                <div className="note">
                  Belum ada job aktif di Shot List, jadi tombol Pakai belum bisa
                  dipakai.
                </div>
              ) : null}
              {PERAN.map(
                (p) => [p, allBeats.filter((o) => o.x.peran === p)] as const,
              )
                .filter(([, v]) => v.length)
                .map(([p, v]) => (
                  <div key={p}>
                    <div className="gt" style={{ marginTop: 14 }}>
                      {p} ({v.length})
                    </div>
                    {v.map((o) => beatCard(o.r, o.x, true))}
                  </div>
                ))}
            </>
          ) : sel.kind === "mg" ? (
            <MotionBank
              laptops={laptops}
              all={allMg}
              picks={motionPicks}
              saving={styleSaving}
              onStandard={(c) => void makeComponentStandard(c)}
              settings={motionSettings}
              gaya={gayaBlocks}
              onTune={tuneComponent}
              card={(r, x) => motionCard(r, x, true)}
            />
          ) : sel.kind === "new" ? (
            <>
              <h2>{sel.file}</h2>
              <div className="sub">
                Belum dianalisa. Minta Claude: <b>"analisa referensi baru"</b>.
              </div>
              <div className="refw">
                <RefVideo
                  file={sel.file}
                  organizationId={organizationId ?? null}
                  root={root}
                  jump={null}
                />
              </div>
            </>
          ) : current ? (
            <>
              <h2>{current.judul}</h2>
              <div className="sub">
                {current.kreator} · {fmtT(current.durasi)} ·{" "}
                {current.adaVo ? "ada VO" : "tanpa VO"}
                {current.status === "approved" &&
                current.canReanalyze &&
                !reanalysisState(current, referenceJobs.data ?? []) ? (
                  <ReanalyzeLink
                    key={current.id}
                    busy={review.busy === current.id}
                    onConfirm={() => void reviewAction("reanalyze", current)}
                  />
                ) : null}
              </div>
              <ReviewBar
                r={current}
                reanalysis={reanalysisState(current, referenceJobs.data ?? [])}
                busy={review.busy === current.id}
                onApprove={() => void reviewAction("approve", current)}
                onReanalyze={() => void reviewAction("reanalyze", current)}
              />
              <RefDetail
                r={current}
                aside={
                  <ClaimBox
                    r={current}
                    onSeek={(t) =>
                      setJumpLoop({ t, loop: [t, t + 4], key: Date.now() })
                    }
                  />
                }
                organizationId={organizationId ?? null}
                root={root}
                jump={jump}
                setJump={setJumpLoop}
                beatCard={(x) => beatCard(current, x, false)}
                motionCard={(x) => motionCard(current, x, false)}
                tonePinned={pinnedTone?.sumber === current.id}
                pinning={styleSaving}
                onPinTone={(tone) => void pinTone(current, tone)}
              />
            </>
          ) : (
            <div className="sub">Pilih referensi di kiri.</div>
          )}
          {toast ? <div className="toast">{toast}</div> : null}
        </div>
      </div>
    </>
  );
}

/** Draft / approved state of one reference and the "Analisa ulang" button. */
export function ReviewBar({
  r,
  reanalysis,
  busy,
  onApprove,
  onReanalyze,
}: {
  r: Reference;
  reanalysis: { label: string; busy: boolean; error: string | null } | null;
  busy: boolean;
  onApprove: () => void;
  onReanalyze: () => void;
}) {
  // Approved references show nothing, unless a new analysis of them is queued, running or failed.
  if (r.status === "approved" && !reanalysis) return null;
  // While it is being analysed again: only the status, no buttons (the old result stays until the new one is in).
  if (reanalysis?.busy) {
    return (
      <div className="note ref-review" role="status">
        <span className="spin" aria-hidden />
        <b>Menganalisa ulang</b>: hasil di bawah masih yang lama, otomatis
        diganti begitu analisa baru selesai.
      </div>
    );
  }
  return (
    <div className="note ref-review">
      {r.status === "draft" ? (
        <>
          <b>Draft</b>: hasil analisa AI, belum dicek. Cek struktur, VO, dan
          klaimnya dulu.{" "}
          <button
            type="button"
            className="pb"
            disabled={busy}
            onClick={onApprove}
          >
            Setujui
          </button>
        </>
      ) : null}{" "}
      {reanalysis ? (
        <span className="badge-new" title={reanalysis.error ?? undefined}>
          {reanalysis.label}
        </span>
      ) : null}{" "}
      <button
        type="button"
        className="mini"
        disabled={busy || !r.canReanalyze || Boolean(reanalysis?.busy)}
        title={
          r.canReanalyze
            ? "Analisa video ini lagi dari awal"
            : "Video ini belum dilaporkan Synckerja Agent"
        }
        onClick={onReanalyze}
      >
        Analisa ulang
      </button>
    </div>
  );
}

/** Claims to check before approving, and the analysis notes. Each second jumps the video there. */
export function ClaimBox({
  r,
  onSeek,
}: {
  r: Reference;
  onSeek: (t: number) => void;
}) {
  if (!r.klaim.length && !r.catatan.length) return null;
  return (
    <div className="ref-claims">
      {r.klaim.length ? (
        <>
          <div className="gt">Klaim perlu dicek ({r.klaim.length})</div>
          <ul className="rl">
            {r.klaim.map((k, i) => (
              <li key={i} className="ref-claim">
                <button
                  type="button"
                  className="rt linkish"
                  onClick={() => onSeek(k.detik)}
                  title="Putar bagian ini"
                >
                  {fmtT(k.detik)}
                </button>
                <span className="ref-claim-text">
                  <b>"{k.teks}"</b>
                  {k.alasan ? (
                    <span className="hint2 inl"> — {k.alasan}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {r.catatan.length ? (
        <>
          <div
            className="gt"
            style={r.klaim.length ? { marginTop: 10 } : undefined}
          >
            Catatan analisa
          </div>
          <ul className="rl">
            {r.catatan.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/**
 * Quiet "Analisa ulang" for an approved reference, in its info line. It spends Anthropic credit and replaces the
 * approved text with a new draft, so it asks once inline (Ya / Batal) instead of running on the first click.
 */
export function ReanalyzeLink({
  busy,
  onConfirm,
}: {
  busy: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <>
        <span className="ref-relink-sep" aria-hidden>
          ·
        </span>
        <button
          type="button"
          className="ref-relink"
          disabled={busy}
          onClick={() => setAsking(true)}
        >
          Analisa ulang
        </button>
      </>
    );
  }
  return (
    <>
      <span className="ref-relink-sep" aria-hidden>
        ·
      </span>
      <span
        className="ref-relink-ask"
        role="group"
        aria-label="Konfirmasi analisa ulang"
      >
        Ganti hasil ini dengan analisa baru (jadi draft)?
        <button
          type="button"
          className="ref-relink strong"
          disabled={busy}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          Ya, analisa ulang
        </button>
        <button
          type="button"
          className="ref-relink"
          onClick={() => setAsking(false)}
        >
          Batal
        </button>
      </span>
    </>
  );
}
