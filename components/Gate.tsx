"use client";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";

export function Gate({ children }: { children: ReactNode }) {
  const [paired, setPaired] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetch("/api/pair")
      .then((r) => r.json())
      .then((d) => alive && setPaired(d.paired))
      .catch(() => alive && setPaired(false));
    return () => {
      alive = false;
    };
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = new FormData(e.currentTarget).get("code");
    try {
      const res = await fetch("/api/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (res.ok) setPaired(true);
      else setError((await res.json()).error ?? "接続できませんでした");
    } catch {
      setError("Mac に接続できません");
    }
  }

  if (paired) return children;
  if (paired === null) return <p className="m-auto text-muted">接続中…</p>;
  return (
    <form onSubmit={submit} className="m-auto flex w-full max-w-xs flex-col gap-4 p-5">
      <h1 className="text-2xl font-semibold">端末をつなぐ</h1>
      <label htmlFor="code" className="text-sm text-muted">
        Mac のターミナルに出ているコード
      </label>
      <input
        id="code" name="code" required maxLength={8} autoComplete="off"
        autoCapitalize="characters" spellCheck={false}
        className="field font-mono text-xl uppercase tracking-[0.2em]"
      />
      <button className="btn">つなぐ</button>
      <p role="alert" className="min-h-5 text-sm text-alert">{error}</p>
    </form>
  );
}
