import type { Sensor, SensorReading, Task } from "./types";

/** 判定が一度揺れただけで再発火しないよう、続けて非該当になってから待機に戻す */
export const REARM_AFTER = 2;
export const MAX_QUEUE = 3;

/** 判定をセンサーに反映し、新しく該当したものを返す */
export function applyReadings(sensors: Sensor[], readings: SensorReading[]) {
  const fired: Sensor[] = [];
  const next = sensors.map((s) => {
    const r = readings.find((x) => x.id === s.id);
    if (!r) return s;
    if (r.match) {
      if (s.armed) fired.push(s);
      return { ...s, last: true, armed: false, misses: 0 };
    }
    const misses = s.misses + 1;
    return { ...s, last: false, misses, armed: s.armed || misses >= REARM_AFTER };
  });
  return { sensors: next, fired };
}

type Work = { task: Task | null; queue: Task[] };

/** 自動の行動を積む。人の依頼は追い越さず、溢れた分は捨てる */
export function enqueue({ task, queue }: Work, tasks: Task[]): Work {
  const q = [...queue, ...tasks].slice(0, MAX_QUEUE);
  return task ? { task, queue: q } : { task: q[0] ?? null, queue: q.slice(1) };
}

export const finish = ({ queue }: Work): Work => ({ task: queue[0] ?? null, queue: queue.slice(1) });

/** センサーを消したら、そのセンサーが起こした未完了の行動もやめる */
export function dropSensor({ task, queue }: Work, sensorId: string): Work {
  const q = queue.filter((t) => t.sensorId !== sensorId);
  return task?.sensorId === sensorId ? finish({ task: null, queue: q }) : { task, queue: q };
}
