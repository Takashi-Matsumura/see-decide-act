import { randomUUID } from "node:crypto";
import { requirePaired } from "@/lib/server/auth";
import { readJpeg } from "@/lib/server/body";
import { emit, emitState, hub } from "@/lib/server/hub";
import { find, plan, senseAll } from "@/lib/server/vlm";
import type { Result } from "@/lib/types";
import { applyReadings, enqueue, finish } from "@/lib/watch";

export async function POST(req: Request) {
  const denied = requirePaired(req);
  if (denied) return denied;
  const frame = await readJpeg(req);
  if (!frame) return Response.json({ error: "bad image" }, { status: 400 });

  const s = hub.state;
  // VLM は同時実行すると遅くなるため、常に1件だけ通す
  if (s.busy) return Response.json({ error: "busy" }, { status: 429 });
  const task = s.task;
  if (!task && s.sensors.length === 0)
    return Response.json({ error: "nothing to do" }, { status: 409 });

  s.busy = true;
  emitState();
  const start = Date.now();
  const stops = hub.stops;
  try {
    const partial: Partial<Result> = task
      ? task.kind === "find"
        ? await find(frame, task.text)
        : await plan(frame, task.text, task.cause)
      : { readings: await senseAll(frame, s.sensors) };

    // 実行中に取り消し・差し替えされた依頼の結果は出さない
    if (task && (s.task?.id !== task.id || hub.stops !== stops)) return Response.json({ ok: true, stale: true });

    let say = task ? (partial.answer ?? "") : "";
    if (!task) {
      const readings = (partial.readings ?? []).filter((r) => s.sensors.some((x) => x.id === r.id));
      partial.readings = readings;
      const { sensors, fired } = applyReadings(s.sensors, readings);
      s.sensors = sensors;
      // 見ている間に止められたら、知らせるだけにして動かない
      const acts = hub.stops === stops ? fired.filter((f) => f.action) : [];
      Object.assign(s, enqueue(s, acts.map((f) => ({
        id: randomUUID(), kind: "plan" as const, text: f.action, sensorId: f.id, cause: f.text,
      }))));
      if (fired.length) {
        say = `検知しました。${fired.map((f) => f.text).join("、")}`;
        if (acts.length) say += `。${acts.map((f) => f.action).join("、")}、を始めます`;
      }
    }
    const result: Result = {
      id: randomUUID(),
      kind: task?.kind ?? "sensor",
      text: task?.text ?? "",
      cause: task?.cause ?? "",
      answer: "",
      reason: "",
      items: [],
      steps: [],
      readings: [],
      ...partial,
      say,
      ms: Date.now() - start,
      at: Date.now(),
      frame,
    };
    emit({ type: "result", result });
    return Response.json({ ok: true });
  } catch (e) {
    // message には映像の説明などモデル出力の断片が入りうるため、種類だけを残す
    console.error("look failed:", e instanceof Error ? e.name : "unknown");
    emit({ type: "failure", message: "AI モデルから正しい応答を得られませんでした" });
    return Response.json({ error: "vlm failed" }, { status: 502 });
  } finally {
    if (task && s.task?.id === task.id) Object.assign(s, finish(s));
    s.busy = false;
    emitState();
  }
}
