"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HubState, Result } from "@/lib/types";
import { Controls } from "./Controls";
import { FrameView } from "./FrameView";
import { Talk } from "./Talk";
import { useHub } from "./useHub";

const TICK_MS = 400;
const PREVIEW_MS = 1000;
const HEARTBEAT_MS = 10_000;
/** 動きが続いていても、この時間が経てば一度判断する */
const MAX_WAIT_MS = 1500;
/** 輝度差(0-255)の平均がこれを超えたら「動いた」とみなす */
const MOTION = 6;

function draw(video: HTMLVideoElement, canvas: HTMLCanvasElement, long: number) {
  const k = Math.min(1, long / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * k);
  canvas.height = Math.round(video.videoHeight * k);
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
}
const toJpeg = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", q));

function luma(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  canvas.width = 64;
  canvas.height = 48;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, 64, 48);
  const { data } = ctx.getImageData(0, 0, 64, 48);
  const out = new Uint8Array(64 * 48);
  for (let i = 0; i < out.length; i++)
    out[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
  return out;
}
function diff(a: Uint8Array, b: Uint8Array) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

export function Eye() {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const latest = useRef<HubState | null>(null);
  const speech = useRef(Promise.resolve());
  const speaking = useRef<AudioBufferSourceNode | null>(null);
  /** 録音中は解決しない。自分の声を聞き取らないよう、読み上げを待たせる */
  const quiet = useRef(Promise.resolve());
  const endQuiet = useRef(() => {});
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState("");
  const [shown, setShown] = useState<Result | null>(null);

  const say = useCallback((text: string) => {
    // 前の読み上げが終わってから次を話す
    speech.current = speech.current.then(async () => {
      const ctx = audio.current;
      if (!ctx) return;
      try {
        const res = await fetch("/api/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        if (!res.ok) throw new Error("voice");
        if (ctx.state !== "running") await ctx.resume();
        const src = ctx.createBufferSource();
        src.buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        src.connect(ctx.destination);
        await quiet.current;
        const ms = src.buffer.duration * 1000;
        speaking.current = src;
        // onended が来ない場合に備え、時間でも次へ進める
        await new Promise<void>((done) => {
          src.onended = () => done();
          setTimeout(done, ms + 500);
          src.start();
        });
        speaking.current = null;
      } catch {
        // VOICEVOX が使えないときは端末の声で代用する
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "ja-JP";
        speechSynthesis.speak(u);
      }
    });
  }, []);

  const { state, results, error, online, halted, command } = useHub((r) => {
    if (r.say) say(r.say);
    if (r.kind !== "sensor") setShown(r);
  });
  useEffect(() => {
    latest.current = state;
  }, [state]);

  function hush() {
    audio.current ??= new AudioContext();
    void audio.current.resume();
    quiet.current = new Promise((done) => {
      endQuiet.current = done;
    });
    try {
      speaking.current?.stop();
    } catch {
      // すでに鳴り終えている
    }
    speechSynthesis.cancel();
    return audio.current;
  }

  async function start() {
    setProblem("");
    if (!navigator.mediaDevices) {
      setProblem("カメラを使うには HTTPS で開いてください");
      return;
    }
    // 音声の許可はタップ直後でないと得られないため、await より先に行う
    audio.current ??= new AudioContext();
    void audio.current.resume();
    try {
      stream.current?.getTracks().forEach((t) => t.stop());
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      stream.current = s;
      s.getVideoTracks()[0].onended = () => {
        setRunning(false);
        setProblem("カメラが停止しました。もう一度開始してください");
      };
      video.current!.srcObject = s;
      await video.current!.play();
      setRunning(true);
    } catch (e) {
      stream.current?.getTracks().forEach((t) => t.stop());
      const name = e instanceof Error ? e.name : "";
      setProblem(
        name === "NotAllowedError"
          ? "カメラの使用を許可してください"
          : "カメラを開始できませんでした",
      );
    }
  }

  useEffect(
    () => () => {
      stream.current?.getTracks().forEach((t) => t.stop());
      void audio.current?.close();
    },
    [],
  );

  // 眼として置いている間、iPhone の画面を消さない。タブに戻ったら取り直す
  useEffect(() => {
    if (!running) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const acquire = async () => {
      if (document.hidden) return;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (alive) lock = l;
        else void l.release();
      } catch {
        // 非対応や低電力モードでは使えない。デモ自体は続けられる
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [running]);

  useEffect(() => {
    if (!running) return;
    const small = document.createElement("canvas");
    const big = document.createElement("canvas");
    let prev: Uint8Array | null = null;
    let movedAt = 0; // 未判断の動きが始まった時刻
    let lookedAt = 0;
    let previewAt = 0;
    let looking = false;
    let previewing = false;
    let seen = "";

    async function look() {
      looking = true;
      lookedAt = Date.now();
      movedAt = 0;
      try {
        draw(video.current!, big, 640);
        const jpeg = await toJpeg(big, 0.8);
        if (jpeg) await fetch("/api/look", { method: "POST", body: jpeg });
      } catch {
        // 通信断は次の周期で再試行する
      } finally {
        looking = false;
      }
    }
    async function sendPreview() {
      previewing = true;
      previewAt = Date.now();
      try {
        const c = document.createElement("canvas");
        draw(video.current!, c, 480);
        const jpeg = await toJpeg(c, 0.5);
        if (jpeg) await fetch("/api/preview", { method: "POST", body: jpeg });
      } catch {
      } finally {
        previewing = false;
      }
    }

    const timer = setInterval(() => {
      const v = video.current;
      const s = latest.current;
      if (!v || !v.videoWidth || document.hidden || !s) return;
      const now = Date.now();
      const cur = luma(v, small);
      const moving = prev ? diff(prev, cur) > MOTION : false;
      prev = cur;
      if (moving && !movedAt) movedAt = now;

      if (!previewing && now - previewAt >= PREVIEW_MS) void sendPreview();
      if (looking || s.busy) return;

      const ids = s.sensors.map((x) => x.id).join();
      const settled = movedAt > 0 && (!moving || now - movedAt > MAX_WAIT_MS);
      if (s.task) {
        // 失敗が続いても連打しない
        if (now - lookedAt > 800) void look();
      } else if (s.sensors.length && (ids !== seen || settled || now - lookedAt > HEARTBEAT_MS)) {
        seen = ids;
        void look();
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [running]);

  const readings = results.find((r) => r.kind === "sensor")?.readings ?? [];
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4 pb-10">
      <div className="relative overflow-hidden rounded-md bg-black">
        <video ref={video} playsInline muted className="block min-h-56 w-full" />
        {!running && (
          <button onClick={start} className="btn absolute inset-0 m-auto h-14 w-48">眼をひらく</button>
        )}
        <p className="absolute left-2 top-2 rounded bg-ink/80 px-2 py-1 text-sm">
          {!online ? "Mac に未接続" : state.busy ? "考えています" : running ? "見ています" : "待機中"}
        </p>
      </div>
      <p role="alert" className="text-sm text-alert empty:hidden">{problem || error}</p>
      {running && <Talk pendingId={state.pending?.id ?? ""} onOpen={hush} onClose={() => endQuiet.current()} say={say} />}
      <Controls state={state} command={command} />
      {shown ? (
        <section className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-lg font-semibold">{shown.answer}</p>
            <button className="btn-quiet shrink-0" onClick={() => setShown(null)}>閉じる</button>
          </div>
          {shown.cause && <p className="text-sm text-arm">「{shown.cause}」を見つけて自動で動きました</p>}
          <FrameView key={shown.id} result={shown} halted={halted} onStop={() => command({ op: "cancel" })} />
          {shown.reason && <p className="text-sm text-muted">{shown.reason}</p>}
        </section>
      ) : (
        <ul className="text-sm text-muted">
          {readings.map((r) => <li key={r.id}>{r.text}: {r.reason}</li>)}
        </ul>
      )}
      <p className="text-xs text-muted">音声: VOICEVOX:ずんだもん</p>
    </main>
  );
}
