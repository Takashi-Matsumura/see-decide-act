"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HubEvent, HubState, Result } from "@/lib/types";

const EMPTY: HubState = { sensors: [], task: null, queue: [], busy: false, pending: null };

/** サーバの状態を購読する。onResult は購読を張り直さずに最新の関数を呼ぶ */
export function useHub(onResult?: (r: Result) => void) {
  const [state, setState] = useState<HubState>(EMPTY);
  const [results, setResults] = useState<Result[]>([]);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [skew, setSkew] = useState(0);
  const [online, setOnline] = useState(false);
  const [halted, setHalted] = useState(false);
  const handler = useRef(onResult);
  useEffect(() => {
    handler.current = onResult;
  });

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.onopen = () => setOnline(true);
    es.onerror = () => setOnline(false);
    es.onmessage = (m) => {
      const e: HubEvent = JSON.parse(m.data);
      if (e.type === "state") {
        setState(e.state);
        setSkew(Date.now() - e.now);
      }
      else if (e.type === "preview") setPreview(e.frame);
      else if (e.type === "stop") setHalted(true);
      else if (e.type === "failure") setError(e.message);
      else {
        setError("");
        if (e.result.kind !== "sensor") setHalted(false);
        setResults((r) => [e.result, ...r].slice(0, 20));
        handler.current?.(e.result);
      }
    };
    return () => es.close();
  }, []);

  const command = useCallback(async (body: { op: string; text?: string; action?: string; id?: string }) => {
    // 通信が遅くても切れていても、画面のロボットはその場で止める
    if (body.op === "cancel") setHalted(true);
    try {
      const res = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setError(res.ok ? "" : ((await res.json()).error ?? "送信できませんでした"));
      return res.ok;
    } catch {
      setError("Mac に接続できません");
      return false;
    }
  }, []);

  return { state, results, preview, error, online, halted, skew, command };
}
