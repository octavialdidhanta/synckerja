import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/shared/lib/supabaseClient";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
import { useOrgBootstrapPending } from "@/shared/auth/hooks/useOrgBootstrapPending";
import type { LibraryPhoto } from "../library/libraryData";
import { describeTalentPhoto } from "./describeTalentPhoto";
import {
  addTalentPhoto,
  hideTalentName,
  hideTalentPhoto,
  listHiddenTalent,
  nextPhotoPosition,
  restoreTalentName,
  restoreTalentPhoto,
  saveTalentPhotoRef,
  shotJobDocuments,
  type HiddenTalentRow,
} from "./talentPhoto";
import { hideTalentMessage, nextTalentSlug, shotsUsingFiles, type TalentItem } from "./talentData";
import { useTalentData } from "./useTalentData";

interface Props {
  headLeft: React.ReactNode;
}

export function TalentTab({ headLeft }: Props) {
  const { organizationId } = useOrgBootstrapPending();
  const queryClient = useQueryClient();
  const talent = useTalentData();
  const people = talent.data?.talents ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [describing, setDescribing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trash, setTrash] = useState(false);
  const [hidden, setHidden] = useState<HiddenTalentRow[]>([]);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!people.length) return;
    if (!sel || !people.some((person) => person.id === sel)) setSel(people[0].id);
  }, [people, sel]);

  const current = people.find((person) => person.id === sel) ?? null;
  const serverRefs = JSON.stringify((current?.fotos ?? []).map((photo) => [photo.id, photo.ref ?? ""]));

  useEffect(() => {
    const pairs = JSON.parse(serverRefs) as Array<[string, string]>;
    const next: Record<string, string> = {};
    for (const [id, ref] of pairs) next[id] = ref;
    setRefs(next);
  }, [serverRefs]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["content-studio", "talents", organizationId] });

  const loadHidden = async () => {
    if (!organizationId) return;
    setHidden(await listHiddenTalent(organizationId));
  };

  const fail = (err: unknown, fallback: string) => {
    const row = err && typeof err === "object" ? (err as { code?: string; message?: string }) : null;
    if (row?.code === "23505") {
      setError("Nama ini sudah ada.");
      return;
    }
    setError(row?.message?.trim() || fallback);
  };

  const addPerson = async () => {
    if (!organizationId || !name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const externalId = nextTalentSlug(name, people.map((person) => person.externalId));
      const { error: insertError } = await db.from("catalog_talents").insert({
        organization_id: organizationId,
        external_id: externalId,
        name: name.trim().slice(0, 200),
      });
      if (insertError) throw insertError;
      setName("");
      await refresh();
    } catch (err) {
      fail(err, "Orang belum bisa ditambah.");
    } finally {
      setBusy(false);
    }
  };

  const addPhoto = async (person: TalentItem, file: File) => {
    if (!organizationId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await addTalentPhoto({
        organizationId,
        talentId: person.id,
        label: person.nama,
        position: nextPhotoPosition(person.fotos),
        file,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Foto belum bisa diunggah.");
    } finally {
      setBusy(false);
    }
  };

  const saveRef = async (photo: LibraryPhoto, ref: string) => {
    if (!organizationId) return;
    setError(null);
    try {
      await saveTalentPhotoRef(organizationId, photo.id, ref);
      await refresh();
    } catch (err) {
      fail(err, "Kalimat foto belum tersimpan.");
    }
  };

  const fillAngle = async (photo: LibraryPhoto) => {
    if (!organizationId || describing) return;
    setDescribing(photo.id);
    setError(null);
    try {
      const phrase = await describeTalentPhoto(photo.id);
      setRefs((prev) => ({ ...prev, [photo.id]: phrase }));
      await saveTalentPhotoRef(organizationId, photo.id, phrase);
      await refresh();
    } catch (err) {
      fail(err, "Sudut foto belum terisi.");
    } finally {
      setDescribing(null);
    }
  };

  const hidePhoto = async (person: TalentItem, photo: LibraryPhoto) => {
    if (!organizationId || busy) return;
    setError(null);
    try {
      const docs = await shotJobDocuments(organizationId);
      const count = shotsUsingFiles(docs, new Set([photo.file]));
      if (!window.confirm(hideTalentMessage("photo", count))) return;
      setBusy(true);
      await hideTalentPhoto(organizationId, photo.id);
      await refresh();
      if (trash) await loadHidden();
    } catch (err) {
      fail(err, "Foto belum bisa dihapus.");
    } finally {
      setBusy(false);
    }
  };

  const hidePerson = async (person: TalentItem) => {
    if (!organizationId || busy) return;
    setError(null);
    try {
      const docs = await shotJobDocuments(organizationId);
      const count = shotsUsingFiles(docs, new Set(person.fotos.map((photo) => photo.file)));
      if (!window.confirm(hideTalentMessage("name", count))) return;
      setBusy(true);
      await hideTalentName(organizationId, person.id);
      await refresh();
      if (trash) await loadHidden();
    } catch (err) {
      fail(err, "Nama belum bisa dihapus.");
    } finally {
      setBusy(false);
    }
  };

  const openTrash = async () => {
    if (!organizationId || busy) return;
    setError(null);
    setBusy(true);
    try {
      await loadHidden();
      setTrash(true);
    } catch (err) {
      fail(err, "Daftar yang dihapus belum bisa dimuat.");
    } finally {
      setBusy(false);
    }
  };

  const restore = async (row: HiddenTalentRow) => {
    if (!organizationId || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (row.kind === "name") await restoreTalentName(organizationId, row.talentId);
      else await restoreTalentPhoto(organizationId, row.id, row.talentId);
      await refresh();
      await loadHidden();
    } catch (err) {
      fail(err, "Belum bisa dikembalikan.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="ck-head">{headLeft}</header>
      <div className="pmw">
        <div className="pml cat-list">
          <div className="list-head">
            <div className="gt">{trash ? "Dihapus" : "Daftar orang"}</div>
          </div>
          {trash ? null : (
          <form
            className="talent-add"
            onSubmit={(event) => {
              event.preventDefault();
              void addPerson();
            }}
          >
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nama orang"
              aria-label="Nama orang"
            />
            <button type="submit" className="hb" disabled={busy || !name.trim()}>
              Tambah
            </button>
          </form>
          )}
          <div className="cat-rows seamless-scroll">
            {trash ? (
              <>
                {hidden.map((row) => (
                  <div key={row.kind + row.id} className="cat-row">
                    <span className="cat-row-name">
                      {row.kind === "name" ? `${row.label} — beserta fotonya` : row.label}
                    </span>
                    <button type="button" className="hb ghost" disabled={busy} onClick={() => void restore(row)}>
                      Kembalikan
                    </button>
                  </div>
                ))}
                {!hidden.length ? <div className="empty">Tidak ada yang dihapus dalam 30 hari.</div> : null}
              </>
            ) : (
              <>
                {talent.isPending ? <div className="loading">Memuat…</div> : null}
                {people.map((person) => (
                  <div
                    key={person.id}
                    className={"cat-row" + (person.id === sel ? " on" : "")}
                    onClick={() => setSel(person.id)}
                  >
                    <span className="cat-row-name">{person.nama}</span>
                    <button
                      type="button"
                      className="hb ghost"
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        void hidePerson(person);
                      }}
                    >
                      Hapus
                    </button>
                  </div>
                ))}
                {!talent.isPending && !people.length ? <div className="empty">Belum ada talent.</div> : null}
              </>
            )}
          </div>
          <button
            type="button"
            className="talent-trash"
            disabled={busy}
            onClick={() => {
              if (trash) setTrash(false);
              else void openTrash();
            }}
          >
            {trash ? "Kembali ke daftar" : "Dihapus"}
          </button>
        </div>
        <div className="pmr">
          {error ? <div className="note">{error}</div> : null}
          {current ? (
            <>
              <div className="list-head">
                <div className="gt">{current.nama}</div>
                <span>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void addPhoto(current, file);
                    }}
                  />
                  <button type="button" className="hb ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
                    {busy ? "Mengunggah…" : "Tambah foto"}
                  </button>
                </span>
              </div>
              <div className="ph">
                {current.fotos.map((photo) => {
                  const url = photo.storagePath ? talent.data?.photos[photo.storagePath] : undefined;
                  return (
                    <figure key={photo.id}>
                      {url ? <img src={url} alt="" /> : <div className="noph">foto belum di-upload</div>}
                      <div className="ph-foot">
                        <input
                          value={refs[photo.id] ?? photo.ref ?? ""}
                          aria-label={`Posisi ${photo.label || current.nama}`}
                          placeholder="Posisi"
                          title="Posisi di gambar"
                          onChange={(event) => setRefs((prev) => ({ ...prev, [photo.id]: event.target.value }))}
                          onBlur={(event) => {
                            if (event.target.value !== (photo.ref ?? "")) void saveRef(photo, event.target.value);
                          }}
                        />
                        <button
                          type="button"
                          className="ic"
                          title={describing === photo.id ? "Membaca foto…" : "Isi posisi dari foto"}
                          aria-label="Isi posisi dari foto"
                          disabled={Boolean(describing) || !url}
                          onClick={() => void fillAngle(photo)}
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 3l1.2 3.6L17 8l-3.8 1.4L12 13l-1.2-3.6L7 8l3.8-1.4L12 3z" />
                            <path d="M18 14l.6 1.8L20.5 16.5 18.6 17.1 18 19l-.6-1.9L15.5 16.5l1.9-.7L18 14z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="ic del"
                          title="Hapus foto"
                          aria-label="Hapus foto"
                          disabled={busy}
                          onClick={() => void hidePhoto(current, photo)}
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 7h16" />
                            <path d="M9 7V5h6v2" />
                            <path d="M8 7l1 12h6l1-12" />
                          </svg>
                        </button>
                      </div>
                    </figure>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="sub">Tambah nama di daftar kiri, lalu unggah fotonya di sini.</div>
          )}
        </div>
      </div>
    </>
  );
}
