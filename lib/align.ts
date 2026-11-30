/** 判断したときの画像と今の映像が、同じ場所を写しているかを見分ける */
export const GRID_W = 72;
export const GRID_H = 96;
const MIN_NCC = 0.7;
/** 一度ずれたあとは、続けてこの回数そろうまでライブに戻さない（ちらつき防止） */
export const SETTLE = 5;

/**
 * 明るさの変化に左右されないよう、輪郭だけを取り出す。
 * 向きを残すのは、棚や格子のような繰り返し模様で、ずれても「同じ」と誤らないため
 */
export function edges(luma: ArrayLike<number>): Float32Array {
  const out = new Float32Array(GRID_W * GRID_H * 2);
  for (let y = 1; y < GRID_H - 1; y++)
    for (let x = 1; x < GRID_W - 1; x++) {
      const i = y * GRID_W + x;
      out[2 * i] = luma[i + 1] - luma[i - 1];
      out[2 * i + 1] = luma[i + GRID_W] - luma[i - GRID_W];
    }
  return out;
}

/** 正規化相互相関。無地などで判断できないときは 0（そろっていない扱い）にする */
export function similarity(a: Float32Array, b: Float32Array): number {
  let ma = 0, mb = 0;
  for (let i = 0; i < a.length; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= a.length;
  mb /= b.length;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  const flat = a.length * 4;
  return aa < flat || bb < flat ? 0 : ab / Math.sqrt(aa * bb);
}

/** ずれたらすぐ静止画にし、しばらくそろったらライブに戻す。streak は続けてそろった回数 */
export function nextAlign(s: { live: boolean; streak: number }, score: number) {
  if (score < MIN_NCC) return { live: false, streak: 0 };
  const streak = s.streak + 1;
  return { live: s.live || streak >= SETTLE, streak };
}
