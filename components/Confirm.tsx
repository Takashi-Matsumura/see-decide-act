"use client";
import { useEffect, useState } from "react";
import type { Pending } from "@/lib/types";

/** 表示直後のタップは、替わる前の内容や別のボタンを狙ったものかもしれないので受け付けない */
const ARM_MS = 700;

type Props = { pending: Pending; onAnswer: (op: "confirm" | "reject") => void };

/** 必ず pending.id を key にして使う。内容が替われば作り直され、押しかけのタップは無効になる */
export function Confirm({ pending, onAnswer }: Props) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), ARM_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <div role="alertdialog" aria-label="実行の確認" className="flex flex-col gap-3 rounded-md border-2 border-arm p-4">
      <p className="text-lg font-semibold">{pending.ask}</p>
      <p className="text-sm text-muted">聞こえた言葉: {pending.heard}</p>
      <div className="flex gap-2">
        <button type="button" disabled={!armed} className="btn flex-1 disabled:opacity-40" onClick={() => onAnswer("confirm")}>
          実行する
        </button>
        <button type="button" className="btn flex-1 bg-panel! text-paper!" onClick={() => onAnswer("reject")}>
          やめる
        </button>
      </div>
    </div>
  );
}
