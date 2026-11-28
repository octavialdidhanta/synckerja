/** Read one frame of a local reference video. Nothing is uploaded. */

function rgbHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

function dist(a: string, b: string): number {
  const n = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return Math.hypot(n(a, 1) - n(b, 1), n(a, 3) - n(b, 3), n(a, 5) - n(b, 5));
}

/** Dominant colors of a 48px frame, far enough apart to read as a palette. */
export function paletteFromPixels(data: Uint8ClampedArray, count = 5): string[] {
  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 16) {
    if (data[i + 3] < 200) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const cur = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    cur.n += 1;
    cur.r += r;
    cur.g += g;
    cur.b += b;
    buckets.set(key, cur);
  }
  const ranked = [...buckets.values()].sort((a, b) => b.n - a.n);
  const picked: string[] = [];
  for (const bucket of ranked) {
    const hex = rgbHex(bucket.r / bucket.n, bucket.g / bucket.n, bucket.b / bucket.n);
    if (picked.some((hex2) => dist(hex2, hex) < 36)) continue;
    picked.push(hex);
    if (picked.length === count) break;
  }
  return picked;
}

function openVideo(file: File): Promise<{ video: HTMLVideoElement; url: string }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  return new Promise((resolve, reject) => {
    video.onloadedmetadata = () => resolve({ video, url });
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("video"));
    };
  });
}

function seekTo(video: HTMLVideoElement, at: number): Promise<void> {
  const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.05) : at;
  const t = Math.min(Math.max(0, at), end);
  if (video.readyState >= 2 && Math.abs(video.currentTime - t) < 0.05) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => {
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", fail);
      resolve();
    };
    const fail = () => {
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", fail);
      reject(new Error("seek"));
    };
    video.addEventListener("seeked", done);
    video.addEventListener("error", fail);
    video.currentTime = t;
  });
}

async function frame(file: File, at: number, width: number): Promise<{ canvas: HTMLCanvasElement; url: string }> {
  const { video, url } = await openVideo(file);
  try {
    await seekTo(video, at);
    const canvas = document.createElement("canvas");
    const ratio = video.videoWidth > 0 ? video.videoHeight / video.videoWidth : 9 / 16;
    canvas.width = width;
    canvas.height = Math.max(1, Math.round(width * ratio));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return { canvas, url };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export async function sampleFrameColors(file: File, at: number): Promise<string[]> {
  const { canvas, url } = await frame(file, at, 48);
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    return paletteFromPixels(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function fileFromUrl(url: string): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("video");
  const blob = await response.blob();
  return new File([blob], "referensi.mp4", { type: blob.type || "video/mp4" });
}

/** Measures a frame served by the Agent. The response must allow this page to read it. */
export async function sampleFrameColorsFromUrl(url: string, at: number): Promise<string[]> {
  return sampleFrameColors(await fileFromUrl(url), at);
}

export async function downloadLookFrame(file: File, at: number, name: string): Promise<void> {
  const { canvas, url } = await frame(file, at, 960);
  try {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("blob");
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.click();
    URL.revokeObjectURL(href);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadLookFrameFromUrl(url: string, at: number, name: string): Promise<void> {
  await downloadLookFrame(await fileFromUrl(url), at, name);
}
