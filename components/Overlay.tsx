"use client";
import { useEffect, useState } from "react";
import type { Item, Result } from "@/lib/types";

const STEP_MS = 1100;
const mid = ({ box: [a, b, c, d] }: Item) => ({ x: (a + c) / 2, y: (b + d) / 2 });
export const VERB = { move: "へ移動", grasp: "を掴む", release: "に置く" };

/** 仮想ロボットの進み具合。結果が替われば最初から数え直す */
export function useSteps(result: Result | null, halted: boolean) {
  const [at, setAt] = useState({ id: "", n: 0 });
  const id = result?.id ?? "";
  const total = result?.steps.length ?? 0;
  const n = at.id === id ? at.n : 0;
  useEffect(() => {
    if (halted || n >= total) return;
    const t = setTimeout(() => setAt({ id, n: n + 1 }), STEP_MS);
    return () => clearTimeout(t);
  }, [id, n, total, halted]);
  return { n, total, replay: () => setAt({ id, n: 0 }) };
}

/** 各手順を終えた時点での、アームの位置と物の位置 */
function poseAt({ items, steps }: Result, n: number) {
  const pos = items.map(mid);
  let arm = { x: 500, y: 60 };
  let held = -1;
  for (const s of steps.slice(0, n)) {
    if (s.action === "move") arm = pos[s.target];
    else if (s.action === "grasp") held = s.target;
    else held = -1;
    if (held >= 0) pos[held] = arm;
  }
  return { arm, held, pos };
}

/** 枠と仮想ロボット。画像と同じ大きさの要素の中に置く */
export function Overlay({ result, n }: { result: Result; n: number }) {
  const { arm, held, pos } = poseAt(result, n);
  const transition = `left ${STEP_MS - 200}ms ease, top ${STEP_MS - 200}ms ease`;
  return (
    <>
      {result.items.map((it, i) => {
        const [x1, y1, x2, y2] = it.box;
        const o = mid(it);
        return (
          <div
            key={i}
            className={`absolute border-2 ${held === i ? "border-arm" : "border-eye"}`}
            style={{
              left: `${(x1 + pos[i].x - o.x) / 10}%`,
              top: `${(y1 + pos[i].y - o.y) / 10}%`,
              width: `${(x2 - x1) / 10}%`,
              height: `${(y2 - y1) / 10}%`,
              transition,
            }}
          >
            <span className="absolute left-0 top-0 max-w-40 truncate bg-eye px-1 text-xs font-medium text-ink">
              {it.label}
            </span>
          </div>
        );
      })}
      {result.steps.length > 0 && (
        <div
          aria-hidden
          className={`absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-arm ${held >= 0 ? "bg-arm/60" : ""}`}
          style={{ left: `${arm.x / 10}%`, top: `${arm.y / 10}%`, transition }}
        />
      )}
    </>
  );
}
