import { useEffect, useMemo, useRef, useState } from "react";
import { useCurrentUserRole } from "@/shared/hooks/useCurrentUserRole";
import { linkedProductName } from "../library/catalogEdit";
import { useLibraryData } from "../library/useLibraryData";
import {
  approveBlocker,
  CLAIM_PROOF_ACCEPT,
  CLAIM_STATUS_CLASS,
  CLAIM_STATUS_LABEL,
  CLAIM_USE_MODULE_LABEL,
  claimDraftError,
  draftFromClaim,
  filterClaims,
  isClaimExpired,
  type Claim,
  type ClaimDraft,
  type ClaimFilter,
} from "./claimsData";
import { claimErrorText, openClaimProof, useClaimMutations, useClaims } from "./useClaims";

interface Props {
  headLeft: React.ReactNode;
}

type Names = { products: Map<string, string>; locations: Map<string, string> };

/** Daftar Klaim: every fact the brand may state, with proof and approval. Owner/admin approve or reject. */
export function ClaimsTab({ headLeft }: Props) {
  const claims = useClaims();
  const library = useLibraryData();
  const role = useCurrentUserRole();
  const canDecide = role.data === "owner" || role.data === "admin";
  const m = useClaimMutations();
  const [filter, setFilter] = useState<ClaimFilter>({ status: "all", scope: "all", q: "" });
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const all = useMemo(() => claims.data ?? [], [claims.data]);
  const shown = useMemo(() => filterClaims(all, filter), [all, filter]);
  const names = useMemo<Names>(() => {
    const sources = library.data?.sources ?? [];
    return {
      products: new Map((library.data?.menus ?? []).map((x) => [x.id, linkedProductName(x, sources)])),
      locations: new Map((library.data?.locations ?? []).map((x) => [x.id, x.nama])),
    };
  }, [library.data]);

  useEffect(() => {
    if (editing) return;
    if (!shown.length) return;
    if (!sel || !shown.some((c) => c.id === sel)) setSel(shown[0].id);
  }, [shown, sel, editing]);

  const current = all.find((c) => c.id === sel) ?? null;
  const counts = {
    all: all.length,
    needs_proof: all.filter((c) => c.status === "needs_proof").length,
    approved: all.filter((c) => c.status === "approved").length,
    rejected: all.filter((c) => c.status === "rejected").length,
  };

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(claimErrorText(err));
    }
  };

  return (
    <>
      <header className="ck-head">{headLeft}</header>
      <div className="pmw">
        <div className="pml claim-list">
          <div className="claim-list-top">
            <div className="list-head">
              <div className="gt">Daftar klaim</div>
              <button
                type="button"
                className="hb"
                onClick={() => {
                  setError(null);
                  setEditing("new");
                }}
              >
                Tambah klaim
              </button>
            </div>
            <div className="claim-status" role="tablist" aria-label="Status klaim">
              {(["all", "needs_proof", "approved", "rejected"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={filter.status === s}
                  className={filter.status === s ? "on" : ""}
                  onClick={() => setFilter((f) => ({ ...f, status: s }))}
                >
                  <span>{s === "all" ? "Semua" : CLAIM_STATUS_LABEL[s]}</span>
                  <b>{counts[s]}</b>
                </button>
              ))}
            </div>
            <div className="claim-filters">
              <select
                aria-label="Cakupan"
                value={filter.scope}
                onChange={(e) => setFilter((f) => ({ ...f, scope: e.target.value as ClaimFilter["scope"] }))}
              >
                <option value="all">Semua cakupan</option>
                <option value="brand">Brand</option>
                <option value="product">Produk</option>
                <option value="location">Lokasi</option>
              </select>
              <input
                type="search"
                placeholder="Cari kalimat atau kode"
                value={filter.q}
                onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))}
              />
            </div>
          </div>
          <div className="claim-rows">
            {claims.isPending ? <div className="loading">Memuat…</div> : null}
            {claims.error ? <div className="empty">Gagal memuat. Coba muat ulang halaman.</div> : null}
            {shown.map((c) => (
              <div
                key={c.id}
                className={"claim-row" + (c.id === sel && editing !== "new" ? " on" : "")}
                onClick={() => {
                  setSel(c.id);
                  setEditing(null);
                  setError(null);
                }}
              >
                <span className="claim-row-top">
                  <b>{c.code}</b>
                  <ClaimChip claim={c} />
                </span>
                <span className="claim-row-text">{c.text}</span>
              </div>
            ))}
            {claims.data && !shown.length ? (
              <div className="sub">{all.length ? "Tidak ada klaim yang cocok." : "Belum ada klaim."}</div>
            ) : null}
          </div>
        </div>
        <div className="pmr claim-pane">
          {editing ? (
            <ClaimEditor
              key={editing}
              claim={editing === "new" ? null : current}
              names={names}
              busy={m.busy}
              canDecide={canDecide}
              onCancel={() => {
                setEditing(null);
                setError(null);
              }}
              onSave={async (draft) => {
                setError(null);
                try {
                  const id = await m.save({ claim: editing === "new" ? null : current, draft });
                  setSel(id);
                  setEditing(null);
                } catch (err) {
                  setError(claimErrorText(err));
                }
              }}
              error={error}
            />
          ) : current ? (
            <ClaimDetail
              claim={current}
              names={names}
              canDecide={canDecide}
              busy={m.busy}
              error={error}
              onEdit={() => {
                setError(null);
                setEditing(current.id);
              }}
              onApprove={() => run(() => m.decide({ claim: current, status: "approved" }))}
              onReject={(reason) => run(() => m.decide({ claim: current, status: "rejected", reason }))}
              onReopen={() => run(() => m.decide({ claim: current, status: "needs_proof" }))}
              onDelete={() =>
                run(async () => {
                  if (!window.confirm(`Hapus klaim ${current.code}? Jejak pemakaiannya ikut terhapus.`)) return;
                  await m.remove(current);
                  setSel(null);
                })
              }
              onAttach={(file) => run(() => m.attachProof({ claim: current, file }))}
              onDetach={() => run(() => m.detachProof(current))}
            />
          ) : claims.data ? (
            <div className="sub">
              Klaim adalah fakta yang boleh disebut di konten, iklan, dan balasan chat. Tambah klaim, lampirkan bukti, lalu
              owner atau admin menyetujuinya.
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

export function ClaimChip({ claim }: { claim: Claim }) {
  if (claim.status === "approved" && isClaimExpired(claim)) return <span className="st w">kedaluwarsa</span>;
  return <span className={"st " + CLAIM_STATUS_CLASS[claim.status]}>{CLAIM_STATUS_LABEL[claim.status].toLowerCase()}</span>;
}

function claimDate(value: string) {
  const iso = value.includes("T") ? value : `${value}T00:00:00`;
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

function scopeLabels(claim: Claim, names: Names): string[] {
  if (claim.scopes.some((s) => s.scope === "brand")) return ["Semua produk (brand)"];
  const labels = claim.scopes.map((s) =>
    s.scope === "product"
      ? (names.products.get(s.targetId ?? "") ?? "Produk terhapus")
      : (names.locations.get(s.targetId ?? "") ?? "Lokasi terhapus"),
  );
  return labels.length ? labels : ["Belum ada cakupan"];
}

function ClaimDetail({
  claim,
  names,
  canDecide,
  busy,
  error,
  onEdit,
  onApprove,
  onReject,
  onReopen,
  onDelete,
  onAttach,
  onDetach,
}: {
  claim: Claim;
  names: Names;
  canDecide: boolean;
  busy: boolean;
  error: string | null;
  onEdit: () => void;
  onApprove: () => void;
  onReject: (reason: string) => void;
  onReopen: () => void;
  onDelete: () => void;
  onAttach: (file: File) => void;
  onDetach: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [openError, setOpenError] = useState<string | null>(null);
  const blocker = approveBlocker(claim);
  const decidedLabel = claim.status === "rejected" ? "Ditolak" : claim.status === "approved" ? "Disetujui" : "Status";
  return (
    <article className="claim-detail">
      <header className="claim-detail-head">
        <div className="claim-detail-id">
          <h2>{claim.code}</h2>
          <ClaimChip claim={claim} />
        </div>
        <div className="claim-detail-tools">
          <button type="button" className="hb ghost" disabled={busy} onClick={onEdit}>
            Ubah
          </button>
          {canDecide ? (
            <button type="button" className="hb ghost danger" disabled={busy} onClick={onDelete}>
              Hapus
            </button>
          ) : null}
        </div>
      </header>
      <div className="claim-sheet">
        <div className="claim-main">
          {error ? <p className="claim-error">{error}</p> : null}
          <p className="claim-detail-lead">{claim.text}</p>
          <section className="claim-block">
            <h3>Bukti</h3>
            <div className="claim-proof">
              {claim.proof ? <p>{claim.proof}</p> : <p className="is-empty">Belum ada bukti tertulis.</p>}
              <div className="claim-proof-bar">
                {claim.proof_file_path ? (
                  <>
                    <button
                      type="button"
                      className="claim-file-link"
                      onClick={() => {
                        setOpenError(null);
                        openClaimProof(claim.proof_file_path as string).catch((err) => setOpenError(claimErrorText(err)));
                      }}
                    >
                      Buka file
                    </button>
                    <button type="button" className="claim-file-link" disabled={busy} onClick={onDetach}>
                      Lepas
                    </button>
                  </>
                ) : (
                  <span className="claim-proof-hint">Foto atau PDF, maksimal 5 MB</span>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept={CLAIM_PROOF_ACCEPT}
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) onAttach(file);
                  }}
                />
                <button type="button" className="claim-attach" disabled={busy} onClick={() => fileRef.current?.click()}>
                  {claim.proof_file_path ? "Ganti file" : "Lampirkan file"}
                </button>
              </div>
              {openError ? <p className="claim-error">{openError}</p> : null}
            </div>
          </section>
          <section className="claim-block">
            <h3>Jejak pemakaian ({claim.uses.length})</h3>
            {claim.uses.length ? (
              <ul className="claim-uses">
                {claim.uses.map((u) => (
                  <li key={u.id}>
                    <span className="claim-use-top">
                      <b>{CLAIM_USE_MODULE_LABEL[u.module] ?? u.module}</b>
                      <time dateTime={u.created_at}>{claimDate(u.created_at)}</time>
                    </span>
                    <span>{u.label || u.ref_id}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="claim-note">Belum dipakai di konten mana pun.</p>
            )}
          </section>
        </div>
        <aside className="claim-side">
          <section className="claim-block">
            <h3>Cakupan</h3>
            <div className="claim-pills">
              {scopeLabels(claim, names).map((label, index) => (
                <span key={`${label}-${index}`}>{label}</span>
              ))}
            </div>
          </section>
          <section className="claim-side-meta">
            <div>
              <h3>Berlaku sampai</h3>
              <p>{claim.valid_until ? claimDate(claim.valid_until) : "Tanpa batas"}</p>
            </div>
            <div>
              <h3>{decidedLabel}</h3>
              <p>{claim.approved_at ? claimDate(claim.approved_at) : CLAIM_STATUS_LABEL[claim.status]}</p>
            </div>
          </section>
          {claim.rejection_reason ? <p className="claim-note warn">Alasan ditolak: {claim.rejection_reason}</p> : null}
          <section className="claim-block">
            <h3>Keputusan</h3>
            {canDecide ? (
              <div className="row-actions">
                {claim.status !== "approved" ? (
                  <button type="button" className="hb" disabled={busy || Boolean(blocker)} title={blocker ?? ""} onClick={onApprove}>
                    Setujui
                  </button>
                ) : null}
                {claim.status !== "rejected" && !rejecting ? (
                  <button type="button" className="hb ghost" disabled={busy} onClick={() => setRejecting(true)}>
                    Tolak
                  </button>
                ) : null}
                {claim.status !== "needs_proof" ? (
                  <button type="button" className="hb ghost" disabled={busy} onClick={onReopen}>
                    Kembalikan ke perlu bukti
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="claim-note">Hanya owner atau admin yang bisa menyetujui atau menolak.</p>
            )}
            {canDecide && claim.status !== "approved" && blocker ? <p className="claim-note">{blocker}</p> : null}
            {rejecting ? (
              <div className="claim-reject-box">
                <label htmlFor="claim-reject-reason">Alasan ditolak (opsional)</label>
                <input id="claim-reject-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                <div className="row-actions">
                  <button
                    type="button"
                    className="hb"
                    disabled={busy}
                    onClick={() => {
                      onReject(reason);
                      setRejecting(false);
                      setReason("");
                    }}
                  >
                    Tolak klaim
                  </button>
                  <button type="button" className="hb ghost" onClick={() => setRejecting(false)}>
                    Batal
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </aside>
      </div>
    </article>
  );
}

function ClaimEditor({
  claim,
  names,
  busy,
  canDecide,
  error,
  onCancel,
  onSave,
}: {
  claim: Claim | null;
  names: Names;
  busy: boolean;
  canDecide: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (draft: ClaimDraft) => Promise<void>;
}) {
  const [draft, setDraft] = useState<ClaimDraft>(() => draftFromClaim(claim));
  const [local, setLocal] = useState<string | null>(null);
  const textChanged = Boolean(claim && claim.status === "approved" && draft.text.trim() !== claim.text);
  const toggle = (key: "productIds" | "locationIds", id: string) =>
    setDraft((d) => ({ ...d, [key]: d[key].includes(id) ? d[key].filter((x) => x !== id) : [...d[key], id] }));
  return (
    <form
      className="lib-edit claim-editor"
      onSubmit={(event) => {
        event.preventDefault();
        const problem = claimDraftError(draft);
        setLocal(problem);
        if (!problem) void onSave(draft);
      }}
    >
      <h2>{claim ? `Ubah ${claim.code}` : "Klaim baru"}</h2>
      <div className="claim-editor-split">
        <div>
          <label htmlFor="claim-text">Kalimat klaim</label>
          <textarea
            id="claim-text"
            value={draft.text}
            maxLength={500}
            placeholder="Contoh: Kuah sop sumsum dimasak 8 jam."
            onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
          />
          <p className="claim-note">Satu fakta per klaim, ditulis seperti yang boleh diucapkan di konten.</p>
        </div>
        <div>
          <label htmlFor="claim-proof">Bukti</label>
          <textarea
            id="claim-proof"
            value={draft.proof}
            maxLength={2000}
            placeholder="Sumber, angka, nomor sertifikat, atau siapa yang memastikan."
            onChange={(e) => setDraft((d) => ({ ...d, proof: e.target.value }))}
          />
          <p className="claim-note">File bukti (foto/PDF) bisa dilampirkan setelah klaim disimpan.</p>
        </div>
      </div>
      {textChanged ? <div className="wait">Kalimat berubah: klaim kembali ke perlu bukti dan perlu disetujui lagi.</div> : null}
      <label htmlFor="claim-valid">Berlaku sampai (opsional)</label>
      <input
        id="claim-valid"
        className="claim-date"
        type="date"
        value={draft.validUntil}
        onChange={(e) => setDraft((d) => ({ ...d, validUntil: e.target.value }))}
      />
      <p className="claim-note">Lewat tanggal ini, klaim otomatis kembali ke perlu bukti.</p>
      <div className="claim-scope">
        <div className="claim-scope-title">Cakupan</div>
        <label className="claim-check">
          <input type="checkbox" checked={draft.brand} onChange={(e) => setDraft((d) => ({ ...d, brand: e.target.checked }))} />
          Semua produk & lokasi (brand)
        </label>
        {!draft.brand ? (
          <div className="claim-scope-cols">
            <div>
              <div className="claim-scope-label">Produk</div>
              <div className="claim-scope-list seamless-scroll nested-scroll-touch-chain">
                {[...names.products].map(([id, name]) => (
                  <label key={id} className="claim-check">
                    <input type="checkbox" checked={draft.productIds.includes(id)} onChange={() => toggle("productIds", id)} />
                    {name}
                  </label>
                ))}
                {!names.products.size ? <p className="claim-note">Belum ada produk di tab Produk.</p> : null}
              </div>
            </div>
            <div>
              <div className="claim-scope-label">Lokasi</div>
              <div className="claim-scope-list seamless-scroll nested-scroll-touch-chain">
                {[...names.locations].map(([id, name]) => (
                  <label key={id} className="claim-check">
                    <input type="checkbox" checked={draft.locationIds.includes(id)} onChange={() => toggle("locationIds", id)} />
                    {name}
                  </label>
                ))}
                {!names.locations.size ? <p className="claim-note">Belum ada lokasi di tab Lokasi.</p> : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
      {!claim && !canDecide ? <p className="claim-note">Klaim baru masuk sebagai perlu bukti sampai owner atau admin menyetujui.</p> : null}
      {local || error ? <p className="claim-error">{local || error}</p> : null}
      <div className="row-actions">
        <button type="submit" className="hb" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan"}
        </button>
        <button type="button" className="hb ghost" onClick={onCancel} disabled={busy}>
          Batal
        </button>
      </div>
    </form>
  );
}
