"use client";
import type { Result } from "@/lib/types";
import { Overlay, useSteps, VERB } from "./Overlay";

type Props = { result: Result; halted: boolean; onStop: () => void };

/** AI が見た画像に、枠と仮想ロボットを重ねる（Mac の画面用） */
export function FrameView({ result, halted, onStop }: Props) {
  const { n, total, replay } = useSteps(result, halted);
  return (
    <figure className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-md bg-black">
        {/* eslint-disable-next-line @next/next/no-img-element -- メモリ上の data URL なので最適化の対象外 */}
        <img src={result.frame} alt="AI が判断に使った画像" className="block w-full" />
        <Overlay result={result} n={n} />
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
        <button className="btn-quiet self-start" onClick={replay}>もう一度動かす</button>
      )}
    </figure>
  );
}
