import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanAction, decodeWav, encodeWav, hasVoice, hintsStop, isNo, isStop, isUnclear, isYes, MAX_SECONDS, RATE,
} from "../lib/voice.ts";

const tone = (n, a) => Int16Array.from({ length: n }, (_, i) => a * Math.sin(i / 10));

test("WAV は往復できる", () => {
  const pcm = tone(500, 9000);
  assert.deepEqual(decodeWav(encodeWav(pcm)), pcm);
});
for (let i = 0; i < 44; i++)
  test(`WAV ヘッダの ${i} バイト目が違えば拒む`, () => {
    const w = encodeWav(tone(100, 9000));
    w[i] ^= 1;
    assert.equal(decodeWav(w), null);
  });
test("長すぎる音声と空の音声を拒む", () => {
  assert.equal(decodeWav(encodeWav(new Int16Array(RATE * (MAX_SECONDS + 2)))), null);
  assert.equal(decodeWav(encodeWav(new Int16Array(0))), null);
  assert.equal(decodeWav(new Uint8Array(10)), null);
});
test("声の有無", () => {
  assert.equal(hasVoice(tone(RATE, 5000)), true);
  assert.equal(hasVoice(tone(RATE, 50)), false);
  assert.equal(hasVoice(tone(RATE / 20, 5000)), false, "短い物音");
});
for (const s of ["止めて", "止めて。", "ストップ！", "やめてください", "停止", "ちょっと止めて。", "止めて、止めて。", "止めて止めて！", "ロボット止めて",
  "ロボットとめて", "動きを止めて、", "もう止めて", "ストップして。", "ストックして。", "泊めて", "止まれ", "待って", "ストップ、止めて。", "はい、止めてください。", "キャンセルして"])
  test(`停止: ${s}`, () => assert.equal(isStop(s), true));
for (const s of ["", "止めてある車はどこ", "人が止まったら教えて", "ストップウォッチを探して", "車を止めてある場所はどこ", "止めてあるペンを取って", "ストックのペンを取って", "もう一度動かして", "ロボットはどこ", "待っている人はどこ", "人が来たら止めて"])
  test(`停止ではない: ${s}`, () => assert.equal(isStop(s), false));
for (const s of ["教えて", "知らせて", "知らせてください", "声で教えて。", "呼んで", ""])
  test(`知らせるだけ: ${s}`, () => assert.equal(cleanAction(s), ""));
for (const s of ["箱に運んで", "ペンを取って", "呼び鈴を取って"])
  test(`行動: ${s}`, () => assert.equal(cleanAction(s), s));

const YES = ["実行して", "実行して。", "はい、実行して。", "実行してください", "実行します"];
const NO = ["いいえ", "いいえ。", "違う", "違います", "だめ", "ダメです", "いや、違います", "取り消して"];
const UNCLEAR = ["実行", "実行。", "はい", "はい。", "はい、はい", "うん", "OK", "お願いします", "あい", "いいです", "いいよ", "大丈夫です", "結構です"];
for (const s of YES) test(`承諾: ${s}`, () => assert.deepEqual([isYes(s), isNo(s), isUnclear(s), isStop(s)], [true, false, false, false]));
for (const s of NO) test(`断り: ${s}`, () => assert.deepEqual([isYes(s), isNo(s)], [false, true]));
for (const s of UNCLEAR) test(`曖昧: ${s}`, () => assert.deepEqual([isYes(s), isNo(s), isUnclear(s)], [false, false, true]));
for (const s of ["", "はい、違います", "はい、止めて", "はいはどこ", "はいでもやめて", "ご視聴ありがとうございました", "配達が来たら教えて", "実行しないで", "まだ実行しないで", "実行しますか", "実験して", "実行したら教えて", "やってはだめ", "灰", "お願いだからやめて"])
  test(`承諾ではない: ${s}`, () => assert.equal(isYes(s), false));

// 即時停止する言い方は、長い発話に埋もれていても必ず拾う
const STOP_FORMS = [
  ..."止停泊留と".split("").flatMap((c) => ["め", "めて", "めろ"].map((e) => c + e)),
  ..."止停留と".split("").flatMap((c) => ["まって", "まれ"].map((e) => c + e)),
  ..."や辞".split("").flatMap((c) => ["め", "めて", "めろ"].map((e) => c + e)),
  "ストップ", "ストップして", "ストップしろ", "ストック", "ストックして",
  "停止", "停止して", "停止しろ", "中止", "中止して", "中断", "中断して",
  "キャンセル", "キャンセルして", "待って", "まって",
];
for (const w of STOP_FORMS)
  test(`停止の言葉は長い発話でも拾う: ${w}`, () => {
    assert.equal(isStop(w), true);
    for (const f of [w, [...w].join(" "), [...w].join("、"), [...w].join("。\n"), [...w].join("ー")])
      assert.equal(hintsStop("あ".repeat(130) + f + "い".repeat(20)), true, JSON.stringify(f));
  });
test("停止の言葉がない長い発話では止めない", () => {
  for (const s of ["あ".repeat(130), "ペンを箱に入れて。".repeat(20), "コップはどこですか。".repeat(20)])
    assert.equal(hintsStop(s), false);
});
