"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HubState, Result } from "@/lib/types";
import { nextAlign, similarity } from "@/lib/align";
import { phaseOf } from "@/lib/phase";
import { diff, drawVisible, luma, outline, toJpeg } from "./camera";
import { Confirm } from "./Confirm";
import { Controls } from "./Controls";
import { Overlay, useSteps, VERB } from "./Overlay";
import { Talk } from "./Talk";
import { useHub } from "./useHub";

const TICK_MS = 400;
const ALIGN_MS = 200;
const PREVIEW_MS = 1000;
const HEARTBEAT_MS = 10_000;
/** 動きが続いていても、この時間が経てば一度判断する */
const MAX_WAIT_MS = 1500;
/** 輝度差(0-255)の平均がこれを超えたら「動いた」とみなす */
const MOTION = 6;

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
        try {
          const u = new SpeechSynthesisUtterance(text);
          u.lang = "ja-JP";
          speechSynthesis.speak(u);
        } catch {
          // 音声合成のない端末。ここで失敗させると、以後の読み上げがすべて止まる
        }
      }
    });
  }, []);

  const [note, setNote] = useState({ text: "", bad: false });
  const [sheet, setSheet] = useState(false);
  /** 結果の画像の縦横比と、今の映像に重ねてよいか */
  const [view, setView] = useState({ id: "", ratio: 1, live: false });
  const { state, error, online, halted, skew, command } = useHub((r) => {
    if (r.say) say(r.say);
    if (r.kind === "sensor" && r.say) setNote({ text: r.say, bad: false });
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
    window.speechSynthesis?.cancel();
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
    const view = document.createElement("canvas");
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
        drawVisible(video.current!, big, 800);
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
        drawVisible(video.current!, c, 480);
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
      drawVisible(v, view, 320);
      const cur = luma(view, small, 64, 48);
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

  const { n, total, replay } = useSteps(shown, halted);
  const { phase, stoppable } = phaseOf(state, shown, n, halted);

  // 判断したときの画像と今の映像を見比べ、同じ場所を写している間だけライブに重ねる
  useEffect(() => {
    if (!shown || shown.items.length === 0) return;
    const { id, frame } = shown;
    const a = document.createElement("canvas");
    const b = document.createElement("canvas");
    const c = document.createElement("canvas");
    let timer: ReturnType<typeof setInterval> | undefined;
    let gone = false;
    const img = new Image();
    img.onload = () => {
      if (gone) return;
      const ratio = img.naturalWidth / img.naturalHeight;
      a.width = img.naturalWidth;
      a.height = img.naturalHeight;
      a.getContext("2d")!.drawImage(img, 0, 0);
      const base = outline(a, c);
      let s = { live: true, streak: 0 };
      const check = () => {
        const v = video.current;
        let score = 0;
        if (running && v?.videoWidth && v.clientHeight) {
          drawVisible(v, b, Math.max(a.width, a.height));
          // 画面の向きや大きさが変わっていれば、そろっていても重ねない
          if (Math.abs(b.width / b.height / ratio - 1) < 0.03) score = similarity(base, outline(b, c));
        }
        s = nextAlign(s, score);
        const { live } = s;
        setView((old) => (old.id === id && old.live === live ? old : { id, ratio, live }));
      };
      check();
      timer = setInterval(check, ALIGN_MS);
    };
    img.src = frame;
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [shown, running]);

  // 文字を打っている間に動き出したら、キーボードが「止める」を隠さないよう閉じる
  useEffect(() => {
    if (phase !== "see" && document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
  }, [phase]);

  const { pending } = state;
  const overlay = shown && shown.items.length > 0 && (phase === "act" || phase === "result") ? shown : null;
  const fit = overlay && view.id === overlay.id ? view : null;
  const sheetOpen = sheet && phase === "see";
  const bad = problem || error || (note.bad ? note.text : "");
  const status = !online
    ? "Mac に未接続"
    : { see: !running ? "待機中" : state.busy ? "考えています" : "見ています", confirm: "確認中", think: "考えています", act: "動いています", result: halted && n < total ? "止めました" : "終わりました" }[phase];
  const stop = () => command({ op: "cancel" });

  return (
    <main className="eye-shell">
      <div className="eye-stage">
        <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" />

        {overlay && (
          <div className={`eye-fit ${fit?.live ? "" : "bg-black"}`} data-mode={fit?.live ? "live" : "still"}>
            <div className="relative" style={{ width: `min(100cqw, calc(100cqh * ${fit?.ratio ?? 1}))`, aspectRatio: fit?.ratio ?? 1 }}>
              {!fit?.live && (
                // eslint-disable-next-line @next/next/no-img-element -- メモリ上の data URL
                <img src={overlay.frame} alt="判断したときの画像" className="absolute inset-0 size-full" />
              )}
              {fit && <Overlay result={overlay} n={n} />}
            </div>
          </div>
        )}

        <div className="absolute inset-x-3 top-3 flex flex-col items-start gap-2">
          <div className="flex w-full items-center justify-between gap-2">
            <p role="status" className="rounded bg-ink/85 px-2 py-1 text-sm">{status}</p>
            {overlay && !fit?.live && <p className="rounded bg-ink/85 px-2 py-1 text-sm text-arm">判断したときの画像</p>}
            {phase === "see" && state.sensors.length > 0 && (
              <button type="button" className="min-h-11 rounded bg-ink/85 px-3 text-sm" onClick={() => setSheet(true)}>
                見張り {state.sensors.length}件
              </button>
            )}
          </div>
          <p role="alert" className="rounded bg-ink/85 px-2 py-1 text-sm text-alert empty:hidden">{bad}</p>
          {!note.bad && note.text && (phase === "see" || phase === "think") && (
            <p className="line-clamp-3 rounded bg-ink/85 px-2 py-1 text-sm">{note.text}</p>
          )}
        </div>

        <div className="eye-card">
          {phase === "confirm" && pending && (
            <Confirm
              key={pending.id} pending={pending} deadline={pending.expires + skew}
              onConfirm={() => command({ op: "confirm", id: pending.id })}
            />
          )}
          {phase === "think" && state.task && (
            <p className="rounded-md bg-ink/85 p-3">
              {state.task.cause && <span className="block text-sm text-arm">「{state.task.cause}」を見つけました</span>}
              {state.task.text}
              {!running && <span className="block text-sm text-muted">カメラを始めると判断します</span>}
            </p>
          )}
          {phase === "act" && shown && (
            <p className="rounded-md bg-ink/85 p-3 font-semibold">
              {n + 1}/{total} {shown.items[shown.steps[n].target].label}{VERB[shown.steps[n].action]}
            </p>
          )}
          {phase === "result" && shown && (
            <div className="min-h-0 overflow-y-auto rounded-md bg-ink/85 p-3">
              {shown.cause && <p className="text-sm text-arm">「{shown.cause}」を見つけて自動で動きました</p>}
              <p className="font-semibold">
                {total === 0 ? shown.answer : halted && n < total ? `${n}手順を終えたところで止めました` : `${total}手順を終えました`}
              </p>
              {shown.reason && <p className="line-clamp-2 text-sm text-muted">{shown.reason}</p>}
              {total > 0 && n >= total && !halted && (
                <button type="button" className="btn-quiet -ml-3" onClick={replay}>もう一度動かす</button>
              )}
            </div>
          )}
        </div>

        {/* 入力途中の文字を失わないよう、閉じている間も残しておく */}
        <div hidden={!sheetOpen} className="eye-sheet">
          <div className="mb-3 flex items-center justify-between">
            <p className="font-semibold">文字で指示</p>
            <button type="button" className="btn-quiet" onClick={() => setSheet(false)}>閉じる</button>
          </div>
          <Controls state={state} command={command} onSent={() => setSheet(false)} />
          <p className="mt-4 text-xs text-muted">音声: VOICEVOX:ずんだもん</p>
        </div>
      </div>

      <div className="eye-bar">
        {running && (
          <Talk
            pendingId={pending?.id ?? ""} compact={phase !== "see"} onOpen={hush} onClose={() => endQuiet.current()}
            say={say} onNote={(text, isBad = false) => setNote({ text, bad: isBad })}
          />
        )}
        {phase === "see" && (
          <button type="button" className="btn order-1 h-16 w-24 bg-panel! px-2 text-paper!" aria-expanded={sheetOpen} onClick={() => setSheet(!sheet)}>
            文字
          </button>
        )}
        {phase === "see" && !running && (
          <button type="button" className="btn order-2 h-16 flex-1" onClick={start}>眼をひらく</button>
        )}
        {!running && phase !== "see" && phase !== "confirm" && (
          <button type="button" className="btn order-1 h-16 w-28 bg-panel! px-2 text-paper!" onClick={start}>眼をひらく</button>
        )}
        {phase === "confirm" && pending && (
          <button type="button" className="btn order-2 h-16 flex-1 bg-panel! text-paper!" onClick={() => command({ op: "reject", id: pending.id })}>
            やめる
          </button>
        )}
        {stoppable && (
          <button type="button" className="btn order-3 h-16 flex-1 bg-alert! text-lg" onClick={stop}>止める</button>
        )}
        {phase === "result" && (
          <button type="button" className="btn order-2 h-16 flex-1" onClick={() => setShown(null)}>カメラへ</button>
        )}
      </div>
    </main>
  );
}
