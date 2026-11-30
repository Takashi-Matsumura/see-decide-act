import assert from "node:assert/strict";
import test from "node:test";
import { toItem, validatePlan, where } from "../lib/plan.ts";

const items = [
  { label: "a", box: [0, 0, 9, 9] }, { label: "b", box: [0, 0, 9, 9] }, null,
];
const NAME = { m: "move", g: "grasp", r: "release" };
const steps = (s) => s.split(" ").map((x) => ({ action: NAME[x[0]], target: Number(x.slice(1)) }));

for (const s of ["m0 g0", "m0 g0 m1 r1", "m0 g0 m1 r1 m0"])
  test(`計画を通す: ${s}`, () => assert.equal(validatePlan(items, steps(s)), null));
for (const s of [
  "g0", "m0 g1", "m0 g0 g0", "m0 r0", "m0 g0 r0", "m0 g0 m0 r0", "m0 g0 m1 r0",
  "m2 g2", "m9 g9", "m-1", "m0 g0 m1 r1 m1 g1", "m0 g0 m1 g1",
])
  test(`計画を却下: ${s}`, () => assert.equal(typeof validatePlan(items, steps(s)), "string"));

test("座標を範囲に収め、向きを直す", () =>
  assert.deepEqual(toItem({ label: "x", bbox_2d: [900, 1200, -5, 100] })?.box, [0, 100, 900, 1000]));
test("潰れた枠は捨てる", () => assert.equal(toItem({ label: "x", bbox_2d: [5, 5, 5, 90] }), null));
test("位置の言葉", () => {
  assert.equal(where([0, 0, 100, 100]), "画面の左上");
  assert.equal(where([900, 900, 1000, 1000]), "画面の右下");
  assert.equal(where([400, 400, 600, 600]), "画面の中央");
});
