/**
 * Bank Motion Graphic → Atur: tune one component (colours, outline, size, font, position) and see it live in the same
 * AgentReel the Agent renders with (Remotion Player). Saving stores the values in Gaya baku "motion" under
 * settings.<component>.<style>; the MCP render draft applies them (services/mcp/src/tools/render/motionStandard.ts).
 *
 * Loaded lazily: the Player and AgentReel only download when someone opens Atur.
 */
import { Player } from "@remotion/player";
import { useEffect, useMemo, useState } from "react";
import {
  AgentReel,
  type TextItem,
  type TextStyle,
} from "./agentReel/AgentReel";
import type { AgentComponent, StyleTuning } from "./agentComponents";
import {
  tunedTexts,
  layoutCondensed,
  stackCondensed,
  tunedStyles,
  tuningDiff,
  type ManifestComponent,
  type ManifestSetting,
} from "./tuning";

const FPS = 30;
const FONTS = {
  bold: "agent-fonts/Poppins-Bold.ttf",
  serif: "agent-fonts/InstrumentSerif-Regular.ttf",
  condensed: "agent-fonts/Anton-Regular.ttf",
};
const FONT_OPTIONS: Array<{
  value: NonNullable<TextStyle["font"]>;
  label: string;
}> = [
  { value: "poppins", label: "Poppins Bold" },
  { value: "instrument-serif", label: "Instrument Serif" },
  { value: "anton", label: "Anton" },
];

/** Short names in the panel; the group (style) gives the context. */
const PROP_LABEL: Record<string, string> = {
  color: "Teks",
  stroke: "Outline",
  bg: "Kotak",
  highlight: "Menyala",
  size: "Ukuran",
  stroke_width: "Tebal outline",
  y: "Posisi",
  font: "Font",
  hollow: "Huruf berongga",
  behind: "Di belakang orang",
};
/** Order inside a group: colours, font, switches, then sliders. */
const PROP_ORDER = [
  "color",
  "stroke",
  "bg",
  "highlight",
  "font",
  "hollow",
  "behind",
  "size",
  "stroke_width",
  "y",
];

function groupLabel(componentKey: string, style: string): string {
  if (componentKey === "hook_condensed_blur")
    return style === "hook_top" ? "Baris atas" : "Baris utama";
  const names: Record<string, string> = {
    sub: "Subtitle",
    judul: "Judul",
    menu: "Label",
    info: "Label",
    cta_wa: "Tombol",
    cta_lokasi: "Label",
  };
  return names[style] ?? "Teks";
}

/** Defaults the renderer uses when a style leaves the property out (AgentReel TextBox). */
function current(
  style: TextStyle | undefined,
  s: ManifestSetting,
): string | number | boolean {
  const v = style?.[s.prop as keyof TextStyle];
  if (v !== undefined) return v as string | number | boolean;
  if (s.type === "toggle") return false;
  if (s.type === "font") return "poppins";
  if (s.type === "color") return s.prop === "color" ? "#FFFFFF" : "#000000";
  if (s.prop === "y") return 0;
  if (s.prop === "stroke_width") return 0.08;
  return s.min ?? 0;
}

export default function ComponentTuner({
  component,
  entry,
  tuning,
  brand,
  isStandard,
  saving,
  mattingReady = true,
  onSave,
  onClose,
}: {
  component: AgentComponent;
  entry: ManifestComponent;
  tuning: Record<string, StyleTuning> | undefined;
  /** What the draft gives each style from Gaya baku before Atur (services/mcp gayaStyles brandComponentStyles). */
  brand?: Record<string, TextStyle> | null;
  isStandard: boolean;
  saving: boolean;
  /** A laptop of this organization can separate the person (Agent with the SAM2+RVM models). */
  mattingReady?: boolean;
  onSave: (tuning: Record<string, StyleTuning>) => void;
  onClose: () => void;
}) {
  const [styles, setStyles] = useState(() => tunedStyles(entry, tuning, brand));
  const [words, setWords] = useState(() => entry.texts.map((t) => t.text));
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const texts = useMemo<TextItem[]>(
    () =>
      tunedTexts(entry, styles).map((t, i) => {
        const text = words[i]?.trim() || t.text;
        // Word timings belong to the sample sentence; a new sentence lights its words up evenly.
        return text === entry.texts[i]?.text
          ? t
          : { ...t, text, words: undefined };
      }),
    [entry, styles, words],
  );
  const person = texts.some((t) => t.behind_person);
  const condensed = entry.key === "hook_condensed_blur";
  const base = useMemo(
    () => tunedStyles(entry, undefined, brand),
    [entry, brand],
  );
  // What the render draws: for Hook condensed the sizes are maximums and long words shrink to fit.
  const shown =
    condensed && texts.length === 2
      ? layoutCondensed(
          styles,
          texts[0]!.text,
          texts[1]!.text,
          styles.hook_top?.size !== base.hook_top?.size,
        )
      : styles;
  const set = (s: ManifestSetting, value: string | number | boolean) =>
    setStyles((prev) => {
      const next = {
        ...prev,
        [s.style]: { ...prev[s.style]!, [s.prop]: value },
      };
      return condensed ? stackCondensed(next) : next;
    });

  // Settings grouped per style (Baris atas, Baris utama, Label …), each group in the same order.
  const groups = useMemo(() => {
    const byStyle = new Map<string, ManifestSetting[]>();
    for (const st of entry.settings)
      byStyle.set(st.style, [...(byStyle.get(st.style) ?? []), st]);
    // Groups follow the sample's text order (Hook condensed: Baris atas first).
    const order = (style: string) => {
      const i = entry.texts.findIndex((t) => t.style === style);
      return i < 0 ? 99 : i;
    };
    return [...byStyle.entries()]
      .sort((a, b) => order(a[0]) - order(b[0]))
      .map(([style, list]) => ({
        style,
        label: groupLabel(entry.key, style),
        colors: list
          .filter((x) => x.type === "color")
          .sort(
            (a, b) => PROP_ORDER.indexOf(a.prop) - PROP_ORDER.indexOf(b.prop),
          ),
        rest: list
          .filter((x) => x.type !== "color")
          .sort(
            (a, b) => PROP_ORDER.indexOf(a.prop) - PROP_ORDER.indexOf(b.prop),
          ),
      }));
  }, [entry]);

  const row = (s: ManifestSetting) => {
    const v = current(styles[s.style], s);
    const id = `t-${s.style}-${s.prop}`;
    const label = PROP_LABEL[s.prop] ?? s.label;
    if (s.type === "toggle")
      return (
        <label key={id} className="mtune-row" htmlFor={id}>
          <span>
            {label}
            {s.prop === "behind" ? (
              <span
                className="mtune-i"
                title="Hook pembuka saja. Momen lain: minta Claude saat order video. Shot tanpa orang: otomatis di depan."
              >
                ⓘ
              </span>
            ) : null}
          </span>
          <input
            id={id}
            type="checkbox"
            className="mtune-sw"
            checked={Boolean(v)}
            onChange={(e) => set(s, e.target.checked)}
          />
        </label>
      );
    if (s.type === "font")
      return (
        <label key={id} className="mtune-row" htmlFor={id}>
          <span>{label}</span>
          <select
            id={id}
            value={String(v)}
            onChange={(e) => set(s, e.target.value)}
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      );
    const digits = s.step && s.step < 0.01 ? 3 : s.step && s.step < 1 ? 2 : 0;
    return (
      <label key={id} className="mtune-row mtune-slider" htmlFor={id}>
        <span
          title={
            condensed && s.prop === "size"
              ? "Ukuran maksimum; teks panjang dikecilkan supaya muat satu baris"
              : undefined
          }
        >
          {label}
        </span>
        <input
          id={id}
          type="range"
          min={s.min}
          max={s.max}
          step={s.step}
          value={Number(v)}
          onChange={(e) => set(s, Number(e.target.value))}
        />
        <output>{Number(v).toFixed(digits)}</output>
      </label>
    );
  };

  return (
    <div className="mtune-backdrop" role="presentation" onClick={onClose}>
      <div
        className="mtune"
        role="dialog"
        aria-modal="true"
        aria-label={`Atur ${component.label}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mtune-player">
          <Player
            component={AgentReel}
            inputProps={{
              video: "agent-previews/_bg.mp4",
              framesDir: null,
              fps: FPS,
              durationInFrames: Math.round(entry.seconds * FPS),
              texts,
              styles: shown,
              fonts: FONTS,
              foreground: person ? "agent-previews/_person.webm" : null,
              foregroundFrom: 0,
              outro: null,
            }}
            durationInFrames={Math.round(entry.seconds * FPS)}
            compositionWidth={1080}
            compositionHeight={1920}
            fps={FPS}
            loop
            autoPlay
            controls
            style={{ width: "100%", aspectRatio: "9 / 16" }}
          />
        </div>
        <div className="mtune-side">
          <div className="mtune-h">
            <b>{component.label}</b>
            <button
              type="button"
              className="mini"
              onClick={onClose}
              aria-label="Tutup"
            >
              ✕
            </button>
          </div>
          <div className="mtune-words">
            {entry.texts.map((t, i) => (
              <input
                key={i}
                className="mtune-in"
                aria-label={`Teks contoh ${i + 1}`}
                value={words[i] ?? ""}
                onChange={(e) =>
                  setWords((w) =>
                    w.map((x, j) => (j === i ? e.target.value : x)),
                  )
                }
              />
            ))}
          </div>
          {groups.map((g) => (
            <section key={g.style} className="mtune-grp">
              {groups.length > 1 ? (
                <div className="mtune-sec">{g.label}</div>
              ) : null}
              {g.colors.length ? (
                <div className="mtune-colors">
                  {g.colors.map((s) => {
                    const id = `t-${s.style}-${s.prop}`;
                    return (
                      <label key={id} className="mtune-color" htmlFor={id}>
                        <input
                          id={id}
                          type="color"
                          value={String(current(styles[s.style], s))}
                          onChange={(e) => set(s, e.target.value.toUpperCase())}
                        />
                        <span>{PROP_LABEL[s.prop] ?? s.label}</span>
                      </label>
                    );
                  })}
                </div>
              ) : null}
              {g.rest.map(row)}
            </section>
          ))}
          {person && !mattingReady ? (
            <div className="mtune-warn">
              Laptop belum siap memisahkan orang: dirender di depan dulu.
            </div>
          ) : null}
          <div className="mtune-act">
            <button
              type="button"
              className="mini"
              disabled={saving}
              onClick={() => setStyles(tunedStyles(entry, undefined, brand))}
            >
              Reset
            </button>
            <button
              type="button"
              className="mini pri"
              disabled={saving}
              onClick={() => onSave(tuningDiff(entry, styles, brand))}
            >
              {component.role && !isStandard
                ? "Simpan & jadikan standar"
                : "Simpan"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
