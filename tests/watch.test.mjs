import assert from "node:assert/strict";
import test from "node:test";
import { applyReadings, dropSensor, enqueue, finish, MAX_QUEUE } from "../lib/watch.ts";

const sensor = { id: "s", text: "t", action: "a", last: null, armed: true, misses: 0 };
const run = (marks) => {
  let sensors = [sensor];
  return marks.map((match) => {
    const r = applyReadings(sensors, [{ id: "s", text: "t", reason: "", match }]);
    sensors = r.sensors;
    return r.fired.length;
  });
};
const T = true, F = false;
for (const [marks, want] of [
  [[T, T, T], [1, 0, 0]],
  [[F, T], [0, 1]],
  [[T, F, T], [1, 0, 0]],
  [[T, F, F, T], [1, 0, 0, 1]],
  [[T, F, T, F, T], [1, 0, 0, 0, 0]],
])
  test(`発火: ${marks}`, () => assert.deepEqual(run(marks), want));

test("判定が無いセンサーは変えない", () =>
  assert.deepEqual(applyReadings([sensor], []), { sensors: [sensor], fired: [] }));

const t = (id, sensorId) => ({ id, kind: "plan", text: "x", sensorId });
test("人の依頼を追い越さない", () =>
  assert.deepEqual(enqueue({ task: t("h"), queue: [] }, [t("a")]), { task: t("h"), queue: [t("a")] }));
test("空いていればすぐ始める", () =>
  assert.deepEqual(enqueue({ task: null, queue: [] }, [t("a"), t("b")]), { task: t("a"), queue: [t("b")] }));
test("溢れた分は捨てる", () =>
  assert.equal(enqueue({ task: t("h"), queue: [] }, Array(9).fill(t("a"))).queue.length, MAX_QUEUE));
test("終わったら次へ", () =>
  assert.deepEqual(finish({ task: t("a"), queue: [t("b")] }), { task: t("b"), queue: [] }));
test("センサーを消すと、その行動だけやめる", () =>
  assert.deepEqual(
    dropSensor({ task: t("a", "s"), queue: [t("b", "s"), t("c", "z")] }, "s"),
    { task: t("c", "z"), queue: [] },
  ));
