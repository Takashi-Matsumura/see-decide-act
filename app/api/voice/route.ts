import { requirePaired } from "@/lib/server/auth";
import { readBody } from "@/lib/server/body";
import { runCommand } from "@/lib/server/commands";
import { interpret, sttUrl, transcribe } from "@/lib/server/hear";
import { cleanAction, decodeWav, encodeWav, hasVoice, isStop, MAX_SECONDS, RATE } from "@/lib/voice";

const g = globalThis as typeof globalThis & { __eyeHearing?: boolean };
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
  try {
    const heard = await transcribe(encodeWav(pcm));
    if (!heard) return reply("", "聞き取れませんでした");
    if (isStop(heard)) {
      runCommand({ op: "cancel" });
      return reply(heard, "止めました");
    }
    const { op, text, action: raw } = await interpret(heard);
    const action = cleanAction(raw);
    if (op === "stop") {
      runCommand({ op: "cancel" });
      return reply(heard, "止めました");
    }
    if (op === "unknown") return reply(heard, "すみません、その指示はできません");
    const failed = runCommand({ op: op === "watch" ? "addSensor" : op, text, action });
    if (failed) return reply(heard, failed.error);
    if (op === "find") return reply(heard, "探します");
    if (op === "plan") return reply(heard, "考えます");
    return reply(heard, action ? `${text}、を見つけたら、${action}、を行います` : `${text}、を見張ります`);
  } catch (e) {
    console.error("voice failed:", e instanceof Error ? e.name : "unknown");
    return Response.json({ error: "声の指示を処理できませんでした" }, { status: 502 });
  } finally {
    g.__eyeHearing = false;
  }
}
