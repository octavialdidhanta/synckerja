/** Gaya baku: the five style boxes, editable, as in katalog.html (Referensi → ★ Gaya baku). */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { STYLE_BOXES, useStyleData, useStyleHistory, useStyleSave, type StyleVersion } from "./useStyleData";

export function StyleBoxes({
  edit,
  setEdit,
  onSaved,
  motion = [],
  onOpenMotion,
}: {
  edit: { key: string; text: string } | null;
  setEdit: (e: { key: string; text: string } | null) => void;
  onSaved: (msg: string) => void;
  /** Motion standar per role (Bank Motion Graphic picks); null = not picked, the Gaya teks wording decides. */
  motion?: Array<{ label: string; pick: string | null }>;
  onOpenMotion?: () => void;
}) {
  const style = useStyleData();
  const history = useStyleHistory();
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const { save, saving } = useStyleSave();
  const versions = (key: string) => (history.data ?? []).filter((v) => v.field_key === key);
  const body = (key: string) => style.data?.find((s) => s.field_key === key)?.body ?? "";

  const submit = async () => {
    if (!edit) return;
    if (!edit.text.trim()) return onSaved("Kotak gaya nggak boleh kosong.");
    if (edit.text.length > 4000) return onSaved("Maksimal 4000 karakter per kotak.");
    try {
      const res = await save(edit.key, edit.text);
      if (res === "saved") {
        setEdit(null);
        onSaved("Gaya baku tersimpan");
      } else {
        onSaved("Gaya ini barusan diubah di tempat lain (mungkin Claude). Udah dimuat ulang, cek lalu edit lagi.");
        setEdit(null);
      }
    } catch {
      onSaved("Gagal simpan. Cek koneksi, lalu coba lagi.");
    }
  };

  return (
    <>
      <h2>★ Gaya baku</h2>
      <div className="sub">
        Aturan yang dipakai Claude saat menulis naskah, shot list, dan video. Kalau bentrok dengan aturan lain, yang di sini
        yang dipakai.
      </div>
      {style.isPending ? <div className="loading">Memuat…</div> : null}
      {motion.length ? (
        <div className="blk">
          <div className="hd">
            <b>Motion standar</b>
            {onOpenMotion ? (
              <button type="button" className="mini" onClick={onOpenMotion}>
                Ganti di Bank Motion Graphic →
              </button>
            ) : null}
          </div>
          <div>
            {motion.map((m, i) => (
              <span key={m.label}>
                {i ? " · " : null}
                {m.label}: <b>{m.pick ?? "belum dipilih"}</b>
              </span>
            ))}
          </div>
          <div className="hint2 tight">Dipakai otomatis tiap draft video. Yang belum dipilih ikut kata-kata di Gaya teks.</div>
        </div>
      ) : null}
      {STYLE_BOXES.map(({ key, label }) => {
        const editing = edit?.key === key;
        const parsed = styleLines(body(key));
        return (
          <div key={key} className="blk">
            <div className="hd">
              <span className="style-hd-title">
                <b>{label}</b>
                {parsed.kind === "rules" ? <span className="style-count">{parsed.items.length} aturan</span> : null}
              </span>
              <span>
                {versions(key).length ? (
                  <button type="button" className="mini" onClick={() => setOpenHistory(openHistory === key ? null : key)}>
                    {openHistory === key ? "Tutup riwayat" : `Riwayat (${versions(key).length})`}
                  </button>
                ) : null}
                <button type="button" className="mini" onClick={() => setEdit(editing ? null : { key, text: body(key) })}>
                  {editing ? "Batal" : "Edit"}
                </button>
              </span>
            </div>
            {editing ? (
              <StyleEditor
                label={label}
                value={edit.text}
                onChange={(text) => setEdit({ key, text })}
                save={
                  <button type="button" className="pb" disabled={saving} onClick={() => void submit()}>
                    {saving ? "Menyimpan…" : "Simpan"}
                  </button>
                }
              />
            ) : (
              <StyleReadout text={body(key)} />
            )}
            {openHistory === key ? (
              <StyleHistory
                versions={versions(key)}
                onRestore={(v) => {
                  setOpenHistory(null);
                  setEdit({ key, text: v.body });
                  onSaved("Versi lama dibuka di editor. Cek dulu, lalu Simpan buat balikin.");
                }}
              />
            ) : null}
          </div>
        );
      })}
    </>
  );
}

function styleLines(text: string): { kind: "rules"; items: string[] } | { kind: "prose"; text: string } {
  const lines = text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length && lines.every((line) => /^[-–•](\s|$)/.test(line))) {
    return { kind: "rules", items: lines.map((line) => line.replace(/^[-–•]\s*/, "")) };
  }
  return { kind: "prose", text };
}

function StyleReadout({ text }: { text: string }) {
  const parsed = styleLines(text);
  if (!text.trim()) return <p className="style-empty">Belum ada aturan.</p>;
  if (parsed.kind === "rules") {
    return (
      <ol className="style-rules">
        {parsed.items.map((item, index) => (
          <li key={index} title={item}>
            <span>{item}</span>
          </li>
        ))}
      </ol>
    );
  }
  return <pre>{parsed.text}</pre>;
}

function ruleBody(items: string[]) {
  return items.map((item) => `- ${item.replace(/\s*\n\s*/g, " ").trimEnd()}`).join("\n");
}

/** One field per rule. The saved text stays a dash list, the same shape Claude already reads. */
function StyleEditor({
  label,
  value,
  onChange,
  save,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  save: ReactNode;
}) {
  const parsed = styleLines(value);
  const root = useRef<HTMLDivElement>(null);
  const proseRef = useRef<HTMLTextAreaElement>(null);
  const prose = parsed.kind === "prose" && value.trim();
  const items = parsed.kind === "rules" ? parsed.items : [];
  useEffect(() => {
    const last = prose ? proseRef.current : root.current?.querySelectorAll("textarea")[items.length - 1];
    last?.scrollIntoView?.({ block: "center" });
    last?.focus();
  }, []);
  if (prose) {
    return (
      <div className="style-editor">
        <textarea ref={proseRef} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
        <div className="style-editor-actions">{save}</div>
      </div>
    );
  }
  const write = (next: string[]) => onChange(next.length ? ruleBody(next) : "");
  return (
    <div ref={root} className="style-editor">
      <ol className="style-rules editing">
        {items.map((item, index) => (
          <li key={index}>
            <RuleField
              label={`Aturan ${index + 1}`}
              value={item}
              onChange={(text) => {
                const next = items.slice();
                next[index] = text;
                write(next);
              }}
            />
            <button type="button" className="style-remove" aria-label={`Hapus aturan ${index + 1}`} onClick={() => write(items.filter((_, i) => i !== index))}>
              Hapus
            </button>
          </li>
        ))}
      </ol>
      <div className="style-editor-actions">
        <button type="button" className="mini" onClick={() => write([...items, ""])}>
          Tambah aturan
        </button>
        {save}
      </div>
    </div>
  );
}

function RuleField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const el = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={el}
      className="style-rule"
      aria-label={label}
      rows={2}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
    />
  );
}

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Versions this box had before each change, newest first. Restoring opens it in the editor; nothing is saved until Simpan. */
function StyleHistory({ versions, onRestore }: { versions: StyleVersion[]; onRestore: (v: StyleVersion) => void }) {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <div className="hist">
      <div className="hint2">Versi sebelum tiap perubahan (maks. 50 terakhir). Tanggal = kapan versi itu diganti.</div>
      {versions.map((v) => (
        <div key={v.id} className="hv">
          <div className="hh">
            <span>Dipakai sampai {fmtWhen(v.replaced_at)}</span>
            <span>
              <button type="button" className="mini" onClick={() => setShown(shown === v.id ? null : v.id)}>
                {shown === v.id ? "Sembunyikan" : "Lihat"}
              </button>
              <button type="button" className="mini" onClick={() => onRestore(v)}>
                Balikin ke versi ini
              </button>
            </span>
          </div>
          {shown === v.id ? <pre>{v.body}</pre> : null}
        </div>
      ))}
    </div>
  );
}
