"use client";
import type { Result } from "@/lib/types";
import { Controls } from "./Controls";
import { FrameView } from "./FrameView";
import { useHub } from "./useHub";

const KIND = { sensor: "見張る", find: "探す", plan: "動かす" };
const time = (t: number) => new Date(t).toLocaleTimeString("ja-JP");
const summary = (r: Result) =>
  r.kind === "sensor"
    ? r.readings.map((x) => `${x.match ? "該当" : "非該当"}「${x.text}」`).join(" / ")
    : `${r.cause ? `自動（${r.cause}） ` : ""}${r.text} → ${r.answer}`;

export function Console() {
  const { state, results, preview, error, online, halted, skew, command } = useHub();
  // 見張りの判断が入っても、再生中のロボットを画面から消さない
  const now = results[0];
  const acted = results.find((r) => r.kind !== "sensor");
  const last = acted && now.at - acted.at < acted.steps.length * 1100 + 5000 ? acted : now;
  return (
    <main className="mx-auto grid w-full max-w-7xl gap-8 p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex flex-col gap-5">
        <header className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold">See Decide Act</h1>
          <p className="text-sm text-muted">
            {!online ? "未接続" : state.busy ? "考えています" : "待機中"}
          </p>
        </header>
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- メモリ上の data URL
          <img src={preview} alt="iPhone のカメラ映像" className="max-h-96 w-full rounded-md bg-black object-contain" />
        ) : (
          <p className="rounded-md bg-panel p-8 text-center text-muted">iPhone の映像を待っています</p>
        )}
        <p role="alert" className="text-sm text-alert empty:hidden">{error}</p>
        <Controls state={state} command={command} skew={skew} />
      </div>
      <div className="flex flex-col gap-5">
        {last ? (
          <section className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-xl font-semibold">{last.answer || "見張りの判断"}</h2>
              <p className="shrink-0 font-mono text-eye">{(last.ms / 1000).toFixed(1)}秒</p>
            </div>
            {last.cause && <p className="text-arm">「{last.cause}」を見つけて自動で動きました</p>}
            <div className="max-w-2xl"><FrameView key={last.id} result={last} halted={halted} onStop={() => command({ op: "cancel" })} /></div>
            {last.reason && <p className="text-muted">判断の理由: {last.reason}</p>}
            <ul className="flex flex-col gap-1">
              {last.readings.map((r) => (
                <li key={r.id} className={r.match ? "text-alert" : "text-muted"}>
                  {r.match ? "該当" : "非該当"}: {r.text}（{r.reason}）
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="text-muted">判断の結果がここに出ます</p>
        )}
        <ol className="flex flex-col divide-y divide-line text-sm">
          {results.filter((r) => r !== last).slice(0, 11).map((r) => (
            <li key={r.id} className="flex gap-3 py-2">
              <time className="font-mono text-muted">{time(r.at)}</time>
              <span className="shrink-0">{KIND[r.kind]}</span>
              <span className="min-w-0 flex-1 break-words">{summary(r)}</span>
              <span className="font-mono text-muted">{(r.ms / 1000).toFixed(1)}秒</span>
            </li>
          ))}
        </ol>
      </div>
    </main>
  );
}
