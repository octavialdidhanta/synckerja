import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/shared/lib/supabaseClient";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
import { useOrgBootstrapPending } from "@/shared/auth/hooks/useOrgBootstrapPending";
import type { LibraryPhoto } from "../library/libraryData";
import { nextPhotoPosition } from "./talentPhoto";
import { addTalentPhoto, saveTalentPhotoRef } from "./talentPhoto";
import { nextTalentSlug, type TalentItem } from "./talentData";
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
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!people.length) return;
    if (!sel || !people.some((person) => person.id === sel)) setSel(people[0].id);
  }, [people, sel]);

  const current = people.find((person) => person.id === sel) ?? null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["content-studio", "talents", organizationId] });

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
      setError(err instanceof Error && err.message ? err.message : "Orang belum bisa ditambah.");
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
      setError(err instanceof Error && err.message ? err.message : "Kalimat foto belum tersimpan.");
    }
  };

  return (
    <>
      <header className="ck-head">{headLeft}</header>
      <div className="pmw">
        <div className="pml cat-list">
          <div className="list-head">
            <div className="gt">Daftar orang</div>
          </div>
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
          <div className="cat-rows seamless-scroll">
            {talent.isPending ? <div className="loading">Memuat…</div> : null}
            {people.map((person) => (
              <div
                key={person.id}
                className={"cat-row" + (person.id === sel ? " on" : "")}
                onClick={() => setSel(person.id)}
              >
                <span className="cat-row-name">{person.nama}</span>
              </div>
            ))}
            {!talent.isPending && !people.length ? <div className="empty">Belum ada talent.</div> : null}
          </div>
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
                      <figcaption>{photo.label || current.nama}</figcaption>
                      <input
                        defaultValue={photo.ref ?? ""}
                        aria-label={`Posisi ${photo.label || current.nama}`}
                        placeholder="Posisi di gambar"
                        onBlur={(event) => {
                          if (event.target.value !== (photo.ref ?? "")) void saveRef(photo, event.target.value);
                        }}
                      />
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
