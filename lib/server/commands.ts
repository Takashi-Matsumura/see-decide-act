import "server-only";
import { randomUUID } from "node:crypto";
import { emit, emitState, hub } from "@/lib/server/hub";
import { dropSensor } from "@/lib/watch";

const MAX_SENSORS = 3;
const clean = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 120) : "");
const fail = (status: number, error: string) => ({ status, error });

/** 画面と声の両方から来る指示を実行する。成功なら null */
export function runCommand(b: Record<string, unknown>): { status: number; error: string } | null {
  const s = hub.state;
  const text = clean(b.text);
  const action = clean(b.action);
  switch (b.op) {
    case "addSensor":
      if (!text) return fail(400, "条件が空です");
      if (s.sensors.length >= MAX_SENSORS) return fail(409, `センサーは${MAX_SENSORS}個までです`);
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
  emitState();
  return null;
}
