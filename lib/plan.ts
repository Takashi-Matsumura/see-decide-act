import type { Box, Item, Step } from "./types";

/** モデル出力の座標は信用せず、範囲に収めて潰れた枠は捨てる。添字は保つため null を返す */
export function toItem(v: { label: string; bbox_2d: number[] }): Item | null {
  const c = v.bbox_2d.map((n) => Math.max(0, Math.min(1000, Math.round(n))));
  const box: Box = [
    Math.min(c[0], c[2]), Math.min(c[1], c[3]), Math.max(c[0], c[2]), Math.max(c[1], c[3]),
  ];
  if (box[2] - box[0] < 3 || box[3] - box[1] < 3) return null;
  return { label: String(v.label).slice(0, 40), box };
}

/** 位置の言葉はモデルに書かせず、検出した枠から計算する（枠と言葉の食い違いを防ぐ） */
export function where([x1, y1, x2, y2]: Box) {
  const x = (x1 + x2) / 2;
  const y = (y1 + y2) / 2;
  const h = x < 350 ? "左" : x > 650 ? "右" : "";
  const v = y < 350 ? "上" : y > 650 ? "下" : "";
  return h || v ? `画面の${h}${v}` : "画面の中央";
}

/** ロボットの状態を模して手順を検証する。不正なら理由を返す */
export function validatePlan(items: (Item | null)[], steps: Step[]): string | null {
  let at = -1;
  let held = -1;
  let moved = false;
  for (const s of steps) {
    if (!items[s.target]) return "存在しない物体を指定しました";
    if (s.action === "move") {
      if (s.target === held) return "持っている物自身へは動けません";
      at = s.target;
    } else if (s.action === "grasp") {
      if (held !== -1) return "すでに物を持っています";
      if (at !== s.target) return "物の位置へ動く前に掴もうとしました";
      held = s.target;
    } else {
      if (held === -1) return "何も持たずに離そうとしました";
      if (at !== s.target || at === held) return "置き場所へ動く前に離そうとしました";
      held = -1;
      moved = true;
    }
  }
  if (held !== -1 && moved) return "物を持ったまま終わりました";
  return null;
}
