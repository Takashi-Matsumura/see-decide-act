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

type Props = {
  /** いま画面に出ている確認。話し始めた時点のものにだけ答える */
  pendingId: string;
  /** 録音の前に呼ぶ。読み上げを止め、使える AudioContext を返す */
  onOpen: () => AudioContext;
  /** 録音が終わったら呼ぶ（失敗時も必ず） */
  onClose: () => void;
  say: (text: string) => void;
};

export function Talk({ pendingId, onOpen, onClose, say }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [heard, setHeard] = useState("");
  const [error, setError] = useState("");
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
    setError("");
    setHeard("");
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
      if (!res.ok) setError(out.error ?? "声の指示を処理できませんでした");
      else {
        setHeard(out.heard);
        say(out.say);
      }
    } catch (e) {
      const denied = e instanceof Error && e.name === "NotAllowedError";
      setError(denied ? "マイクの使用を許可してください" : "声の指示を送れませんでした");
    } finally {
      close();
      setPhase("idle");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button" onClick={talk} disabled={phase === "opening" || phase === "thinking"}
        className={`btn h-14 ${phase === "listening" ? "bg-alert!" : ""} disabled:opacity-60`}
      >
        {LABEL[phase]}
      </button>
      <p role="status" className="text-sm text-muted empty:hidden">{heard && `聞こえた言葉: ${heard}`}</p>
      <p role="alert" className="text-sm text-alert empty:hidden">{error}</p>
    </div>
  );
}
