import { requirePaired } from "@/lib/server/auth";
import { SPEAK_LIMIT } from "@/lib/limits";
import { readJson } from "@/lib/server/body";

const BASE = process.env.EYE_VOICE_URL ?? "http://127.0.0.1:50021";
const SPEAKER = "3"; // ずんだもん（ノーマル）

export async function POST(req: Request) {
  const denied = requirePaired(req);
  if (denied) return denied;
  const b = await readJson(req);
  const text = typeof b?.text === "string" ? b.text.trim() : "";
  // 断られた端末は、自分の音声合成で全文を読み上げる
  if (!text || text.length > SPEAK_LIMIT)
    return Response.json({ error: "bad text" }, { status: 400 });
  try {
    const q = new URLSearchParams({ text, speaker: SPEAKER });
    const signal = AbortSignal.timeout(15_000);
    const query = await fetch(`${BASE}/audio_query?${q}`, { method: "POST", signal });
    if (!query.ok) throw new Error(`audio_query ${query.status}`);
    const wav = await fetch(`${BASE}/synthesis?speaker=${SPEAKER}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await query.text(),
      signal,
    });
    if (!wav.ok) throw new Error(`synthesis ${wav.status}`);
    return new Response(await wav.arrayBuffer(), {
      headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "voice unavailable" }, { status: 502 });
  }
}
