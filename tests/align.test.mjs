import assert from "node:assert/strict";
import test from "node:test";
import { edges, GRID_H, GRID_W, nextAlign, SETTLE, similarity } from "../lib/align.ts";
import { phaseOf } from "../lib/phase.ts";

const scene = (dx, gain = 1, rand = (x, y) => Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) =>
  Float32Array.from({ length: GRID_W * GRID_H }, (_, i) => {
    const s = rand(Math.floor(((i % GRID_W) + dx) / 6), Math.floor(Math.floor(i / GRID_W) / 6));
    return (s - Math.floor(s)) * 200 * gain;
  });

test("重ね表示: 同じ場所なら、明るさが変わってもそろっている", () => {
  assert.ok(similarity(edges(scene(0)), edges(scene(0, 0.6))) > 0.95);
});
test("重ね表示: ずれた映像と無地は、そろっていない", () => {
  // 6 と 12 は升目の幅の倍数で、輪郭の位置だけなら重なる
  for (const dx of [3, 6, 12, 20]) assert.ok(similarity(edges(scene(0)), edges(scene(dx))) < 0.7, String(dx));
  assert.equal(similarity(edges(new Uint8Array(GRID_W * GRID_H)), edges(new Uint8Array(GRID_W * GRID_H))), 0);
});
test("重ね表示: 輪郭の位置がそろう繰り返し模様でも、ずれは見分ける", () => {
  // 明暗の段が斜めに並ぶ模様。升目ひとつ分ずらすと、輪郭の位置だけは重なる
  const ramp = (d) =>
    Float32Array.from({ length: GRID_W * GRID_H }, (_, i) => {
      const x = Math.floor((i % GRID_W) / 11.4) + d;
      const y = Math.floor(Math.floor(i / GRID_W) / 8);
      return (Math.imul(x * 73 + y * 179 + 7, 2654435761) >>> 24) % 220;
    });
  for (const d of [1, 2, 3]) assert.ok(similarity(edges(ramp(0)), edges(ramp(d))) < 0.6, String(d));
});
test("重ね表示: ずれたらすぐ静止画、戻すのは続けてそろってから", () => {
  let s = nextAlign({ live: true, streak: 0 }, 0.5);
  assert.equal(s.live, false);
  for (let i = 0; i < SETTLE - 1; i++) s = nextAlign(s, 0.9);
  assert.equal(s.live, false);
  assert.equal(nextAlign(s, 0.9).live, true);
});

const task = { id: "t", kind: "plan", text: "x" };
const shown = { steps: [{}, {}] };
test("状態: 動くものがある間は、どの状態でも止められる", () => {
  for (const pending of [null, {}])
    for (const t of [null, task])
      for (const queue of [[], [task]])
        for (const r of [null, shown])
          for (const n of [0, 2])
            for (const halted of [false, true]) {
              const { phase, stoppable } = phaseOf({ pending, task: t, queue }, r, n, halted);
              const active = !!t || queue.length > 0 || (!!r && n < 2 && !halted);
              assert.equal(stoppable, active);
              if (pending) assert.equal(phase, "confirm");
              else assert.equal(["act", "think"].includes(phase), active);
            }
});
