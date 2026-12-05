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
  { value: "anton", label: "Anton (tinggi sempit)" },
];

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
  isStandard,
  saving,
  mattingReady = true,
  onSave,
  onClose,
}: {
  /** A laptop of this organization can separate the person (Agent with the SAM2+RVM models). */
  mattingReady?: boolean;
  component: AgentComponent;
  entry: ManifestComponent;
  tuning: Record<string, StyleTuning> | undefined;
  isStandard: boolean;
  saving: boolean;
  onSave: (tuning: Record<string, StyleTuning>) => void;
  onClose: () => void;
}) {
  const [styles, setStyles] = useState(() => tunedStyles(entry, tuning));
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
  const canBehind = entry.settings.some((s) => s.prop === "behind");
  // What the render draws: for Hook condensed the sliders are maximum sizes and long words shrink to fit.
  const shown =
    entry.key === "hook_condensed_blur" && texts.length === 2
      ? layoutCondensed(
          styles,
          texts[0]!.text,
          texts[1]!.text,
          styles.hook_top?.size !== entry.styles.hook_top?.size,
        )
      : styles;
  const set = (s: ManifestSetting, value: string | number | boolean) =>
    setStyles((prev) => {
      const next = {
        ...prev,
        [s.style]: { ...prev[s.style]!, [s.prop]: value },
      };
      return entry.key === "hook_condensed_blur" ? stackCondensed(next) : next;
    });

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
            <b>Atur {component.label}</b>
            <button
              type="button"
              className="mini"
              onClick={onClose}
              aria-label="Tutup"
            >
              ✕
            </button>
          </div>
          <div className="hint2">
            Preview ini komponen yang sama dengan yang dirender Agent.
          </div>
          <div className="mtune-sec">Teks contoh</div>
          {entry.texts.map((t, i) => (
            <input
              key={i}
              className="mtune-in"
              aria-label={`Teks contoh ${i + 1}`}
              value={words[i] ?? ""}
              onChange={(e) =>
                setWords((w) => w.map((x, j) => (j === i ? e.target.value : x)))
              }
            />
          ))}
          {entry.settings.length ? (
            <div className="mtune-sec">Setelan</div>
          ) : null}
          {entry.settings.map((s) => {
            const v = current(styles[s.style], s);
            const id = `t-${s.style}-${s.prop}`;
            return (
              <label key={id} className="mtune-row" htmlFor={id}>
                <span>{s.label}</span>
                {s.type === "color" ? (
                  <input
                    id={id}
                    type="color"
                    value={String(v)}
                    onChange={(e) => set(s, e.target.value.toUpperCase())}
                  />
                ) : s.type === "toggle" ? (
                  <input
                    id={id}
                    type="checkbox"
                    checked={Boolean(v)}
                    onChange={(e) => set(s, e.target.checked)}
                  />
                ) : s.type === "font" ? (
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
                ) : (
                  <span className="mtune-num">
                    <input
                      id={id}
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={Number(v)}
                      onChange={(e) => set(s, Number(e.target.value))}
                    />
                    <output>
                      {Number(v).toFixed(
                        s.step && s.step < 0.01
                          ? 3
                          : s.step && s.step < 1
                            ? 2
                            : 0,
                      )}
                    </output>
                  </span>
                )}
              </label>
            );
          })}
          {canBehind && person ? (
            <div className="hint2 mtune-note">
              Di belakang orang dipakai untuk hook pembuka. Momen lain (mis.
              detik 20–24): minta Claude menaruh teks itu di belakang orang saat
              order video. Kalau shot-nya bukan orang, teksnya otomatis di
              depan. Siluet ini contoh; di shot dengan dua orang, yang menutupi
              huruf cuma satu orang. Safari tidak menampilkan siluet.
              {!mattingReady ? (
                <b>
                  {" "}
                  Laptop Agent belum siap memisahkan orang: sampai siap, teks
                  ini dirender di depan.
                </b>
              ) : null}
            </div>
          ) : null}
          {component.key === "hook_condensed_blur" ? (
            <div className="hint2">
              Teks hook yang panjang otomatis dikecilkan saat render supaya muat
              satu baris.
            </div>
          ) : null}
          <div className="mtune-act">
            <button
              type="button"
              className="mini"
              disabled={saving}
              onClick={() => setStyles(tunedStyles(entry, undefined))}
            >
              Reset ke bawaan
            </button>
            <button
              type="button"
              className="mini pri"
              disabled={saving}
              onClick={() => onSave(tuningDiff(entry, styles))}
            >
              {isStandard ? "Simpan setelan" : "Simpan & jadikan standar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
