"use client";
import { useEffect, useState } from "react";
import type { Item, Result } from "@/lib/types";

const STEP_MS = 1100;
const mid = ({ box: [a, b, c, d] }: Item) => ({ x: (a + c) / 2, y: (b + d) / 2 });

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

const VERB = { move: "へ移動", grasp: "を掴む", release: "に置く" };

/** AI が見た画像に、枠と仮想ロボットを重ねる。result.id を key にして使う */
type Props = { result: Result; halted: boolean; onStop: () => void };

export function FrameView({ result, halted, onStop }: Props) {
  const [n, setN] = useState(0);
  const total = result.steps.length;
  useEffect(() => {
    if (halted || n >= total) return;
    const t = setTimeout(() => setN(n + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [n, total, halted]);

  const { arm, held, pos } = poseAt(result, n);
  return (
    <figure className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-md bg-black">
        {/* eslint-disable-next-line @next/next/no-img-element -- メモリ上の data URL なので最適化の対象外 */}
        <img src={result.frame} alt="AI が判断に使った画像" className="block w-full" />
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
                transition: `left ${STEP_MS - 200}ms ease, top ${STEP_MS - 200}ms ease`,
              }}
            >
              <span className="absolute left-0 top-0 max-w-40 truncate bg-eye px-1 text-xs font-medium text-ink">
                {it.label}
              </span>
            </div>
          );
        })}
        {total > 0 && (
          <div
            aria-hidden
            className={`absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-arm ${held >= 0 ? "bg-arm/60" : ""}`}
            style={{
              left: `${arm.x / 10}%`,
              top: `${arm.y / 10}%`,
              transition: `left ${STEP_MS - 200}ms ease, top ${STEP_MS - 200}ms ease`,
            }}
          />
        )}
      </div>
      {total > 0 && (
        <ol className="flex flex-wrap gap-2 text-sm">
          {result.steps.map((s, i) => (
            <li key={i} className={`rounded px-2 py-1 ${i < n ? "bg-arm text-ink" : "bg-panel text-muted"}`}>
              {i + 1}. {result.items[s.target].label}{VERB[s.action]}
            </li>
          ))}
        </ol>
      )}
      {total > 0 && n < total && !halted && (
        <button className="btn bg-alert!" onClick={onStop}>止める</button>
      )}
      {total > 0 && halted && n < total && (
        <p role="status" className="text-alert">{n}手順を終えたところで止めました</p>
      )}
      {total > 0 && n >= total && !halted && (
        <button className="btn-quiet self-start" onClick={() => setN(0)}>もう一度動かす</button>
      )}
    </figure>
  );
}
