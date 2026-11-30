import { requirePaired } from "@/lib/server/auth";
import { readBody } from "@/lib/server/body";
import { propose, runCommand, sensorsFull } from "@/lib/server/commands";
import { hub } from "@/lib/server/hub";
import { interpret, sttUrl, transcribe } from "@/lib/server/hear";
import { cleanAction, decodeWav, encodeWav, hasVoice, isNo, isStop, isUnclear, isYes, MAX_SECONDS, RATE } from "@/lib/voice";

const g = globalThis as typeof globalThis & { __eyeHearing?: boolean };
const AGAIN = "動かすなら「実行して」、やめるなら「いいえ」と言ってください";
const reply = (heard: string, say: string) => Response.json({ heard, say });

export async function POST(req: Request) {
  const denied = requirePaired(req);
  if (denied) return denied;
  const body = await readBody(req, RATE * 2 * (MAX_SECONDS + 1) + 44);
  const pcm = body && decodeWav(body);
  if (!pcm) return Response.json({ error: "音声の形式が違います" }, { status: 400 });
  if (!sttUrl())
    return Response.json({ error: "Mac で音声認識が動いていません" }, { status: 503 });
  if (!hasVoice(pcm)) return reply("", "聞き取れませんでした");
  if (g.__eyeHearing) return Response.json({ error: "ほかの声を聞いています" }, { status: 429 });

  g.__eyeHearing = true;
  // 話し始めた時点で出ていた確認にだけ答えられる。聞いている間に替わったものは承諾させない
  const pending = hub.state.pending;
  const stops = hub.stops;
  try {
    const heard = await transcribe(encodeWav(pcm));
    if (!heard) return reply("", "聞き取れませんでした");
    if (isStop(heard)) {
      runCommand({ op: "cancel" });
      return reply(heard, "止めました");
    }
    if (isYes(heard) || isNo(heard)) {
      if (!pending) return reply(heard, "いま確認していることはありません");
      const yes = isYes(heard);
      const failed = runCommand({ op: yes ? "confirm" : "reject", id: pending.id });
      if (failed) return reply(heard, failed.error);
      if (!yes) return reply(heard, "取り消しました");
      return reply(heard, pending.op === "plan" ? "始めます" : "見張ります");
    }
    if (pending && isUnclear(heard)) return reply(heard, AGAIN);
    const { op, text, action: raw } = await interpret(heard);
    const action = cleanAction(raw);
    if (op === "stop") {
      runCommand({ op: "cancel" });
      return reply(heard, "止めました");
    }
    if (op === "unknown")
      return reply(heard, pending ? AGAIN : "すみません、その指示はできません");
    // 解釈している間に止められたら、その指示は捨てる
    if (hub.stops !== stops) return reply(heard, "止めたので、その指示は行いません");
    if (op === "plan" || (op === "watch" && action)) {
      const full = op === "watch" ? sensorsFull() : null;
      if (full) return reply(heard, full);
      const ask =
        op === "plan"
          ? `「${text}」を行います。動かすなら「実行して」と言ってください`
          : `「${text}」を見つけたら、「${action}」を行います。動かすなら「実行して」と言ってください`;
      propose({ heard, ask, op: op === "plan" ? "plan" : "addSensor", text, action });
      return reply(heard, ask);
    }
    const failed = runCommand({ op: op === "watch" ? "addSensor" : op, text, action });
    if (failed) return reply(heard, failed.error);
    if (op === "find") return reply(heard, "探します");
    return reply(heard, `${text}、を見張ります`);
  } catch (e) {
    console.error("voice failed:", e instanceof Error ? e.name : "unknown");
    return Response.json({ error: "声の指示を処理できませんでした" }, { status: 502 });
  } finally {
    g.__eyeHearing = false;
  }
}
