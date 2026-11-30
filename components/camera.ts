import { edges, GRID_H, GRID_W } from "@/lib/align";

/** 画面に見えている範囲だけを切り出す。見えない物に枠が付かないようにするため */
export function drawVisible(v: HTMLVideoElement, canvas: HTMLCanvasElement, long: number) {
  const w = v.clientWidth || v.videoWidth;
  const h = v.clientHeight || v.videoHeight;
  const scale = Math.max(w / v.videoWidth, h / v.videoHeight);
  const sw = w / scale;
  const sh = h / scale;
  const k = Math.min(1, long / Math.max(sw, sh));
  canvas.width = Math.max(1, Math.round(sw * k));
  canvas.height = Math.max(1, Math.round(sh * k));
  canvas.getContext("2d")!.drawImage(
    v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height,
  );
}

export const toJpeg = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", q));

export function luma(src: CanvasImageSource, canvas: HTMLCanvasElement, w: number, h: number) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++)
    out[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
  return out;
}

export const outline = (src: CanvasImageSource, canvas: HTMLCanvasElement) =>
  edges(luma(src, canvas, GRID_W, GRID_H));

export function diff(a: Uint8Array, b: Uint8Array) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}
