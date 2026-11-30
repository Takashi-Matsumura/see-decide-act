"use client";
import { type FormEvent, useState } from "react";
import type { HubState } from "@/lib/types";

const TABS = [
  { op: "addSensor", name: "見張る", hint: "机の上にコップがある", go: "追加" },
  { op: "find", name: "探す", hint: "ハサミはどこ？", go: "探す" },
  { op: "plan", name: "動かす", hint: "ペンを箱に入れて", go: "計画" },
] as const;

type Props = {
  state: HubState;
  command: (b: { op: string; text?: string; action?: string; id?: string }) => Promise<boolean>;
};

export function Controls({ state, command }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS[0]);
  const [text, setText] = useState("");
  const [action, setAction] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const ok = await command({ op: tab.op, text, ...(tab.op === "addSensor" ? { action } : {}) });
    if (!ok) return;
    setText("");
    setAction("");
  }

  return (
    <section className="flex flex-col gap-3">
      {state.pending && (
        <div role="alertdialog" aria-label="実行の確認" className="flex flex-col gap-3 rounded-md border-2 border-arm p-4">
          <p className="text-lg font-semibold">{state.pending.ask}</p>
          <p className="text-sm text-muted">聞こえた言葉: {state.pending.heard}</p>
          <div className="flex gap-2">
            <button className="btn flex-1" onClick={() => command({ op: "confirm", id: state.pending?.id })}>実行する</button>
            <button className="btn flex-1 bg-panel! text-paper!" onClick={() => command({ op: "reject", id: state.pending?.id })}>やめる</button>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        {TABS.map((t) => (
          <button
            key={t.op} type="button" aria-pressed={t.op === tab.op} onClick={() => setTab(t)}
            className={`min-h-11 flex-1 rounded-md ${t.op === tab.op ? "bg-eye font-semibold text-ink" : "bg-panel text-muted"}`}
          >
            {t.name}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <input
          aria-label={tab.name} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={tab.hint} maxLength={120} className="field min-w-0 flex-1"
        />
        {tab.op === "addSensor" && (
          <input
            aria-label="見つけたらする行動（任意）" value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="見つけたら…（任意）コップを箱に運んで" maxLength={120} className="field w-full"
          />
        )}
        <button className="btn">{tab.go}</button>
      </form>
      {state.task && (
        <p className="flex items-center justify-between gap-2 text-sm">
          <span>
            {state.task.cause ? `自動（${state.task.cause}）` : "依頼中"}: {state.task.text}
            {state.queue.length > 0 && `（ほか${state.queue.length}件）`}
          </span>
          <button className="btn-quiet" onClick={() => command({ op: "cancel" })}>止める</button>
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {state.sensors.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-md bg-panel px-3 py-1">
            <span className={`size-3 shrink-0 rounded-full ${s.last ? "bg-alert" : "bg-line"}`} />
            <span className="min-w-0 flex-1 break-words">
              {s.text}
              {s.action && <span className="block text-sm text-arm">→ {s.action}</span>}
            </span>
            <span className="text-sm text-muted">
              {s.last === null ? "未判定" : s.last ? "該当" : "非該当"}
            </span>
            <button
              className="btn-quiet" aria-label={`${s.text} を削除`}
              onClick={() => command({ op: "removeSensor", id: s.id })}
            >
              削除
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
