/** Visual (beat) and motion graphic cards, ported from katalog.html beatCard() and mgCard(). */
import { useState } from "react";
import type { LocationItem, MenuItem } from "../library/libraryData";
import type { ShotJob } from "../shots/shotData";
import { componentGaps, componentPreview, MOTION_ROLES, type AgentComponent, type MotionPicks, type MotionStatus } from "./agentComponents";
import { fmtT, type RefBeat, type RefMotion, type Reference } from "./referenceData";

export function BeatCard({
  reference: r,
  beat: x,
  image,
  showSource,
  menus,
  locs,
  jobs,
  onSeek,
  onUse,
  onNoJob,
}: {
  reference: Reference;
  beat: RefBeat;
  image?: string;
  showSource: boolean;
  menus: MenuItem[];
  locs: LocationItem[];
  /** active Shot List jobs a visual can go into */
  jobs: ShotJob[];
  onSeek: () => void;
  onUse: (job: ShotJob) => void;
  onNoJob: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [jobId, setJobId] = useState("");
  const m = x.sate.produk ? menus.find((q) => q.externalId === x.sate.produk) : null;
  const l = locs.find((q) => q.externalId === x.sate.lokasi);
  const role = x.hook && x.peran !== "Hook" ? `${x.peran} · HOOK` : x.peran;

  const use = () => {
    if (!jobs.length) return onNoJob();
    if (jobs.length === 1) return onUse(jobs[0]);
    setJobId(jobs[0]?.id ?? "");
    setPicking(true);
  };

  return (
    <div className="bt">
      {image ? (
        <img src={image} alt="" onClick={onSeek} title="Putar berulang bagian ini" />
      ) : (
        <div className="noimg" onClick={onSeek} title="Putar berulang bagian ini" />
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <span className={"tg" + (x.hook ? " hk" : "")}>{role}</span>
        {x.jenis ? <span className="tg">{x.jenis}</span> : null}
        <span className="rt">
          {fmtT(x.a)}–{fmtT(x.b)}
        </span>
        {showSource ? <span className="hint2 inl">· {r.judul}</span> : null}
        <div style={{ marginTop: 4 }}>{x.visual}</div>
        <div className="hint2 tight">Kenapa: {x.kenapa}</div>
        <div className="sa">
          <b>Buat brand ini:</b> {x.sate.ide || "belum ada ide"}
          {m || l || x.sate.area ? (
            <>
              <br />
              <span className="hint2 inl">{[m ? m.nama : "tanpa produk", l?.nama, x.sate.area].filter(Boolean).join(" · ")}</span>
            </>
          ) : null}
          {x.sate.action ? (
            <details>
              <summary>Action prompt (Flow)</summary>
              <pre>{x.sate.action}</pre>
            </details>
          ) : null}
          {picking ? (
            <div className="pick">
              <span>Masukin ke job:</span>
              <select value={jobId} onChange={(e) => setJobId(e.target.value)}>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.judul}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="mini"
                onClick={() => {
                  const j = jobs.find((q) => q.id === jobId);
                  if (j) onUse(j);
                  setPicking(false);
                }}
              >
                Masukin
              </button>
              <button type="button" className="mini" onClick={() => setPicking(false)}>
                Batal
              </button>
            </div>
          ) : (
            <button type="button" className="mini" onClick={use}>
              ＋ Pakai di Shot List
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function MotionCard({
  reference: r,
  motion: x,
  image,
  sample,
  showSource,
  status,
  picks,
  saving,
  onLoop,
  onStandard,
  onComponentStandard,
}: {
  reference: Reference;
  motion: RefMotion;
  image?: string;
  sample?: string;
  showSource: boolean;
  status: MotionStatus;
  picks?: MotionPicks;
  saving?: boolean;
  onLoop: () => void;
  /** No Agent component yet: Gaya teks line + "Bikin komponen" task. */
  onStandard: () => void;
  /** Make the nearest Hook / Subtitle component the Motion standar. */
  onComponentStandard?: (c: AgentComponent) => void;
}) {
  const f = x.font;
  const nearest = status.state === "belum" ? null : status.component;
  // The analyzer's own list wins (it compared against what the Agent renders); older documents are guessed.
  const fromAnalysis = Boolean(nearest && x.beda && x.komponen === nearest.key);
  const gaps = nearest ? (fromAnalysis ? x.beda! : componentGaps(x, nearest.key)) : [];
  const pv = nearest ? componentPreview(nearest.key) : null;
  return (
    <div className="bt mgc">
      {image ? (
        <img src={image} alt="" onClick={onLoop} title="Putar berulang di momen ini" />
      ) : (
        <div className="noimg" onClick={onLoop} title="Putar berulang di momen ini" />
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <span className="tg hk">{x.jenis}</span>
        <span className="rt">
          {fmtT(x.a)}–{fmtT(x.b)}
        </span>
        {showSource ? <span className="hint2 inl">· {r.judul}</span> : null}{" "}
        <MotionStatusBadge status={status} />
        <div style={{ marginTop: 4 }}>
          <b>{x.nama}</b>
        </div>
        <div style={{ marginTop: 2 }}>{x.deskripsi}</div>
        <div className="anim">
          <b>Animasi:</b> {x.animasi}
        </div>
        {f ? (
          <div className="fnt">
            <b>Font:</b> {f.asli} → mirip <b>{f.mirip.join(" / ")}</b> (gratis)
            {f.warna.map((c) => (
              <span key={c} className="sw" style={{ background: c }} title={c} />
            ))}
            {f.catatan ? (
              <>
                <br />
                <span className="hint2 inl">{f.catatan}</span>
              </>
            ) : null}
          </div>
        ) : null}
        <div className="hint2 tight">Kenapa: {x.kenapa}</div>
        {x.cara ? (
          <div className="anim">
            <b>Cara bikin:</b> {x.cara}
          </div>
        ) : null}
        <div className="sa" style={{ display: "flex", gap: 10 }}>
          {pv ? (
            <video className="smp" src={pv.video} poster={pv.poster} autoPlay muted loop playsInline preload="metadata" title="Hasil render Agent untuk komponen ini" />
          ) : sample ? (
            <img className="smp" src={sample} alt="" onClick={() => window.open(sample, "_blank", "noopener")} title="Contoh versi brand ini" />
          ) : null}
          <div style={{ flex: 1, minWidth: 0 }}>
            {nearest ? (
              <>
                <b>Paling mirip di Agent:</b> {nearest.label}
                <br />
                {gaps.length ? (
                  <span className="hint2 inl">Bedanya: {gaps.join("; ")}.</span>
                ) : (
                  <span className="hint2 inl">
                    {fromAnalysis ? "Menurut analisa: nggak ada beda besar." : "Nggak kelihatan beda besar dari deskripsinya. Cek videonya."}
                  </span>
                )}
              </>
            ) : (
              <>
                <b>Belum ada di Agent.</b> <span className="hint2 inl">Jadiin standar bakal bikin task &quot;Bikin komponen&quot;.</span>
              </>
            )}
            <div style={{ marginTop: 6 }}>
              <b>Buat brand ini:</b> {x.sate}
            </div>
            <div style={{ marginTop: 6 }}>
              <StandardAction nearest={nearest} picks={picks} saving={saving} onStandard={onStandard} onComponentStandard={onComponentStandard} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StandardAction({
  nearest,
  picks,
  saving,
  onStandard,
  onComponentStandard,
}: {
  nearest: AgentComponent | null;
  picks?: MotionPicks;
  saving?: boolean;
  onStandard: () => void;
  onComponentStandard?: (c: AgentComponent) => void;
}) {
  if (!nearest)
    return (
      <button type="button" className="mini" onClick={onStandard}>
        🛠 Jadiin standar + bikin komponen
      </button>
    );
  const role = MOTION_ROLES.find((r) => r.role === nearest.role);
  if (!role) return <span className="hint2 inl">Otomatis dipakai untuk {nearest.auto}.</span>;
  if (picks?.[role.role] === nearest.key) return <span className="st ok">✓ Standar {role.label}</span>;
  return (
    <button type="button" className="mini" disabled={saving || !onComponentStandard} onClick={() => onComponentStandard?.(nearest)}>
      ★ Jadiin standar {role.label}: {nearest.label}
    </button>
  );
}

/** ✅ Bisa dirender / ⬆ Perlu update Agent / ⚙ Perlu setup laptop / 🛠 Belum ada di Agent. */
export function MotionStatusBadge({ status }: { status: MotionStatus }) {
  if (status.state === "bisa")
    return (
      <span className="st ok" title={`Komponen Agent: ${status.component.label} (sejak v${status.component.since})`}>
        ✅ Bisa dirender
      </span>
    );
  if (status.state === "update")
    return (
      <span className="st w" title={`Butuh Agent v${status.component.since}, laptop masih v${status.agentVersion}`}>
        ⬆ Perlu update Agent
      </span>
    );
  if (status.state === "setup")
    return (
      <span className="st w" title={`Komponen ada, tapi laptop belum siap. Kurang: ${status.missing.join(", ")} (model diunduh otomatis saat Agent nganggur; cek Self-check di tab Agent)`}>
        ⚙ Perlu setup laptop
      </span>
    );
  return (
    <span className="st w" title="Synckerja Agent belum punya komponen untuk motion ini">
      🛠 Belum ada di Agent
    </span>
  );
}
