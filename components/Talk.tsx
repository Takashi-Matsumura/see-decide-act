"use client";
import { useEffect, useRef, useState } from "react";
import { encodeWav, MAX_SECONDS, RATE } from "@/lib/voice";

/** 録音した形式は端末ごとに違うため、ブラウザで 16kHz モノラルの WAV にそろえる */
async function toWav(blob: Blob, ctx: AudioContext) {
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
  const length = Math.min(Math.ceil(audio.duration * RATE), RATE * MAX_SECONDS);
  const off = new OfflineAudioContext(1, Math.max(1, length), RATE);
  const src = off.createBufferSource();
  src.buffer = audio;
  src.connect(off.destination);
  src.start();
  const data = (await off.startRendering()).getChannelData(0);
  return encodeWav(Int16Array.from(data, (x) => Math.max(-1, Math.min(1, x)) * 32767));
}

type Phase = "idle" | "opening" | "listening" | "thinking";
const LABEL: Record<Phase, string> = {
  idle: "話しかける", opening: "準備中…", listening: "聞いています（タップで終了）", thinking: "考えています…",
};
const SHORT: Record<Phase, string> = { idle: "話す", opening: "…", listening: "終了", thinking: "…" };

type Props = {
  /** いま画面に出ている確認。話し始めた時点のものにだけ答える */
  pendingId: string;
  /** 録音の前に呼ぶ。読み上げを止め、使える AudioContext を返す */
  onOpen: () => AudioContext;
  /** 録音が終わったら呼ぶ（失敗時も必ず） */
  onClose: () => void;
  say: (text: string) => void;
  /** 聞こえた言葉やエラーを、画面の上に出す */
  onNote: (text: string, bad?: boolean) => void;
  /** 小さく出す。録音が途切れないよう、同じ部品のまま大きさだけを変える */
  compact: boolean;
};

export function Talk({ pendingId, onOpen, onClose, say, onNote, compact }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const stop = useRef(() => {});
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stop.current();
    };
  }, []);

  async function talk() {
    if (phase === "listening") return stop.current();
    if (phase !== "idle") return;
    const answering = pendingId;
    onNote("");
    setPhase("opening");
    const ctx = onOpen();
    let mic: MediaStream | null = null;
    let open = true;
    const close = () => {
      mic?.getTracks().forEach((t) => t.stop());
      if (open) onClose();
      open = false;
    };
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true }, video: false,
      });
      if (gone.current) return;
      const rec = new MediaRecorder(mic);
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      const ended = new Promise<void>((done) => (rec.onstop = () => done()));
      stop.current = () => {
        if (rec.state !== "inactive") rec.stop();
      };
      rec.start();
      setPhase("listening");
      const timer = setTimeout(() => stop.current(), MAX_SECONDS * 1000);
      await ended;
      clearTimeout(timer);
      close();
      if (gone.current) return;
      setPhase("thinking");
      const wav = await toWav(new Blob(parts, { type: rec.mimeType }), ctx);
      const res = await fetch("/api/voice", {
        method: "POST", body: wav, headers: { "X-Eye-Pending": answering },
      });
      const out = await res.json();
      if (!res.ok) onNote(out.error ?? "声の指示を処理できませんでした", true);
      else {
        onNote(out.heard ? `聞こえた言葉: ${out.heard}` : out.say);
        say(out.say);
      }
    } catch (e) {
      const denied = e instanceof Error && e.name === "NotAllowedError";
      onNote(denied ? "マイクの使用を許可してください" : "声の指示を送れませんでした", true);
    } finally {
      close();
      setPhase("idle");
    }
  }

  return (
    <button
      type="button" onClick={talk} disabled={phase === "opening" || phase === "thinking"}
      aria-label={LABEL[phase]}
      className={`btn h-16 ${compact ? "order-1 w-24 px-2" : "order-2 flex-1"} ${phase === "listening" ? "bg-arm!" : compact ? "bg-panel! text-paper!" : ""} disabled:opacity-60`}
    >
      {(compact ? SHORT : LABEL)[phase]}
    </button>
  );
}
