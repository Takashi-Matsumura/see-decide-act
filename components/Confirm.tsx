"use client";
import { useEffect, useRef, useState } from "react";
import type { Pending } from "@/lib/types";

/** 表示直後のタップは、替わる前の内容や別のボタンを狙ったものかもしれないので受け付けない */
const ARM_MS = 700;

type Props = {
  pending: Pending;
  /** 残り時間の終わり（この端末の時計） */
  deadline: number;
  onConfirm: () => void;
  /** 省くと「やめる」を出さない（別の場所に置く場合） */
  onReject?: () => void;
};

/** 必ず pending.id を key にして使う。内容が替われば作り直され、押しかけのタップは無効になる */
export function Confirm({ pending, deadline, onConfirm, onReject }: Props) {
  const [armed, setArmed] = useState(false);
  const [read, setRead] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), ARM_MS);
    const tick = setInterval(() => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 250);
    return () => {
      clearTimeout(t);
      clearInterval(tick);
    };
  }, [deadline]);
  // 小さい画面で文が隠れているうちは承諾させない。最後まで表示したら押せる
  useEffect(() => {
    const el = body.current!;
    const look = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 4) setRead(true);
    };
    const size = new ResizeObserver(look);
    size.observe(el);
    el.addEventListener("scroll", look);
    return () => {
      size.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, []);
  return (
    <div role="alertdialog" aria-label="実行の確認" className="flex min-h-0 flex-col gap-3 rounded-md border-2 border-arm bg-ink p-4">
      <div ref={body} tabIndex={0} className="min-h-0 overflow-y-auto">
        <p className="text-lg font-semibold">{pending.ask}</p>
        <p className="text-sm text-muted">
          聞こえた言葉: {pending.heard}
          {left !== null && `（残り${left}秒）`}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button type="button" disabled={!armed || !read} className="btn flex-1 disabled:opacity-40" onClick={onConfirm}>
          {read ? "実行する" : "下まで読むと実行できます"}
        </button>
        {onReject && (
          <button type="button" className="btn flex-1 bg-panel! text-paper!" onClick={onReject}>やめる</button>
        )}
      </div>
    </div>
  );
}
