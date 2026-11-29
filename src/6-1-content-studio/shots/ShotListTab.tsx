import { useEffect, useMemo, useRef, useState } from "react";
import { useOrgBootstrapPending } from "@/shared/auth/hooks/useOrgBootstrapPending";
import { isFilled, type LocationItem, type MenuItem, type OrgMenuFieldDef } from "../library/libraryData";
import { useLibraryData } from "../library/useLibraryData";
import { useReferenceData } from "../referensi/useReferenceData";
import { lookFileName, parseToneBody, ugcColorText, type Tone } from "../referensi/tone";
import { downloadLookFrameFromUrl } from "../referensi/toneSample";
import { loadReferensiFolder, referensiPlayUrl } from "../referensi/referensiPlay";
import { useStyleData } from "../referensi/useStyleData";
import {
  allPhotos,
  buildFlowPrompt,
  shotPhotoOrder,
  defaultSelection,
  ftag,
  locationAreas,
  productPhotos,
  type PromptFields,
  type RefPhoto,
  type Talk,
} from "./buildFlowPrompt";
import { missingMenus, splitJobs, type Shot, type ShotJob } from "./shotData";
import { draftFromShot, draftToPatch, type Draft } from "./shotDraft";
import {
  addShot,
  applyShotFields,
  deleteShot,
  duplicateShot,
  editShotMeta,
  resetShot,
  setJobArchived,
  setJobCapture,
  setShotDone,
  type ShotDoc,
  type ShotMetaPatch,
} from "./shotDocument";
import { useShotData } from "./useShotData";
import { useShotSave, type ShotSaveStatus } from "./useShotSave";
import { useTalentData } from "../talent/useTalentData";
import type { TalentItem } from "../talent/talentData";

/** Supabase signed URL that answers as an attachment (Content-Disposition), so the browser downloads instead of opening a tab. */
function attachmentUrl(url: string, name: string): string | null {
  try {
    const u = new URL(url);
    if (!u.pathname.includes("/storage/v1/object/sign/")) return null;
    u.searchParams.set("download", name);
    return u.toString();
  } catch {
    return null;
  }
}

interface Props {
  headLeft: React.ReactNode;
}

async function downloadPinnedLook(
  organizationId: string,
  references: Array<{ id: string; file: string }>,
  tone: Tone | null,
): Promise<void> {
  if (!tone) return;
  const ref = references.find((r) => r.id === tone.sumber);
  if (!ref?.file) throw new Error("missing-video");
  await downloadLookFrameFromUrl(referensiPlayUrl(organizationId, ref.file), tone.at, lookFileName(tone.sumber));
}

const QUICK = "quick";
const key = (j: ShotJob, s: Shot) => `${j.id}|${s.id}`;

const SAVE_DELAY_MS = 500;

export function ShotListTab({ headLeft }: Props) {
  const lib = useLibraryData();
  const talent = useTalentData();
  const shots = useShotData();
  const refs = useReferenceData();
  const style = useStyleData();
  const { organizationId } = useOrgBootstrapPending();
  const [folderReady, setFolderReady] = useState(false);
  const tone = parseToneBody(style.data?.find((row) => row.field_key === "tone")?.body ?? "");
  const { saveJob, status } = useShotSave();
  useEffect(() => {
    if (!organizationId) {
      setFolderReady(false);
      return;
    }
    let cancelled = false;
    setFolderReady(false);
    void loadReferensiFolder(organizationId).then((result) => {
      if (!cancelled) setFolderReady(result.root === "ready");
    });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);
  const menus = useMemo(() => lib.data?.menus ?? [], [lib.data]);
  const locs = useMemo(() => lib.data?.locations ?? [], [lib.data]);
  const jobs = useMemo(() => shots.data?.jobs ?? [], [shots.data]);
  const { active, archived } = useMemo(() => splitJobs(jobs), [jobs]);
  const [selKey, setSelKey] = useState<string>(QUICK);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const find = (all: ShotJob[], k: string) => {
    for (const j of all) for (const s of j.shots) if (key(j, s) === k) return { job: j, shot: s };
    return null;
  };
  const picked = useMemo(() => find(jobs, selKey), [jobs, selKey]);

  // Each shot (and the quick shot) keeps its own working copy while this page is open.
  const ready = Boolean(lib.data && shots.data);
  const draft: Draft | null = !ready
    ? null
    : (drafts[selKey] ??
      (picked
        ? draftFromShot(picked.job, picked.shot, menus, locs)
        : { menuIds: [], locId: locs[0]?.id ?? "", talk: "diam", angles: 1, action: "", curArea: "", sel: null }));

  // Latest values for the save timers, which outlive the render that scheduled them.
  const latest = useRef({ drafts, jobs, menus, locs });
  latest.current = { drafts, jobs, menus, locs };
  const timers = useRef(new Map<string, number>());

  const dropDrafts = (match: (k: string) => boolean) => {
    for (const [k, t] of timers.current) if (match(k)) {
      window.clearTimeout(t);
      timers.current.delete(k);
    }
    setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([k]) => !match(k))));
  };

  const reportError = (jobId: string, e: unknown) => {
    if (e instanceof Error && e.message === "changed_elsewhere") {
      dropDrafts((k) => k.startsWith(jobId + "|"));
      setNotice("Shot list ini barusan diubah di tempat lain (Claude atau tab lain). Data terbaru udah dimuat, ulangi perubahan terakhir.");
    } else {
      setNotice("Gagal simpan. Cek koneksi, lalu ubah lagi.");
    }
  };

  const run = <T,>(jobId: string, edit: (doc: ShotDoc) => { doc: ShotDoc; result?: T }) => {
    setNotice(null);
    return saveJob<T>(jobId, edit).catch((e: unknown) => {
      reportError(jobId, e);
      return undefined;
    });
  };

  // katalog.html saveSoon(): field edits are saved half a second after the last change.
  const flush = (k: string) => {
    const t = timers.current.get(k);
    if (t !== undefined) window.clearTimeout(t);
    timers.current.delete(k);
    const st = latest.current;
    const hit = find(st.jobs, k);
    const d = st.drafts[k];
    if (!hit || !d) return;
    const patch = draftToPatch(draftFromShot(hit.job, hit.shot, st.menus, st.locs), d, st.menus, st.locs);
    if (!Object.keys(patch).length) return;
    void run(hit.job.id, (doc) => ({ doc: applyShotFields(doc, hit.shot.id, patch) }));
  };
  const schedule = (k: string) => {
    const t = timers.current.get(k);
    if (t !== undefined) window.clearTimeout(t);
    timers.current.set(k, window.setTimeout(() => flush(k), SAVE_DELAY_MS));
  };

  // Leaving the tab saves whatever is still waiting.
  useEffect(
    () => () => {
      for (const k of [...timers.current.keys()]) flush(k);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const setDraft: React.Dispatch<React.SetStateAction<Draft | null>> = (u) => {
    setDrafts((all) => {
      const cur = all[selKey] ?? draft;
      const next = typeof u === "function" ? u(cur) : u;
      return next ? { ...all, [selKey]: next } : all;
    });
    if (selKey !== QUICK) schedule(selKey);
  };

  const actions: ShotActions | null = picked
    ? {
        setDone: (v) => void run(picked.job.id, (doc) => ({ doc: setShotDone(doc, picked.shot.id, v) })),
        editMeta: (m) => void run(picked.job.id, (doc) => ({ doc: editShotMeta(doc, picked.shot.id, m) })),
        reset: () => {
          dropDrafts((k) => k === selKey);
          void run(picked.job.id, (doc) => ({ doc: resetShot(doc, picked.shot.id) }));
        },
        duplicate: async () => {
          flush(selKey);
          const id = await run<string>(picked.job.id, (doc) => {
            const r = duplicateShot(doc, picked.shot.id);
            return { doc: r.doc, result: r.id };
          });
          if (id) setSelKey(`${picked.job.id}|${id}`);
        },
        remove: () => {
          dropDrafts((k) => k === selKey);
          setSelKey(QUICK);
          void run(picked.job.id, (doc) => ({ doc: deleteShot(doc, picked.shot.id) }));
        },
      }
    : null;

  const jobActions = {
    add: async (job: ShotJob, judul: string) => {
      const id = await run<string>(job.id, (doc) => {
        const r = addShot(doc, judul);
        return { doc: r.doc, result: r.id };
      });
      if (id) setSelKey(`${job.id}|${id}`);
    },
    archive: (job: ShotJob, arsip: boolean) => {
      if (arsip && picked?.job.id === job.id) setSelKey(QUICK);
      void run(job.id, (doc) => ({ doc: setJobArchived(doc, arsip) }));
    },
    capture: (job: ShotJob, rekam: "ugc" | "cinematic") => {
      if (job.rekam === rekam) return;
      void run(job.id, (doc) => ({ doc: setJobCapture(doc, rekam) }));
    },
  };

  const loading = lib.isPending || shots.isPending;
  const failed = lib.error || shots.error;

  return (
    <>
      <header className="ck-head">{headLeft}</header>
      <div className="pmw">
        <div className="pml shot-list">
          <div className="shot-list-top">
            <div className="lh">
              <span>Shot List</span>
            </div>
            <div className={"it si" + (selKey === QUICK ? " on" : "")} onClick={() => setSelKey(QUICK)}>
              <span>⚡ Shot cepat (tanpa job)</span>
            </div>
          </div>
          <div className="shot-rows seamless-scroll">
            {loading ? <div className="loading">Memuat…</div> : null}
            {failed ? <div className="empty">Gagal memuat. Coba muat ulang halaman.</div> : null}
            {shots.data && !active.length ? (
              <div className="hint2">Belum ada job aktif. Minta Claude bikinin shot list dari content plan.</div>
            ) : null}
            {active.map((j) => (
              <JobList key={j.id} job={j} menus={menus} selKey={selKey} onPick={setSelKey} actions={jobActions} footage={shots.data?.footage?.[j.id]} />
            ))}
            {archived.length ? (
              <details className="arsip" open={Boolean(picked?.job.arsip)}>
                <summary>Arsip ({archived.length})</summary>
                {archived.map((j) => (
                  <JobList key={j.id} job={j} menus={menus} selKey={selKey} onPick={setSelKey} actions={jobActions} footage={shots.data?.footage?.[j.id]} />
                ))}
              </details>
            ) : null}
          </div>
        </div>
        <div className="pmr shot-pane">
          {draft && lib.data && shots.data ? (
            <Rakit
              key={selKey}
              fields={shots.data.fields}
              menus={menus}
              locs={locs}
              photoUrls={{ ...lib.data.photos, ...talent.data?.photos }}
              talents={talent.data?.talents ?? []}
              menuFieldDefs={lib.data.menuFieldDefs}
              picked={picked}
              draft={draft}
              setDraft={setDraft}
              actions={actions}
              status={status}
              notice={notice}
              tone={tone}
              folderReady={folderReady}
              onDownloadLook={() => downloadPinnedLook(organizationId ?? "", refs.data?.refs ?? [], tone)}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}

interface ShotActions {
  setDone: (v: boolean) => void;
  editMeta: (m: ShotMetaPatch) => void;
  reset: () => void;
  duplicate: () => void;
  remove: () => void;
}

interface JobActions {
  add: (job: ShotJob, judul: string) => void;
  archive: (job: ShotJob, arsip: boolean) => void;
  capture: (job: ShotJob, rekam: "ugc" | "cinematic") => void;
}

function JobList({
  job,
  menus,
  selKey,
  onPick,
  actions,
  footage,
}: {
  job: ShotJob;
  menus: MenuItem[];
  selKey: string;
  onPick: (k: string) => void;
  actions: JobActions;
  /** shot id (upper case) → new clips the Agent linked to it */
  footage?: Record<string, number>;
}) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState(true);
  const hasSel = job.shots.some((s) => key(job, s) === selKey);
  useEffect(() => {
    if (hasSel) setOpen(true);
  }, [hasSel]);
  const dn = job.shots.filter((s) => s.done).length;
  const n = job.shots.length;
  const clipsOf = (s: { id: string }) => footage?.[s.id.toUpperCase()] ?? 0;
  const withClips = job.shots.filter((s) => clipsOf(s) > 0).length;
  const submit = () => {
    const v = title.trim();
    if (!v) return;
    actions.add(job, v);
    setTitle("");
    setAdding(false);
  };
  return (
    <>
      <div className={"jh" + (open ? " open" : "")}>
        <button type="button" className="shot-fold" aria-expanded={open} title={job.judul} onClick={() => setOpen((v) => !v)}>
          <span className="jt">{job.judul}</span>
        </button>
        {n ? <span className={"jc" + (dn === n ? " ok" : "")}>{`${dn}/${n}`}</span> : null}
        {n && withClips ? (
          <span className={"jc fg" + (withClips === n ? " ok" : "")} title="Shot yang sudah ada footage barunya (ditautkan Agent)">
            {`🎞 ${withClips}/${n}`}
          </span>
        ) : null}
        {job.arsip ? null : (
          <button
            type="button"
            className="ib"
            title="Tambah shot"
            onClick={() => {
              setOpen(true);
              setAdding((v) => !v);
            }}
          >
            ＋
          </button>
        )}
        {job.tetap ? null : (
          <button
            type="button"
            className="ib"
            title={job.arsip ? "Keluarin dari arsip" : "Arsipkan"}
            onClick={() => actions.archive(job, !job.arsip)}
          >
            {job.arsip ? "↩" : "🗄"}
          </button>
        )}
        <div className="shot-rekam" role="group" aria-label="Cara rekam">
          <button type="button" className={"chip" + (job.rekam !== "cinematic" ? " on" : "")} onClick={() => actions.capture(job, "ugc")}>
            UGC
          </button>
          <button type="button" className={"chip" + (job.rekam === "cinematic" ? " on" : "")} onClick={() => actions.capture(job, "cinematic")}>
            Sinematik
          </button>
        </div>
      </div>
      {open && adding ? (
        <div className="addf">
          <input
            autoFocus
            value={title}
            placeholder="Judul shot baru"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") setAdding(false);
            }}
          />
          <button type="button" className="mini" onClick={submit} disabled={!title.trim()}>
            Tambah
          </button>
          <button type="button" className="mini" onClick={() => setAdding(false)}>
            Batal
          </button>
        </div>
      ) : null}
      {open
        ? job.shots.map((s) => {
        const k = key(job, s);
        const mi = missingMenus(s, menus);
        return (
          <div key={k} className={"it si shot-row" + (k === selKey ? " on" : "") + (s.done ? " dn" : "")} onClick={() => onPick(k)}>
            <span className="shot-id">{s.id}</span>
            <span className="shot-title" title={s.judul}>
              {s.judul}
            </span>
            {clipsOf(s) || s.done || mi.length ? (
              <span className="shot-meta">
                {clipsOf(s) ? (
                  <span className="fgm" title={`${clipsOf(s)} footage baru untuk shot ini`}>
                    🎞{clipsOf(s) > 1 ? clipsOf(s) : ""}
                  </span>
                ) : null}
                {s.done ? (
                  <span className="okm">✓</span>
                ) : mi.length ? (
                  <span className="wk" title="Produk belum ada di katalog">
                    ⚠
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
        );
      })
        : null}
    </>
  );
}

function Rakit({
  fields,
  menus,
  locs,
  photoUrls,
  talents,
  menuFieldDefs,
  picked,
  draft,
  setDraft,
  actions,
  status,
  notice,
  tone,
  folderReady,
  onDownloadLook,
}: {
  fields: PromptFields;
  menus: MenuItem[];
  locs: LocationItem[];
  photoUrls: Record<string, string>;
  talents: TalentItem[];
  menuFieldDefs?: OrgMenuFieldDef[] | null;
  picked: { job: ShotJob; shot: Shot } | null;
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft | null>>;
  actions: ShotActions | null;
  status: ShotSaveStatus;
  notice: string | null;
  tone: Tone | null;
  folderReady: boolean;
  onDownloadLook: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const shotMenus = draft.menuIds.map((id) => menus.find((m) => m.id === id)).filter((m): m is MenuItem => Boolean(m));
  const loc = locs.find((l) => l.id === draft.locId) ?? null;
  const areas = locationAreas(loc);
  const all = allPhotos(shotMenus, loc, talents);
  const sel = draft.sel ?? defaultSelection(shotMenus, loc, draft.curArea);
  const row = shotPhotoOrder(all, sel);
  const rowRef = useRef<HTMLDivElement>(null);
  const shotKey = picked ? `${picked.job.id}:${picked.shot.id}` : "quick";
  const selKey = [...sel].sort().join("\n");
  useEffect(() => {
    if (rowRef.current) rowRef.current.scrollLeft = 0;
  }, [shotKey, selKey]);
  const refs = all.filter((p) => sel.has(p.file));
  const missing = picked ? missingMenus(picked.shot, menus) : [];
  const result = buildFlowPrompt({
    fields,
    menus: shotMenus,
    loc,
    refs,
    action: draft.action,
    talk: draft.talk,
    angles: draft.angles,
    curArea: draft.curArea,
    shotArea: picked?.shot.area,
    capture: picked?.job.rekam === "cinematic" ? "cinematic" : "ugc",
    tone,
    missingMenus: missing,
    allMenus: menus,
    menuFieldDefs,
    shotTitle: picked ? `${picked.shot.id} — ${picked.shot.judul}` : undefined,
  });

  const update = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const flash = (t: string) => {
    setToast(t);
    window.setTimeout(() => setToast(null), 1800);
  };

  // katalog.html shotProd(): the picked product becomes the main one; its photos replace the old product photos.
  const setMainMenu = (id: string) => {
    if (!picked) return update({ menuIds: id ? [id] : [], sel: null });
    const old = draft.menuIds;
    const next = id ? [id, ...old.slice(1).filter((x) => x !== id)] : old.slice(1);
    const filesOf = (id: string) => {
      const menu = menus.find((x) => x.id === id);
      return menu ? productPhotos(menu).map((f) => f.file) : [];
    };
    const oldFiles = new Set(old.flatMap(filesOf));
    const newFiles = next.flatMap(filesOf);
    const keep = [...sel].filter((f) => !oldFiles.has(f));
    update({ menuIds: next, sel: new Set([...newFiles.slice(0, next.length > 1 ? 3 : 1), ...keep]) });
  };

  // katalog.html shotLok(): keep product photos, add the new location's photos of the current area.
  const setLocation = (id: string) => {
    if (!picked) return update({ locId: id, curArea: "", sel: null });
    const l = locs.find((x) => x.id === id) ?? null;
    const productFiles = new Set(menus.flatMap((m) => productPhotos(m).map((f) => f.file)));
    const keep = [...sel].filter((f) => productFiles.has(f));
    // With an area chip on: that area's photos. Without one: the first photo of the location, so a new shot never
    // starts with zero location photos.
    const fotos = l?.fotos ?? [];
    const add = draft.curArea
      ? fotos.filter((f) => (f.area ?? []).includes(draft.curArea)).map((f) => f.file)
      : fotos.slice(0, 1).map((f) => f.file);
    const areasNext = locationAreas(l);
    update({ locId: id, curArea: areasNext.includes(draft.curArea) ? draft.curArea : "", sel: new Set([...keep, ...add]) });
  };

  const toggle = (p: RefPhoto) => {
    const next = new Set(sel);
    if (next.has(p.file)) next.delete(p.file);
    else next.add(p.file);
    update({ sel: next });
  };

  const copyText = async (t: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(t);
      flash(msg);
      return true;
    } catch {
      return false;
    }
  };

  const download = async (p: RefPhoto) => {
    const url = p.url ?? (p.storagePath ? photoUrls[p.storagePath] : undefined);
    const name = (p.file || "foto.png").split("/").pop() as string;
    if (url) {
      const save = (href: string) => {
        const a = document.createElement("a");
        a.href = href;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      };
      try {
        // no-store: the thumbnail <img> may have cached this URL without CORS headers, which makes fetch fail.
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const href = URL.createObjectURL(await res.blob());
        save(href);
        window.setTimeout(() => URL.revokeObjectURL(href), 2000);
      } catch {
        const direct = attachmentUrl(url, name);
        if (direct) save(direct);
        else window.open(url, "_blank", "noopener");
      }
    }
    await copyText(ftag(p), `${ftag(p)} ke-copy. Paste di kolom prompt Flow.`);
  };

  const s = picked?.shot;
  return (
    <div className="flow-pane">
      <div className="flow-setup">
      {s && picked ? (
        <header className="shot-head">
          <div className="shot-head-top">
            <span className="shot-head-id">{s.id}</span>
            <div className="shot-head-copy">
              <div className="shot-head-title-row">
                <h2 title={s.judul}>{s.judul}</h2>
                <div className="shot-head-bar">{actions ? <ShotBar shot={s} actions={actions} /> : null}</div>
              </div>
              <p className="shot-head-meta">
                <span className="shot-head-job" title={picked.job.judul}>
                  {picked.job.judul}
                </span>
                {s.timing ? <span>detik {s.timing}</span> : null}
                <span className={"ssb " + status}>{SAVE_LABEL[status]}</span>
              </p>
              {s.vo ? (
                <p className="shot-head-vo" title={s.vo}>
                  VO: {s.vo}
                </p>
              ) : null}
            </div>
          </div>
        </header>
      ) : (
        <div className="flow-setup-head">
          <h2>Rakit prompt Google Flow</h2>
          <span className="flow-setup-note">Shot cepat tidak disimpan</span>
        </div>
      )}
      {notice ? <div className="note">{notice}</div> : null}

      <div className="fr flow-fields">
        <div>
          <label>Produk</label>
          <select value={draft.menuIds[0] ?? ""} onChange={(e) => setMainMenu(e.target.value)}>
            <option value="">— tanpa produk (shot lokasi/orang saja) —</option>
            {menus.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nama}
                {isFilled(m) ? "" : " (belum ada deskripsi)"}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>Lokasi</label>
          <select value={draft.locId} onChange={(e) => setLocation(e.target.value)}>
            {locs.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nama}
                {isFilled(l) ? "" : " (belum ada deskripsi)"}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>Orangnya ngomong?</label>
          <select value={draft.talk} onChange={(e) => update({ talk: e.target.value as Talk })}>
            <option value="diam">Diam — nggak ngomong (default)</option>
            <option value="ngomong">Ngomong — mulut gerak natural</option>
          </select>
        </div>
        <div>
          <label>Angle dalam 1 video</label>
          <select value={String(draft.angles)} onChange={(e) => update({ angles: Number(e.target.value) as 1 | 2 | 3 })}>
            <option value="1">1 angle — satu shot nonstop (default)</option>
            <option value="2">2 angle — ada cut di dalam video</option>
            <option value="3">3 angle — ada cut di dalam video</option>
          </select>
        </div>
      </div>
      {areas.length ? (
        <div className="ach">
          <span>Area foto</span>
          {["", ...areas].map((a) => (
            <button
              key={a || "__all"}
              type="button"
              className={"chip" + (a === draft.curArea ? " on" : "")}
              onClick={() => update({ curArea: a, sel: null })}
            >
              {a || "Semua foto"}
            </button>
          ))}
        </div>
      ) : null}
      </div>

      <div className="rf">
        {!all.length ? (
          <>
            <div className="gt">Foto referensi untuk Flow</div>
            <div className="hint2">Belum ada foto. Tambahin di tab Produk, Lokasi, atau Talent.</div>
          </>
        ) : (
          <>
            <div className="rfg" ref={rowRef}>
              {row.map((p) => {
                const on = sel.has(p.file);
                const url = p.url ?? (p.storagePath ? photoUrls[p.storagePath] : undefined);
                return (
                  <div key={p.tp + p.id} className={"rfc" + (on ? " on" : " off")}>
                    <button type="button" className="cb" title={on ? "Lepas" : "Pakai"} onClick={() => toggle(p)}>
                      {on ? "✓" : ""}
                    </button>
                    <span className="tp">
                      {p.tp}
                      {p.area?.length ? " · " + p.area.join("/") : ""}
                    </span>
                    {url ? <img src={url} alt="" draggable title="Seret ke Google Flow" /> : <div className="noph">foto belum di-upload</div>}
                    <div className="cap">
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <span className="lb" title={p.label}>
                          {p.label || "tanpa label"}
                        </span>
                        <span className="tg" title="Copy nama" onClick={() => void copyText(ftag(p), `${ftag(p)} ke-copy.`)}>
                          {ftag(p)}
                        </span>
                      </span>
                      <button type="button" className="ic" title="Download foto (nama asli) + copy @nama-file" onClick={() => void download(p)}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 4v11" />
                          <path d="M7 10l5 5 5-5" />
                          <path d="M5 20h14" />
                        </svg>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      <label className="albl">Action</label>
      <textarea
        className="act"
        value={draft.action}
        onChange={(e) => update({ action: e.target.value })}
        placeholder="Contoh: Close-up 45-degree… A hand slowly lifts one skewer toward the camera…"
      />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "12px 0 8px", gap: 10 }}>
        <span className="pw">{result.warnings.length ? "⚠ " + result.warnings.join(" · ") : ""}</span>
        <button
          type="button"
          className="pb"
          onClick={async () => {
            if (await copyText(result.text, "Prompt ke-copy.")) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1200);
            }
          }}
        >
          {copied ? "Tersalin ✓" : "Copy prompt"}
        </button>
      </div>
      <div className="hint2" style={{ margin: "0 0 8px" }}>
        {loc ? (
          result.noLocationPhoto ? (
            <>
              <b className="warn">Belum ada foto lokasi dicentang</b>: lokasi cuma pakai Scene, Atmosphere, Must
              NOT. Centang minimal 1 foto lokasi biar presisi. · Reference Photos <b>{refs.length}</b> foto
            </>
          ) : (
            <>
              <b>Lokasi yang dipakai:</b> {result.views.join(" + ") || "—"} · Reference Photos <b>{refs.length}</b> foto
            </>
          )
        ) : (
          <>
            Reference Photos <b>{refs.length}</b> foto
          </>
        )}
      </div>
      {tone ? (
        <div className="hint2 tone-prompt">
          {picked?.job.rekam === "cinematic" ? (
            <>
              Warna sinematik: {tone.cine || "—"}
              <button
                type="button"
                className="mini"
                disabled={!folderReady}
                title={folderReady ? "Unduh frame grade untuk dilampirkan di Flow" : "Synckerja Agent harus jalan dan folder referensi sudah diatur"}
                onClick={() => {
                  void onDownloadLook().catch(() => setToast("Frame tidak bisa diunduh. Pastikan Synckerja Agent jalan dan folder referensi sudah diatur."));
                }}
              >
                Unduh {lookFileName(tone.sumber)}
              </button>
            </>
          ) : (
            <>Warna UGC: {ugcColorText(tone.ugc) || "—"}</>
          )}
        </div>
      ) : null}
      <pre className="out">{result.text}</pre>
      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

const SAVE_LABEL: Record<ShotSaveStatus, string> = {
  idle: "Perubahan kesimpen otomatis ke shot list.",
  saving: "Menyimpan…",
  saved: "Tersimpan ✓",
  error: "Gagal simpan.",
  conflict: "Dimuat ulang karena ada perubahan dari tempat lain.",
};

/** katalog.html shot header: Sudah generate, Ubah judul/VO, Duplikat, Reset ke default, Hapus. */
function ShotBar({ shot, actions }: { shot: Shot; actions: ShotActions }) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"reset" | "hapus" | null>(null);
  const [meta, setMeta] = useState<ShotMetaPatch>({ judul: shot.judul, timing: shot.timing, vo: shot.vo });
  const openEdit = () => {
    setMeta({ judul: shot.judul, timing: shot.timing, vo: shot.vo });
    setConfirm(null);
    setEditing(true);
  };
  return (
    <div className="sbarw">
      <div className="sbar">
        <label className={"donel" + (shot.done ? " on" : "")}>
          <input type="checkbox" checked={shot.done} onChange={(e) => actions.setDone(e.target.checked)} /> Sudah generate
        </label>
        <button type="button" className="mini" onClick={openEdit}>
          Ubah judul/VO
        </button>
        <button type="button" className="mini" onClick={() => actions.duplicate()}>
          Duplikat
        </button>
        <button type="button" className="mini" onClick={() => setConfirm("reset")}>
          Reset ke default
        </button>
        <button type="button" className="mini del" onClick={() => setConfirm("hapus")}>
          Hapus
        </button>
      </div>
      {confirm ? (
        <div className="cfm">
          <span>
            {confirm === "reset"
              ? "Balikin shot ini ke isi awal (action, produk, foto, ngomong, angle)?"
              : `Hapus shot ${shot.id} — ${shot.judul}?`}
          </span>
          <button
            type="button"
            className={"mini" + (confirm === "hapus" ? " del" : "")}
            onClick={() => {
              if (confirm === "reset") actions.reset();
              else actions.remove();
              setConfirm(null);
            }}
          >
            {confirm === "reset" ? "Ya, reset" : "Ya, hapus"}
          </button>
          <button type="button" className="mini" onClick={() => setConfirm(null)}>
            Batal
          </button>
        </div>
      ) : null}
      {editing ? (
        <div className="metaf">
          <label>
            Judul shot
            <input value={meta.judul} onChange={(e) => setMeta({ ...meta, judul: e.target.value })} />
          </label>
          <label>
            Detik (misal 21–25), boleh kosong
            <input value={meta.timing} onChange={(e) => setMeta({ ...meta, timing: e.target.value })} />
          </label>
          <label>
            VO (boleh kosong)
            <input value={meta.vo} onChange={(e) => setMeta({ ...meta, vo: e.target.value })} />
          </label>
          <div>
            <button
              type="button"
              className="pb"
              onClick={() => {
                actions.editMeta(meta);
                setEditing(false);
              }}
            >
              Simpan
            </button>
            <button type="button" className="mini" onClick={() => setEditing(false)}>
              Batal
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
