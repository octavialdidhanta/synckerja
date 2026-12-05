/**
 * A Bank Motion Graphic card showing the brand's own version of a component (Gaya baku + saved Atur) with the same
 * AgentReel the Agent renders: a still frame, and the animation while the pointer is on it (or after a tap).
 * Loaded lazily with the Player, like Atur.
 */
import { Player, Thumbnail } from "@remotion/player";
import { useState } from "react";
import {
  AgentReel,
  type TextItem,
  type TextStyle,
} from "./agentReel/AgentReel";

const FPS = 30;
const FONTS = {
  bold: "agent-fonts/Poppins-Bold.ttf",
  serif: "agent-fonts/InstrumentSerif-Regular.ttf",
  condensed: "agent-fonts/Anton-Regular.ttf",
};

export default function LivePreview({
  label,
  seconds,
  styles,
  texts,
}: {
  label: string;
  seconds: number;
  styles: Record<string, TextStyle>;
  texts: TextItem[];
}) {
  const [playing, setPlaying] = useState(false);
  const frames = Math.max(1, Math.round(seconds * FPS));
  const person = texts.some((t) => t.behind_person);
  const props = {
    video: "agent-previews/_bg.mp4",
    framesDir: null,
    fps: FPS,
    durationInFrames: frames,
    texts,
    styles,
    fonts: FONTS,
    foreground: person ? "agent-previews/_person.webm" : null,
    foregroundFrom: 0,
    outro: null,
  };
  // Still frame late in the sample, when the motion has landed (same moment as the Agent's poster).
  const still = Math.min(frames - 1, Math.round(frames * 0.7));
  const common = {
    component: AgentReel,
    inputProps: props,
    durationInFrames: frames,
    compositionWidth: 1080,
    compositionHeight: 1920,
    fps: FPS,
    style: { width: "100%", height: "100%" },
  };
  return (
    <div
      className="mcard-live"
      role="button"
      tabIndex={0}
      aria-label={`Putar versi tersimpan ${label}`}
      onMouseEnter={() => setPlaying(true)}
      onMouseLeave={() => setPlaying(false)}
      onFocus={() => setPlaying(true)}
      onBlur={() => setPlaying(false)}
      onClick={() => setPlaying((p) => !p)}
    >
      <div className="mcard-live-frame">
        {playing ? (
          <Player {...common} autoPlay loop />
        ) : (
          <Thumbnail {...common} frameToDisplay={still} />
        )}
      </div>
    </div>
  );
}
