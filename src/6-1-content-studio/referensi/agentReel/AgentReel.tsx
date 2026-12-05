/* eslint-disable */
// @ts-nocheck
/**
 * COPY of synckerja-agent remotion/AgentReel.tsx (@ a0e8faf), the exact component the Agent renders with, so
 * Bank Motion Graphic → Atur previews the same pixels. Do not edit here: change it in the Agent, then copy it again
 * (scripts/sync-agent-reel.sh). agentReel.test.ts guards the copy against edits.
 */
/**
 * The Agent's render template: the cut footage (base.mp4, already frame-exact 1080x1920 30 fps) with the
 * spec's on-screen texts on top. Text boxes follow render_preview.py so a render looks like the previews
 * Claude made before: size × 6.5 px, CapCut x/y (-1..1, y up), stroke, rounded background, max width.
 * When `foreground` is set (person WebM with alpha from RVM), texts with behind_person sit under that layer.
 * Audio is mixed afterwards with ffmpeg (ducking + loudnorm), so this video is muted.
 */
import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Html5Video,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export interface TextStyle {
  size: number;
  color?: string;
  bg?: string;
  bg_alpha?: number;
  stroke?: string;
  stroke_width?: number;
  bold?: boolean;
  font?: "poppins" | "instrument-serif" | "anton";
  /** Letters drawn as outline only (stroke in `stroke`, else `color`), no fill. */
  hollow?: boolean;
  /** Soft drop shadow so light letters read on bright footage (set by the Agent after looking at the footage). */
  shadow?: boolean;
  x?: number;
  y?: number;
  max_width?: number;
  /** anim "highlight": colour of the word being spoken. */
  highlight?: string;
}

export interface WordTime {
  text: string;
  /** seconds on the final video */
  start: number;
  end: number;
}

export interface TextItem {
  text: string;
  start: number;
  end: number;
  style: string;
  layer?: number;
  anim?: "none" | "fade" | "pop" | "typewriter" | "menu_label" | "highlight" | "pop_shake" | "slide" | "wa_button" | "rise" | "pop_blur";
  /** anim "highlight": when each word is spoken (from the VO word timings). Optional. */
  words?: WordTime[];
  /** When true and a person foreground exists, this text is drawn under the person. */
  behind_person?: boolean;
}

export interface OutroItem {
  kind: "halftone";
  seconds?: number;
  /** file name inside the public dir */
  logo?: string | null;
}

export interface AgentReelProps {
  video: string;
  /** Folder in public with the cut as 000001.jpg… (frame-exact). When missing, base.mp4 plays through <video>. */
  framesDir?: string | null;
  /** Output frame rate (the footage's own rate). Defaults to 30. */
  fps?: number;
  durationInFrames: number;
  texts: TextItem[];
  styles: Record<string, TextStyle>;
  /** file names inside the public dir; missing fonts fall back to the system sans */
  fonts: { bold?: string; serif?: string; emoji?: string; condensed?: string };
  /** Transparent person WebM (VP9 + alpha) from RVM; sits above behind_person texts. */
  foreground?: string | null;
  /** Frame of the final video where the foreground WebM starts (it only covers the behind-person window). */
  foregroundFrom?: number;
  /** One person WebM per behind-person window (Agent 0.1.53+); used instead of foreground when given. */
  foregrounds?: Array<{ file: string; from: number; frames?: number }>;
  outro?: OutroItem | null;
  [key: string]: unknown;
}

function rgba(hex: string, alpha = 1): string {
  const h = hex.replace("#", "");
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return `rgba(${n(0)},${n(2)},${n(4)},${alpha})`;
}

function useFonts(fonts: AgentReelProps["fonts"]) {
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    const load = async (family: string, file?: string) => {
      if (!file) return;
      try {
        const face = new FontFace(family, `url(${staticFile(file)})`);
        await face.load();
        (document.fonts as unknown as { add: (f: FontFace) => void }).add(face);
      } catch {
        // A missing font must not stop the render; the fallback sans is used.
      }
    };
    void Promise.all([
      load("AgentBold", fonts.bold),
      load("AgentSerif", fonts.serif),
      load("AgentEmoji", fonts.emoji),
      load("AgentCondensed", fonts.condensed),
    ]).then(
      () => continueRender(handle),
    );
  }, [fonts, handle]);
}

/**
 * Word windows for anim "highlight", in frames from the start of the text. With word timings from the VO they are
 * used as given; without them the words light up one after another, each for a share of the time matching its length.
 */
export function wordWindows(item: TextItem, fps: number, durationInFrames: number): Array<{ text: string; from: number; to: number }> {
  if (item.words && item.words.length > 0) {
    return item.words.map((w) => ({
      text: w.text,
      from: Math.round((w.start - item.start) * fps),
      to: Math.round((w.end - item.start) * fps),
    }));
  }
  const tokens = item.text.split(/\s+/).filter(Boolean);
  const weights = tokens.map((t) => Math.max(2, Array.from(t).length));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const span = Math.max(1, Math.round(durationInFrames * 0.92));
  let at = 0;
  return tokens.map((t, i) => {
    const len = (weights[i]! / total) * span;
    const w = { text: t, from: Math.round(at), to: Math.round(at + len) };
    at += len;
    return w;
  });
}

/**
 * anim "wa_button" (CTWA closer button): pops in, then pulses gently while it stays on screen.
 * Returns the scale for one frame; pure so it can be tested.
 */
export function waButtonScale(frame: number, fps: number): number {
  const popFrames = Math.max(1, Math.round(fps * 0.35));
  if (frame < popFrames) {
    const p = frame / popFrames;
    // ease-out back: overshoots a little, then lands on 1
    const c = 1.7;
    return 0.6 + 0.4 * (1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2));
  }
  const t = (frame - popFrames) / fps;
  return 1 + 0.06 * Math.sin(t * Math.PI * 2 * 1.25) ** 2;
}

/**
 * anim "pop_blur" (hook): pops in like "pop", stays sharp, then leaves by blurring out while it grows a little and
 * fades (the last ~0.35 s, at most a third of the text's time). Pure so it can be tested.
 */
export function popBlur(frame: number, fps: number, durationInFrames: number): { scale: number; opacity: number; blur: number } {
  const inFrames = Math.max(1, Math.round(fps * 0.3));
  const scaleIn = frame < inFrames ? spring({ frame, fps, config: { damping: 12, stiffness: 180, mass: 0.6 }, from: 0.6, to: 1 }) : 1;
  const outFrames = Math.max(1, Math.min(Math.round(fps * 0.35), Math.floor(durationInFrames / 3)));
  const outFrom = durationInFrames - outFrames;
  const p = frame <= outFrom ? 0 : Math.min(1, (frame - outFrom) / outFrames);
  return { scale: scaleIn * (1 + 0.15 * p), opacity: 1 - p, blur: Math.round(28 * p * 10) / 10 };
}

/** anim "rise" (location label): rises from below and fades in. Pixels below its place and opacity for one frame. */
export function riseOffset(frame: number, fps: number): { dy: number; opacity: number } {
  const frames = Math.max(1, Math.round(fps * 0.4));
  const p = Math.min(1, frame / frames);
  const eased = 1 - Math.pow(1 - p, 3);
  return { dy: Math.round((1 - eased) * 120), opacity: Math.min(1, p * 1.6) };
}

/** A plain chat-bubble icon for the WhatsApp button (not a brand logo), sized to the text. */
const ChatIcon: React.FC<{ size: number; color: string }> = ({ size, color }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ marginRight: size * 0.35, flex: "none" }} aria-hidden>
    <path
      d="M12 2.5c-5.2 0-9.5 3.9-9.5 8.8 0 2.6 1.2 4.9 3.2 6.5L5 21.5l4.2-2.2c.9.2 1.8.3 2.8.3 5.2 0 9.5-3.9 9.5-8.8S17.2 2.5 12 2.5z"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinejoin="round"
    />
    <path d="M8.6 8.4c.3-.6.8-.6 1.1-.1l.7 1.3c.2.3.1.7-.1 1l-.4.4c.5 1 1.3 1.8 2.3 2.3l.4-.4c.3-.2.7-.3 1-.1l1.3.7c.5.3.5.8-.1 1.1-.9.6-2 .7-3 .2-1.6-.8-2.9-2.1-3.7-3.7-.5-1-.4-2.1.2-3z" fill={color} />
  </svg>
);

/** Margin kept between a left-anchored label (menu_label) and the right edge of the 1080 px frame. */
export const MENU_RIGHT_MARGIN = 40;

/**
 * Widest a left-anchored growing label may get: its max_width, but never past the right edge of the frame, so a
 * long label wraps onto a new line instead of being cut off.
 */
export function menuMaxWidth(left: number, maxWidth = 0.9): number {
  return Math.max(120, Math.min(maxWidth * 1080, 1080 - MENU_RIGHT_MARGIN - left));
}

const TextBox: React.FC<{ item: TextItem; style: TextStyle; durationInFrames: number }> = ({ item, style, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const px = style.size * 6.5;
  // Hollow letters always have an outline: the stroke colour, else the text colour, at least 3% of the size.
  const strokeColor = style.stroke ?? (style.hollow ? style.color ?? "#FFFFFF" : undefined);
  const strokePx = strokeColor ? px * (style.stroke_width ?? (style.hollow ? 0.035 : 0.08)) * 0.9 : 0;
  const pad = style.bg ? px * 0.45 : 0;
  const cx = 540 + (style.x ?? 0) * 540;
  const cy = 960 - (style.y ?? 0) * 960;
  const family =
    style.font === "instrument-serif"
      ? "AgentSerif, AgentEmoji, serif"
      : style.font === "anton"
        ? "AgentCondensed, AgentEmoji, 'Anton', Impact, sans-serif"
        : `AgentBold, AgentEmoji, 'Poppins', Arial, sans-serif`;

  const anim = item.anim ?? "none";
  const fadeFrames = Math.min(6, Math.floor(durationInFrames / 3));
  let opacity = 1;
  let scale = 1;
  let shown = item.text;
  let slideX = 0;
  let slideY = 0;
  let shakeDeg = 0;
  let shakeX = 0;
  let blurPx = 0;
  if (anim === "fade" && fadeFrames > 0) {
    opacity = Math.min(
      interpolate(frame, [0, fadeFrames], [0, 1], { extrapolateRight: "clamp" }),
      interpolate(frame, [durationInFrames - fadeFrames, durationInFrames], [1, 0], { extrapolateLeft: "clamp" }),
    );
  } else if (anim === "pop") {
    scale = spring({ frame, fps, config: { damping: 12, stiffness: 180, mass: 0.6 }, from: 0.6, to: 1 });
  } else if (anim === "typewriter") {
    const chars = Array.from(item.text);
    const typing = Math.max(1, Math.min(fps, Math.round(durationInFrames * 0.4)));
    shown = chars.slice(0, Math.ceil((Math.min(frame + 1, typing) / typing) * chars.length)).join("");
  } else if (anim === "pop_blur") {
    const b = popBlur(frame, fps, durationInFrames);
    scale = b.scale;
    opacity = b.opacity;
    blurPx = b.blur;
  } else if (anim === "pop_shake") {
    // Pop in, then a short small shake that settles (Gaya baku: muncul pop per baris dengan getar kecil).
    scale = spring({ frame, fps, config: { damping: 12, stiffness: 180, mass: 0.6 }, from: 0.6, to: 1 });
    const settle = Math.max(0, 1 - frame / Math.round(fps * 0.5));
    shakeDeg = Math.sin(frame * 2.4) * 3 * settle;
    shakeX = Math.sin(frame * 3.1) * 6 * settle;
  } else if (anim === "slide") {
    slideX = interpolate(frame, [0, 8], [-160, 0], { extrapolateRight: "clamp" });
    opacity = interpolate(frame, [0, 5], [0, 1], { extrapolateRight: "clamp" });
  } else if (anim === "highlight") {
    scale = spring({ frame, fps, config: { damping: 14, stiffness: 200, mass: 0.5 }, from: 0.85, to: 1 });
  } else if (anim === "menu_label") {
    const chars = Array.from(item.text);
    const perFrame = 20 / fps;
    shown = chars.slice(0, Math.min(chars.length, Math.floor(frame * perFrame) + 1)).join("");
    slideX = interpolate(frame, [0, 8], [-140, 0], { extrapolateRight: "clamp" });
  } else if (anim === "wa_button") {
    scale = waButtonScale(frame, fps);
  } else if (anim === "rise") {
    const r = riseOffset(frame, fps);
    slideY = r.dy;
    opacity = r.opacity;
  }

  const menu = anim === "menu_label";
  return (
    <div
      style={{
        position: "absolute",
        left: cx,
        top: cy,
        transform: menu
          ? `translate(${slideX}px, -50%)`
          : `translate(calc(-50% + ${slideX + shakeX}px), calc(-50% + ${slideY}px)) scale(${scale}) rotate(${shakeDeg}deg)`,
        maxWidth: menu ? menuMaxWidth(cx, style.max_width) : (style.max_width ?? 0.9) * 1080,
        width: "max-content",
        padding: pad,
        borderRadius: menu ? px * 0.28 : anim === "wa_button" ? px * 2 : (px * 1.25 + 2 * pad) * 0.25,
        boxShadow: anim === "wa_button" ? "0 8px 24px rgba(0,0,0,0.28)" : undefined,
        background: style.bg ? rgba(style.bg, style.bg_alpha ?? 1) : undefined,
        color: style.hollow ? "transparent" : (style.color ?? "#FFFFFF"),
        fontFamily: family,
        // Anton has one weight; a synthetic bold would smear its narrow letters.
        fontWeight: style.font === "anton" ? 400 : style.bold ? 700 : 500,
        fontSize: px,
        lineHeight: 1.15,
        textAlign: menu ? "left" : "center",
        // The growing box wraps inside max_width instead of running off the screen (Gaya baku: at most 2 lines);
        // a label that fits on one line looks exactly as before.
        whiteSpace: "pre-wrap",
        display: anim === "wa_button" ? "flex" : undefined,
        alignItems: anim === "wa_button" ? "center" : undefined,
        opacity,
        // drop-shadow follows the drawn letters (outline only for hollow text), not the box.
        filter:
          [blurPx > 0 ? `blur(${blurPx}px)` : "", style.shadow ? `drop-shadow(0 0 ${px * 0.018}px rgba(0,0,0,0.6)) drop-shadow(0 ${px * 0.028}px ${px * 0.07}px rgba(0,0,0,0.35))` : ""]
            .filter(Boolean)
            .join(" ") || undefined,
        WebkitTextStroke: strokePx ? `${strokePx * 2}px ${strokeColor}` : undefined,
        paintOrder: "stroke fill",
      }}
    >
      {/* Typewriter lays out the full text and hides what is not typed yet, so lines and centring never move. */}
      {anim === "highlight" ? (
        <HighlightWords item={item} style={style} durationInFrames={durationInFrames} />
      ) : anim === "typewriter" ? (
        <>
          {shown}
          <span style={{ opacity: 0 }}>{item.text.slice(shown.length)}</span>
        </>
      ) : anim === "wa_button" ? (
        <>
          <ChatIcon size={px * 1.05} color={style.color ?? "#FFFFFF"} />
          <span>{shown}</span>
        </>
      ) : (
        shown
      )}
    </div>
  );
};

/** How much a short spoken word grows in anim "highlight". */
export const HIGHLIGHT_SCALE = 1.08;

/** Width of a space in Poppins Bold (em); every word gets HIGHLIGHT_PAD_EM more on each side (kept for all words so
 * lines never shift while words light up); SPACE_KEEP_EM of the gap stays clear next to the lit word. */
const SPACE_EM = 0.25;
export const HIGHLIGHT_PAD_EM = 0.06;
const SPACE_KEEP_EM = 0.04;

/**
 * Scale of the lit word: HIGHLIGHT_SCALE, but a long word grows less so that its growth on each side (about 0.62 em
 * per character in Poppins Bold) never covers the gap to the next word. The stroke (strokeEm per side, outside the
 * letters) already takes part of that gap, so the stroke width is counted too.
 */
export function highlightScale(word: string, strokeEm = 0): number {
  const width = Math.max(1, Array.from(word).length) * 0.62;
  const room = Math.max(0, SPACE_EM + HIGHLIGHT_PAD_EM - strokeEm - SPACE_KEEP_EM);
  return Math.floor(Math.min(HIGHLIGHT_SCALE, 1 + (2 * room) / width) * 1000) / 1000;
}

/** The phrase with the word being spoken in the highlight colour and slightly larger (Gaya baku subtitle). */
const HighlightWords: React.FC<{ item: TextItem; style: TextStyle; durationInFrames: number }> = ({ item, style, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const windows = wordWindows(item, fps, durationInFrames);
  const lit = style.highlight ?? "#FFD640";
  // Stroke outside the letters, in em per side (same formula as TextBox: px * stroke_width * 0.9).
  const strokeEm = style.stroke ? (style.stroke_width ?? 0.08) * 0.9 : 0;
  return (
    <>
      {windows.map((w, i) => {
        const on = frame >= w.from && frame < w.to;
        return (
          <React.Fragment key={i}>
            {i > 0 ? " " : null}
            <span
              style={{
                display: "inline-block",
                padding: `0 ${HIGHLIGHT_PAD_EM}em`,
                color: on ? lit : undefined,
                transform: on ? `scale(${highlightScale(w.text, strokeEm)})` : undefined,
                transformOrigin: "50% 60%",
              }}
            >
              {w.text}
            </span>
          </React.Fragment>
        );
      })}
    </>
  );
};

/** Frame N of the cut. `offset` turns a Sequence's local frame back into the composition frame. */
const BaseFrame: React.FC<{ video: string; framesDir?: string | null; offset?: number }> = ({ video, framesDir, offset = 0 }) => {
  const frame = useCurrentFrame();
  if (framesDir) {
    const name = `${framesDir}/${String(frame + offset + 1).padStart(6, "0")}.jpg`;
    return <Img src={staticFile(name)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />;
  }
  return <Html5Video src={staticFile(video)} muted />;
};

/** Last ~1s: the same footage as growing print dots, a slow logo zoom, then white. */
const HalftoneOutro: React.FC<{ video: string; framesDir?: string | null; offset: number; logo?: string | null; frames: number }> = ({
  video,
  framesDir,
  offset,
  logo,
  frames,
}) => {
  const frame = useCurrentFrame();
  const p = Math.min(1, frame / Math.max(1, frames - 1));
  const dot = interpolate(p, [0, 1], [5, 26]);
  const gap = dot * 1.45;
  const white = interpolate(p, [0.62, 1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const logoScale = interpolate(p, [0, 0.75], [0.7, 1.12], { extrapolateRight: "clamp" });
  const mask = `radial-gradient(circle, #000 ${dot * 0.42}px, transparent ${dot * 0.62}px)`;
  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          WebkitMaskImage: mask,
          maskImage: mask,
          WebkitMaskSize: `${gap}px ${gap}px`,
          maskSize: `${gap}px ${gap}px`,
          filter: "grayscale(0.25) contrast(1.4)",
        }}
      >
        <BaseFrame video={video} framesDir={framesDir} offset={offset} />
      </AbsoluteFill>
      {logo ? (
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: 1 - white }}>
          <img src={staticFile(logo)} alt="" style={{ width: 420, height: 420, objectFit: "contain", transform: `scale(${logoScale})` }} />
        </AbsoluteFill>
      ) : null}
      <AbsoluteFill style={{ backgroundColor: "#FFFFFF", opacity: white }} />
    </AbsoluteFill>
  );
};

function TextLayer({
  texts,
  styles,
  fps,
}: {
  texts: TextItem[];
  styles: Record<string, TextStyle>;
  fps: number;
}) {
  const ordered = [...texts].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
  return (
    <>
      {ordered.map((t, i) => {
        const from = Math.round(t.start * fps);
        const duration = Math.max(1, Math.round(t.end * fps) - from);
        const style = styles[t.style];
        if (!style) return null;
        return (
          <Sequence key={i} from={from} durationInFrames={duration} layout="none">
            <TextBox item={t} style={style} durationInFrames={duration} />
          </Sequence>
        );
      })}
    </>
  );
}

export const AgentReel: React.FC<AgentReelProps> = ({
  video,
  framesDir,
  texts,
  styles,
  fonts,
  foreground,
  foregroundFrom = 0,
  foregrounds,
  outro,
  durationInFrames,
}) => {
  useFonts(fonts);
  const { fps } = useVideoConfig();
  const layers: Array<{ file: string; from: number; frames?: number }> =
    foregrounds && foregrounds.length ? foregrounds : foreground ? [{ file: foreground, from: foregroundFrom }] : [];
  const hasFg = layers.length > 0;
  const behind = hasFg ? texts.filter((t) => t.behind_person) : [];
  const front = hasFg ? texts.filter((t) => !t.behind_person) : texts;
  const outroFrames = outro?.kind === "halftone" ? Math.max(1, Math.round((outro.seconds ?? 1) * fps)) : 0;
  const outroFrom = Math.max(0, durationInFrames - outroFrames);
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {/* One JPEG per frame: frame-exact. (<video> repeated frames on missed seeks; OffthreadVideo failed on Windows.) */}
      <BaseFrame video={video} framesDir={framesDir} />
      {behind.length > 0 ? <TextLayer texts={behind} styles={styles} fps={fps} /> : null}
      {/* OffthreadVideo + transparent: needed so VP9 alpha composites in the Remotion frame buffer. */}
      {layers.map((l) => (
        // The layer ends with its window: past the WebM's last frame the person must not stay on screen.
        <Sequence key={l.file} from={l.from} durationInFrames={l.frames} layout="absolute-fill">
          <OffthreadVideo src={staticFile(l.file)} muted transparent style={{ width: "100%", height: "100%" }} />
        </Sequence>
      ))}
      <TextLayer texts={front} styles={styles} fps={fps} />
      {outroFrames > 0 ? (
        <Sequence from={outroFrom} durationInFrames={outroFrames}>
          <HalftoneOutro video={video} framesDir={framesDir} offset={outroFrom} logo={outro?.logo} frames={outroFrames} />
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};
