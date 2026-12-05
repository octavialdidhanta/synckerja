/** One reference (video left, analysis right) and the motion graphic bank, ported from katalog.html refDetail() / mgBank(). */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  AGENT_COMPONENTS,
  agentComponent,
  componentFor,
  componentPreview,
  componentStatus,
  COMPONENT_GROUPS,
  COMPONENT_SOURCES,
  componentSource,
  bankComponents,
  filterComponents,
  type AgentComponent,
  type ComponentGroup,
  type ComponentSource,
  type Laptop,
  type MotionPicks,
  type MotionSettings,
  type StyleTuning,
  type MotionStatus,
  MOTION_ROLES,
} from "./agentComponents";
import { brandComponentStyles } from "../../../services/mcp/src/tools/render/gayaStyles";
import { MotionStatusBadge } from "./ReferenceCards";
import type { TextItem, TextStyle } from "./agentReel/AgentReel";
import { savedPreview, type ManifestComponent } from "./tuning";

const ComponentTuner = lazy(() => import("./ComponentTuner"));
const LivePreview = lazy(() => import("./LivePreview"));

/** The Agent preview manifest (styles, texts, settings per component), fetched once when Atur opens. */
let manifestLoad: Promise<ManifestComponent[]> | null = null;
function loadManifest(): Promise<ManifestComponent[]> {
  manifestLoad ??= fetch("/agent-previews/manifest.json")
    .then((r) => (r.ok ? r.json() : { components: [] }))
    .then((m: { components?: ManifestComponent[] }) => m.components ?? [])
    .catch(() => {
      manifestLoad = null;
      return [];
    });
  return manifestLoad;
}
import {
  fmtT,
  type RefBeat,
  type RefMotion,
  type Reference,
} from "./referenceData";
import {
  probeReferensi,
  referensiFileError,
  referensiPlayUrl,
  referensiRootLabel,
  type ReferensiRoot,
} from "./referensiPlay";
import type { Tone } from "./tone";
/** `key` forces re-apply when the same segment is clicked again (katalog.html loopR). */
export type Jump = { t: number; loop?: [number, number]; key?: number };

/** Snap back to the loop start this many seconds before the end. Default matches katalog.html. */
export function loopSeekTo(
  currentTime: number,
  seg: [number, number] | null,
  lead = 0.05,
): number | null {
  if (!seg) return null;
  const [start, end] = seg;
  if (!(end > start)) return null;
  if (currentTime >= end - lead) return start;
  return null;
}

/** Plays a reference file from the Agent; seeks or loops whenever `jump` changes (katalog.html seekR / loopR). */
export function RefVideo({
  file,
  organizationId,
  root,
  jump,
  onHeight,
}: {
  file: string;
  organizationId: string | null;
  root: ReferensiRoot;
  jump: Jump | null;
  onHeight?: (h: number) => void;
}) {
  const loop = useRef<[number, number] | null>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [src, setSrc] = useState<{ file: string; url: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const attachVideo = (el: HTMLVideoElement | null) => {
    setVideoEl(el);
  };

  useEffect(() => {
    if (root !== "ready" || !organizationId || !file) {
      setSrc(null);
      setErr(null);
      return;
    }
    let cancelled = false;
    setErr(null);
    setSrc(null);
    void probeReferensi(organizationId, file).then((probe) => {
      if (cancelled) return;
      const message = referensiFileError(probe);
      if (message) setErr(message);
      else setSrc({ file, url: referensiPlayUrl(organizationId, file) });
    });
    return () => {
      cancelled = true;
    };
  }, [root, organizationId, file]);

  // Keep loop range on a ref so the native timeupdate handler always sees the latest segment.
  useEffect(() => {
    loop.current = jump?.loop ?? null;
  }, [jump]);

  // katalog.html loopR / seekR: native timeupdate + seek/play whenever jump (or the <video>) changes.
  useEffect(() => {
    const v = videoEl;
    if (!v || !jump || src?.file !== file) return;

    const onTime = () => {
      const next = loopSeekTo(v.currentTime, loop.current);
      if (next != null) v.currentTime = next;
    };

    const apply = () => {
      loop.current = jump.loop ?? null;
      try {
        v.currentTime = jump.t;
      } catch {
        /* ignore seek errors before ready */
      }
      void v.play().catch(() => undefined);
    };

    v.addEventListener("timeupdate", onTime);
    if (v.readyState >= 1) apply();
    else v.addEventListener("loadedmetadata", apply, { once: true });

    return () => {
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("loadedmetadata", apply);
    };
  }, [jump, jump?.key, videoEl, src?.file, file]);

  useEffect(() => {
    if (!onHeight || !videoEl) return;
    const report = () => {
      const h = videoEl.offsetHeight;
      if (h > 50) onHeight(h);
    };
    report();
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(report) : null;
    ro?.observe(videoEl);
    window.addEventListener("resize", report);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", report);
    };
  }, [onHeight, videoEl, src?.url]);

  const ready = root === "ready" && src?.file === file && !err;
  if (!ready) {
    const msg: React.ReactNode =
      err ?? (root === "ready" ? "Membuka video…" : referensiRootLabel(root));
    // One wrapper so the text and button stack inside the flex box instead of becoming columns.
    return (
      <div className="rvph">
        <div>{msg}</div>
      </div>
    );
  }

  return (
    <video
      ref={attachVideo}
      src={src!.url}
      controls
      playsInline
      preload="metadata"
      onLoadedMetadata={(e) => onHeight?.(e.currentTarget.offsetHeight)}
    />
  );
}

function ToneBlock({
  tone,
  folderReady,
  pinned,
  pinning,
  onPin,
}: {
  tone: Tone | null;
  folderReady: boolean;
  pinned: boolean;
  pinning: boolean;
  onPin?: (tone: Tone) => void;
}) {
  return (
    <>
      <div className="gt" style={{ marginTop: 12 }}>
        Tone visual
      </div>
      {tone ? (
        <div className="rbox tone-card">
          <p className="tone-lines">
            <b>UGC.</b> {tone.ugc || "—"}
          </p>
          <p className="tone-lines">
            <b>Sinematik.</b> {tone.cine || "—"}
          </p>
          {tone.jaga ? <p className="tone-lines">{tone.jaga}</p> : null}
          {tone.swatches.length ? (
            <div className="tone-swatches">
              {tone.swatches.map((s) => (
                <span key={s.hex + s.nama} className="tone-swatch">
                  <i style={{ background: s.hex }} />
                  {s.nama}
                </span>
              ))}
            </div>
          ) : null}
          {tone.aksen ? (
            <p className="tone-lines">
              <span className="tone-swatch">
                <i style={{ background: tone.aksen }} />
                Usulan warna teks {tone.aksen}
              </span>
            </p>
          ) : null}
          <p className="hint2">
            {folderReady
              ? "Palet perkiraan. Pakai tone ini mengukur ulang dari frame video."
              : "Palet perkiraan. Agent harus jalan dan folder referensi sudah diatur untuk mengukur dari frame."}
          </p>
          <div className="tone-actions">
            <button
              type="button"
              className="pb"
              disabled={pinning || !onPin}
              onClick={() => onPin?.(tone)}
            >
              {pinning
                ? "Menyimpan…"
                : pinned
                  ? "Tone ini dipakai"
                  : "Pakai tone ini"}
            </button>
          </div>
        </div>
      ) : (
        <div className="hint2">
          Belum ada. Minta Claude: <b>analisa tone visual referensi ini</b>.
        </div>
      )}
    </>
  );
}

export function RefDetail({
  r,
  organizationId,
  root,
  jump,
  setJump,
  beatCard,
  motionCard,
  tonePinned = false,
  pinning = false,
  onPinTone,
  aside,
}: {
  r: Reference;
  organizationId: string | null;
  root: ReferensiRoot;
  jump: Jump | null;
  setJump: (j: Jump) => void;
  beatCard: (x: RefBeat) => React.ReactNode;
  motionCard: (x: RefMotion) => React.ReactNode;
  tonePinned?: boolean;
  pinning?: boolean;
  onPinTone?: (tone: Tone) => void;
  /** Shown first in the column next to the video (claims to check). */
  aside?: React.ReactNode;
}) {
  // katalog.html fitR(): the right column scrolls inside the video's height.
  const [h, setH] = useState<number | null>(null);
  /** Seek + loop only that segment until the user picks another (katalog.html loopR). */
  const loopPart = (a: number, b: number) => {
    const end = b > a ? b : a + 2;
    setJump({ t: a, loop: [a, end], key: Date.now() });
  };
  return (
    <div className="refw">
      <RefVideo
        file={r.file}
        organizationId={organizationId}
        root={root}
        jump={jump}
        onHeight={(v) => v > 50 && setH(v)}
      />
      <div className="rcol" style={h ? { maxHeight: h } : undefined}>
        {aside}
        <div className="gt">Struktur</div>
        {r.struktur.map((s, i) => (
          <div
            key={i}
            className="rs"
            onClick={() => loopPart(s.a, s.b)}
            title="Putar berulang bagian ini"
          >
            <span className="rt">
              {fmtT(s.a)}–{fmtT(s.b)}
            </span>
            <b>{s.bagian}</b>
            <br />
            {s.isi}
          </div>
        ))}
        <div className="gt" style={{ marginTop: 12 }}>
          Teks VO {r.vo.length ? "(klik buat ulang bagian itu)" : ""}
        </div>
        {r.vo.length ? (
          <div className="rvo">
            {r.vo.map((v, i) => {
              const next = r.vo[i + 1];
              const end =
                v.b > v.a ? v.b : next && next.a > v.a ? next.a : v.a + 2;
              return (
                <div
                  key={i}
                  onClick={() => loopPart(v.a, end)}
                  title="Putar berulang baris ini"
                >
                  <span className="rt">{fmtT(v.a)}</span>
                  {v.t}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rbox">Video ini tanpa VO, cuma musik/suara asli.</div>
        )}
        <div className="gt" style={{ marginTop: 12 }}>
          Kenapa bagus
        </div>
        <ul className="rl">
          {r.kenapa.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
        <div className="gt" style={{ marginTop: 12 }}>
          Gaya editing
        </div>
        <ul className="rl">
          {r.editing.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
        <ToneBlock
          tone={r.tone}
          folderReady={root === "ready"}
          pinned={tonePinned}
          pinning={pinning}
          onPin={onPinTone}
        />
        {r.beats.length ? (
          <>
            <div className="gt" style={{ marginTop: 12 }}>
              Visual menarik ({r.beats.length})
            </div>
            {r.beats.map((x) => beatCard(x))}
          </>
        ) : null}
        <div className="gt" style={{ marginTop: 12 }}>
          Motion graphic ({r.mg.length})
        </div>
        {r.mg.length ? (
          r.mg.map((x) => motionCard(x))
        ) : (
          <div className="hint2">
            Belum dianalisa. Minta Claude:{" "}
            <b>"analisa motion graphic referensi ini"</b>.
          </div>
        )}
      </div>
    </div>
  );
}

export function MotionBank({
  laptops,
  all,
  picks,
  saving,
  onStandard,
  settings = {},
  gaya,
  onTune,
  card,
}: {
  laptops: Laptop[];
  all: Array<{ r: Reference; x: RefMotion }>;
  picks: MotionPicks;
  saving: boolean;
  onStandard: (c: AgentComponent) => void;
  /** Tuned values per component (Gaya baku motion.settings). */
  settings?: MotionSettings;
  /** Gaya baku blocks (field_key → body), for Atur's starting styles. */
  gaya?: Record<string, string>;
  /** Save the tuning of a component and make it the standard of its role. */
  onTune?: (
    c: AgentComponent,
    tuning: Record<string, StyleTuning>,
  ) => Promise<boolean>;
  card: (r: Reference, x: RefMotion) => React.ReactNode;
}) {
  const usedBy = new Map<string, number>();
  const backlog: Array<{ r: Reference; x: RefMotion }> = [];
  for (const o of all) {
    const key = componentFor(o.x);
    if (key && agentComponent(key)) usedBy.set(key, (usedBy.get(key) ?? 0) + 1);
    else backlog.push(o);
  }
  const behindComp = agentComponent("behind_person");
  const mattingReady = Boolean(
    behindComp && componentStatus(behindComp, laptops).state === "bisa",
  );
  // The brand's own version on the cards: manifest samples + Gaya baku + saved Atur (loaded once).
  const [entries, setEntries] = useState<ManifestComponent[]>([]);
  useEffect(() => {
    let alive = true;
    void loadManifest().then((list) => alive && setEntries(list));
    return () => {
      alive = false;
    };
  }, []);
  const [tune, setTune] = useState<{
    c: AgentComponent;
    entry: ManifestComponent;
  } | null>(null);
  const [tuneErr, setTuneErr] = useState<string | null>(null);
  const openTune = async (c: AgentComponent) => {
    setTuneErr(null);
    const entry = (await loadManifest()).find(
      (e) => e.key === c.key && Array.isArray(e.settings),
    );
    if (entry) setTune({ c, entry });
    else
      setTuneErr(
        `Setelan ${c.label} belum bisa dimuat. Coba muat ulang halaman.`,
      );
  };
  const livePreview = (c: AgentComponent) => {
    const entry = entries.find(
      (e) => e.key === c.key && Array.isArray(e.settings),
    );
    const brand = brandComponentStyles(gaya ?? {}, c.key);
    if (!entry || !brand) return null;
    return {
      seconds: entry.seconds,
      ...savedPreview(entry, settings[c.key], brand),
    };
  };
  const cardOf = (c: AgentComponent) => (
    <ComponentCard
      key={c.key}
      component={c}
      status={componentStatus(c, laptops)}
      used={usedBy.get(c.key) ?? 0}
      isStandard={Boolean(c.role && picks[c.role] === c.key)}
      saving={saving}
      onStandard={() => onStandard(c)}
      onTune={
        onTune && (c.role || brandComponentStyles(gaya ?? {}, c.key))
          ? () => void openTune(c)
          : undefined
      }
      tuned={Boolean(settings[c.key] && Object.keys(settings[c.key]!).length)}
      live={livePreview(c)}
    />
  );
  const [group, setGroup] = useState<ComponentGroup | null>(null);
  const [source, setSource] = useState<ComponentSource | null>(null);
  const bank = bankComponents(AGENT_COMPONENTS, picks);
  const shown = filterComponents(bank, group, source);
  const groupCount = (g: ComponentGroup | null) =>
    filterComponents(bank, g, source).length;
  const sourceCount = (src: ComponentSource | null) =>
    filterComponents(bank, group, src).length;
  const chip = (
    on: boolean,
    label: string,
    count: number,
    pick: () => void,
  ) => (
    <button
      key={label}
      type="button"
      className={"chip" + (on ? " on" : "")}
      aria-pressed={on}
      onClick={pick}
    >
      {label}
      <span className="n">{count}</span>
    </button>
  );
  const sections = COMPONENT_GROUPS.filter((g) => !group || g.group === group)
    .map((g) => ({ ...g, list: shown.filter((c) => c.group === g.group) }))
    .filter((g) => g.list.length > 0);
  const sourceLabel = COMPONENT_SOURCES.find((x) => x.source === source)?.label;
  const groupLabel = COMPONENT_GROUPS.find((x) => x.group === group)?.label;
  return (
    <>
      <div className="mhead">
        <div className="mhead-t">
          <h2>★ Bank Motion Graphic</h2>
          <span className="mhead-s">
            {bank.length} komponen · video hasil render Agent · arahkan kursor
            untuk memutar
          </span>
        </div>
        <div className="mbar">
          <div className="seg mseg" role="group" aria-label="Filter peran">
            {chip(group === null, "Semua", groupCount(null), () =>
              setGroup(null),
            )}
            {COMPONENT_GROUPS.map((g) =>
              chip(group === g.group, g.label, groupCount(g.group), () =>
                setGroup(g.group),
              ),
            )}
          </div>
          <label className="msrc">
            <span>Sumber</span>
            <select
              aria-label="Filter sumber"
              value={source ?? ""}
              onChange={(e) =>
                setSource((e.target.value || null) as ComponentSource | null)
              }
            >
              <option value="">Semua ({sourceCount(null)})</option>
              {COMPONENT_SOURCES.map((x) => (
                <option key={x.source} value={x.source}>
                  {x.label} ({sourceCount(x.source)})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {tuneErr ? <div className="hint2">{tuneErr}</div> : null}
      {tune && onTune ? (
        <Suspense fallback={<div className="mtune-backdrop" />}>
          <ComponentTuner
            component={tune.c}
            entry={tune.entry}
            tuning={settings[tune.c.key]}
            brand={brandComponentStyles(gaya ?? {}, tune.c.key)}
            isStandard={Boolean(
              tune.c.role && picks[tune.c.role] === tune.c.key,
            )}
            saving={saving}
            mattingReady={mattingReady}
            onClose={() => setTune(null)}
            onSave={(t) =>
              void onTune(tune.c, t).then((ok) => {
                if (ok) setTune(null);
              })
            }
          />
        </Suspense>
      ) : null}
      {sections.length ? (
        sections.map((g) => {
          const pickable = MOTION_ROLES.some((r) => r.role === g.group);
          return (
            <section className="mlib-sec" key={g.group}>
              <div className="mlib-h">
                <span className="gt">{g.label}</span>
                <span className="hint2 inl">
                  {pickable
                    ? "pilih satu standar"
                    : "dipakai otomatis sesuai elemennya"}
                </span>
              </div>
              <div className="mlib">{g.list.map(cardOf)}</div>
            </section>
          );
        })
      ) : (
        <div className="mlib-empty">
          Belum ada komponen{groupLabel ? ` ${groupLabel}` : ""}
          {sourceLabel ? ` dari ${sourceLabel}` : ""}.{" "}
          {source && source !== "bawaan"
            ? "Komponen dari pustaka ini muncul di sini setelah dipasang ke Agent."
            : null}
        </div>
      )}
      {group === null && source === null ? (
        <section className="mlib-sec">
          <div className="mlib-h">
            <span className="gt">
              Dari referensi, belum ada komponennya ({backlog.length})
            </span>
            <span className="hint2 inl">
              Jadiin standar = bikin task &quot;Bikin komponen&quot;.
            </span>
          </div>
          {backlog.length ? (
            backlog.map((o) => card(o.r, o.x))
          ) : (
            <div className="hint2">
              Semua motion referensi sudah ada komponennya.
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}

function ComponentCard({
  component: c,
  status,
  used,
  isStandard,
  saving,
  onStandard,
  onTune,
  tuned,
  live,
}: {
  component: AgentComponent;
  status: MotionStatus;
  used: number;
  isStandard: boolean;
  saving: boolean;
  onStandard: () => void;
  onTune?: () => void;
  tuned?: boolean;
  /** The brand's own version (Gaya baku + saved Atur), drawn live instead of the Agent's sample video. */
  live?: {
    seconds: number;
    styles: Record<string, TextStyle>;
    texts: TextItem[];
  } | null;
}) {
  const pv = componentPreview(c.key);
  const role = MOTION_ROLES.find((x) => x.role === c.role);
  const play = (e: React.SyntheticEvent<HTMLVideoElement>) =>
    void e.currentTarget.play().catch(() => undefined);
  const stop = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    // load() rewinds and shows the poster again; frame 0 is often still empty (the text pops in after 0.1 s).
    e.currentTarget.pause();
    e.currentTarget.load();
  };
  return (
    <div className={"mcard" + (isStandard ? " std" : "")}>
      <div className="mcard-media">
        {live ? (
          <Suspense
            fallback={<img className="mcard-poster" src={pv.poster} alt="" />}
          >
            <LivePreview
              label={c.label}
              seconds={live.seconds}
              styles={live.styles}
              texts={live.texts}
            />
          </Suspense>
        ) : (
          <video
            src={pv.video}
            poster={pv.poster}
            muted
            loop
            playsInline
            preload="none"
            onMouseEnter={play}
            onMouseLeave={stop}
            onFocus={play}
            onBlur={stop}
            onClick={(e) => (e.currentTarget.paused ? play(e) : stop(e))}
            tabIndex={0}
            aria-label={`Putar contoh ${c.label}`}
          />
        )}
      </div>
      <div className="mcard-body">
        <div className="mcard-title" title={c.label}>
          {c.label}
        </div>
        {componentSource(c) !== "bawaan" ? (
          <span className="mcard-src">
            {
              COMPONENT_SOURCES.find((x) => x.source === componentSource(c))
                ?.label
            }
          </span>
        ) : null}
        {isStandard && role ? (
          <span className="st ok">✓ Standar {role.label}</span>
        ) : null}
        {status.state === "bisa" ? null : <MotionStatusBadge status={status} />}
        <div className="mcard-desc" title={c.desc}>
          {c.desc}
        </div>
        <div className="mcard-foot">
          {role && !isStandard ? (
            <button
              type="button"
              className="mini"
              disabled={saving}
              onClick={onStandard}
              aria-label={`Jadikan ${c.label} standar ${role.label}`}
            >
              Jadikan standar
            </button>
          ) : null}
          {onTune ? (
            <button
              type="button"
              className="mini"
              onClick={onTune}
              aria-label={`Atur ${c.label}`}
            >
              {tuned ? "Atur ✎" : "Atur"}
            </button>
          ) : null}
          {!role ? (
            <span className="hint2 inl" title={`Otomatis untuk ${c.auto}`}>
              Untuk {c.auto}
            </span>
          ) : null}
          {used ? (
            <span
              className="hint2 inl mcard-used"
              title={`Mirip ${used} motion di referensi`}
            >
              {used} ref mirip
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
