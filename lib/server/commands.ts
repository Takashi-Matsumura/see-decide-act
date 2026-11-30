import "server-only";
import { randomUUID } from "node:crypto";
import { TEXT_LIMIT } from "@/lib/limits";
import { emit, emitState, hub } from "@/lib/server/hub";
import type { Pending } from "@/lib/types";
import { dropSensor } from "@/lib/watch";

const MAX_SENSORS = 3;
const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** 返事がなければ取り消すまでの時間 */
const CONFIRM_MS = Number(process.env.EYE_CONFIRM_MS ?? 20_000);

const fail = (status: number, error: string) => ({ status, error });

export const sensorsFull = () =>
  hub.state.sensors.length >= MAX_SENSORS ? `センサーは${MAX_SENSORS}個までです` : null;

/** 承諾を待つ。新しい指示が来たら古い確認は捨てる */
export function propose(p: Omit<Pending, "id" | "expires">) {
  const pending: Pending = { ...p, id: randomUUID(), expires: Date.now() + CONFIRM_MS };
  hub.state.pending = pending;
  emitState();
  setTimeout(() => {
    if (hub.state.pending?.id !== pending.id) return;
    hub.state.pending = null;
    emitState();
  }, CONFIRM_MS).unref();
}

/** 画面と声の両方から来る指示を実行する。成功なら null */
export function runCommand(b: Record<string, unknown>): { status: number; error: string } | null {
  const s = hub.state;
  const text = clean(b.text);
  const action = clean(b.action);
  if (text.length > TEXT_LIMIT || action.length > TEXT_LIMIT)
    return fail(400, `指示は${TEXT_LIMIT}文字までです`);
  if (b.op === "confirm" || b.op === "reject") {
    // 表示されていたものと違う確認を、誤って承諾させない
    const p = s.pending;
    if (!p || p.id !== b.id) return fail(409, "確認の時間が過ぎました");
    s.pending = null;
    if (b.op === "confirm") return runCommand({ op: p.op, text: p.text, action: p.action });
    emitState();
    return null;
  }
  switch (b.op) {
    case "addSensor":
      if (!text) return fail(400, "条件が空です");
      if (sensorsFull()) return fail(409, sensorsFull()!);
      s.sensors = [...s.sensors, { id: randomUUID(), text, action, last: null, armed: true, misses: 0 }];
      break;
    case "removeSensor":
      s.sensors = s.sensors.filter((x) => x.id !== b.id);
      if (typeof b.id === "string") Object.assign(s, dropSensor(s, b.id));
      break;
    case "find":
    case "plan":
      if (!text) return fail(400, "指示が空です");
      s.task = { id: randomUUID(), kind: b.op, text };
      break;
    case "cancel":
      // 自動の行動も含めて、すべて止める
      s.task = null;
      s.queue = [];
      hub.stops++;
      emit({ type: "stop" });
      break;
    default:
      return fail(400, "unknown op");
  }
  if (b.op !== "removeSensor") s.pending = null;
  emitState();
  return null;
}
