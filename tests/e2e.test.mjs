// 実際に npm run eye と同じ手順で起動し、LAN 側の口から確かめる。AI は偽のサーバで置き換える
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import https from "node:https";
import test, { after, before } from "node:test";
import { encodeWav } from "../lib/voice.ts";

const PORT = 3900;
const TLS = 3943;
const LAN = `https://127.0.0.1:${TLS}`;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const fake = { reply: {}, delay: 0, heard: "", calls: [], raw: null };
let ai, child, code, cookie;

function call(path, { method = "GET", body, headers = {}, base = LAN, auth = true } = {}) {
  const u = new URL(base);
  const mod = u.protocol === "https:" ? https : http;
  return new Promise((done, fail) => {
    const req = mod.request({
      host: u.hostname, port: u.port, path, method, rejectUnauthorized: false,
      headers: { ...(auth && cookie ? { Cookie: cookie } : {}), ...(method === "POST" ? { Origin: base } : {}), ...headers },
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on("error", fail);
    req.end(body);
  });
}
const post = (path, body, o = {}) =>
  call(path, { method: "POST", body: Buffer.isBuffer(body) ? body : JSON.stringify(body), ...o });
const command = (b) => post("/api/command", b);

/** 最新の状態と、購読中に届いたイベントを集める */
function listen() {
  const events = [];
  const req = https.get(`${LAN}/api/events`, { rejectUnauthorized: false, headers: { Cookie: cookie } }, (res) => {
    let buf = "";
    res.on("data", (d) => {
      buf += d;
      const parts = buf.split("\n\n");
      buf = parts.pop();
      for (const p of parts) if (p.startsWith("data: ")) {
        const e = JSON.parse(p.slice(6));
        if (e.type === "state") shown = e.state.pending?.id ?? "";
        events.push(e);
      }
    });
  });
  req.on("error", () => {});
  const state = () => events.filter((e) => e.type === "state").at(-1)?.state;
  const until = async (f) => {
    for (let i = 0; i < 100; i++) {
      const v = f();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.fail("イベントが届かない");
  };
  return { events, state, until, close: () => req.destroy() };
}

before(async () => {
  ai = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      fake.calls.push({ url: req.url, body: Buffer.concat(chunks) });
      setTimeout(() => {
        if (req.url.startsWith("/synthesis")) return res.end("RIFF");
        if (req.url.startsWith("/inference")) return res.end(JSON.stringify({ text: fake.heard }));
        const content = fake.raw ?? JSON.stringify(fake.reply);
        res.end(JSON.stringify({ choices: [{ message: { content } }] }));
      }, fake.delay);
    });
  });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${ai.address().port}`;
  let log = "";
  child = spawn(process.execPath, ["scripts/eye.mjs"], {
    env: {
      ...process.env, EYE_HOST: "127.0.0.1", EYE_PORT: PORT, EYE_TLS_PORT: TLS,
      EYE_VLM_URL: url, EYE_VOICE_URL: url, EYE_STT_URL: url, EYE_CONFIRM_MS: "900",
    },
  });
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 240; i++) {
    code = log.match(/ペアリングコード\s+(\w{8})/)?.[1];
    if (code && (await call("/eye").catch(() => null))?.status === 200) return;
    if (child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`起動できない:\n${log}`);
});
after(() => {
  child?.kill("SIGTERM");
  ai?.close();
  ai?.closeAllConnections();
});

test("未ペアリングでは全 API を拒む", async () => {
  for (const p of ["look", "preview", "command", "speak", "voice"])
    assert.equal((await post(`/api/${p}`, {})).status, 401, p);
  assert.equal((await call("/api/events")).status, 401);
});

test("開発用の機能と Mac 用の画面は LAN から届かない", async () => {
  for (const p of ["/console", "/_next/mcp", "/__nextjs_restart_dev", "/_next/static/../mcp", "/_next/hmr"])
    assert.equal((await call(p)).status, 404, p);
  const up = { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" };
  assert.equal((await call("/_next/hmr", { headers: up })).status, 404);
});

test("開発サーバではなく本番ビルドで動いている", async () => {
  const r = await post("/_next/mcp", {}, { base: `http://127.0.0.1:${PORT}` });
  assert.equal(r.status, 404);
});

test("ペアリング", async () => {
  assert.equal((await post("/api/pair", { code: "WRONG" })).status, 401);
  assert.equal((await post("/api/pair", { code }, { headers: { Origin: "https://evil.example" } })).status, 403);
  const ok = await post("/api/pair", { code });
  assert.equal(ok.status, 200);
  const set = ok.headers["set-cookie"][0];
  for (const a of ["HttpOnly", "SameSite=Strict", "Secure"]) assert.ok(set.includes(a), a);
  cookie = set.split(";")[0];
});

test("別オリジンからの操作を拒む", async () => {
  const r = await post("/api/command", { op: "cancel" }, { headers: { Origin: "https://evil.example" } });
  assert.equal(r.status, 403);
});

test("画像でないもの、大きすぎるものを拒む", async () => {
  assert.equal((await post("/api/look", Buffer.from("hello"))).status, 400);
  assert.equal((await post("/api/preview", Buffer.concat([JPEG, Buffer.alloc(1_100_000)]))).status, 400);
});

test("探す: 枠から位置を答える", async () => {
  const l = listen();
  await l.until(l.state);
  fake.reply = { items: [{ label: "コップ", bbox_2d: [800, 800, 950, 950] }] };
  await command({ op: "find", text: "コップはどこ？" });
  assert.equal((await post("/api/look", JPEG)).status, 200);
  const r = await l.until(() => l.events.find((e) => e.type === "result"));
  assert.equal(r.result.say, "コップは、画面の右下にあります");
  l.close();
});

test("動かす: 矛盾した計画は実行しない", async () => {
  const l = listen();
  await l.until(l.state);
  fake.reply = {
    objects: [{ label: "ペン", bbox_2d: [0, 0, 99, 99] }], feasible: true, reason: "r",
    steps: [{ action: "grasp", target: 0 }],
  };
  await command({ op: "plan", text: "ペンを取って" });
  await post("/api/look", JPEG);
  const { result } = await l.until(() => l.events.find((e) => e.type === "result"));
  assert.deepEqual(result.steps, []);
  assert.match(result.say, /却下/);
  l.close();
});

test("判断は同時に 1 件だけ", async () => {
  fake.reply = { items: [] };
  fake.delay = 300;
  await command({ op: "find", text: "x" });
  const got = await Promise.all([post("/api/look", JPEG), post("/api/look", JPEG)]);
  fake.delay = 0;
  assert.deepEqual(got.map((r) => r.status).sort(), [200, 429]);
});

test("モデルの応答が壊れていても、次の依頼を受けられる", async () => {
  fake.raw = "{broken";
  await command({ op: "find", text: "x" });
  assert.equal((await post("/api/look", JPEG)).status, 502);
  fake.raw = null;
  assert.equal((await post("/api/look", JPEG)).status, 409);
});

test("見張り: 見つけたら自分で行動し、写り続けても繰り返さない", async () => {
  const l = listen();
  await l.until(l.state);
  await command({ op: "addSensor", text: "コップがある", action: "コップを箱に運んで" });
  const match = (m) => ({ results: [{ index: 0, reason: "r", match: m }] });
  const results = () => l.events.filter((e) => e.type === "result").map((e) => e.result);

  fake.reply = match(true);
  await post("/api/look", JPEG);
  await l.until(() => l.state().task?.cause === "コップがある");
  assert.match(results()[0].say, /コップを箱に運んで/);

  fake.reply = {
    objects: [{ label: "コップ", bbox_2d: [0, 0, 99, 99] }, { label: "箱", bbox_2d: [500, 500, 900, 900] }],
    feasible: true, reason: "r",
    steps: [
      { action: "move", target: 0 }, { action: "grasp", target: 0 },
      { action: "move", target: 1 }, { action: "release", target: 1 },
    ],
  };
  await post("/api/look", JPEG);
  await l.until(() => results().length === 2);
  assert.equal(results()[1].cause, "コップがある");
  assert.equal(results()[1].steps.length, 4);

  // 写り続ける、または一度だけ見失っても再発火しない
  for (const m of [true, false, true]) {
    fake.reply = match(m);
    await post("/api/look", JPEG);
  }
  await l.until(() => results().length === 5 && !l.state().busy);
  assert.equal(l.state().task, null);

  // 続けて見失ったあとは再び動き、「止める」で取り消せる
  for (const m of [false, false, true]) {
    fake.reply = match(m);
    await post("/api/look", JPEG);
  }
  await l.until(() => l.state().task?.cause);
  await command({ op: "cancel" });
  await l.until(() => l.state().task === null);
  for (const s of l.state().sensors) await command({ op: "removeSensor", id: s.id });
  l.close();
});

test("止めると、待っている自動の行動もすべて消える", async () => {
  const l = listen();
  await l.until(l.state);
  for (const t of ["a", "b"]) await command({ op: "addSensor", text: t, action: "x" });
  fake.reply = { results: [0, 1].map((index) => ({ index, reason: "r", match: true })) };
  await post("/api/look", JPEG);
  await l.until(() => l.state().task && l.state().queue.length === 1);
  await command({ op: "cancel" });
  await l.until(() => l.state().task === null && l.state().queue.length === 0);
  for (const s of l.state().sensors) await command({ op: "removeSensor", id: s.id });
  l.close();
});

test("止めると、再生中のロボットを止める合図が全画面に届く", async () => {
  const l = listen();
  await l.until(l.state);
  assert.equal((await talk("ちょっと、止めて。", {})).say, "止めました");
  await l.until(() => l.events.some((e) => e.type === "stop"));
  l.close();
});

test("見張りの判断中に止めたら、見つけても動かない", async () => {
  const l = listen();
  await l.until(l.state);
  await command({ op: "addSensor", text: "コップがある", action: "運んで" });
  fake.reply = { results: [{ index: 0, reason: "r", match: true }] };
  fake.delay = 300;
  const looking = post("/api/look", JPEG);
  await l.until(() => l.state().busy);
  await command({ op: "cancel" });
  await looking;
  fake.delay = 0;
  await l.until(() => !l.state().busy && l.state().sensors[0].last);
  assert.equal(l.state().task, null);
  await command({ op: "removeSensor", id: l.state().sensors[0].id });
  l.close();
});

test("判断中に止めた自動の行動は、結果を出さない", async () => {
  const l = listen();
  await l.until(l.state);
  await command({ op: "plan", text: "x" });
  fake.delay = 300;
  fake.reply = { objects: [], feasible: false, reason: "r", steps: [] };
  const looking = post("/api/look", JPEG);
  await l.until(() => l.state().busy);
  await command({ op: "cancel" });
  assert.match((await looking).body, /stale/);
  fake.delay = 0;
  assert.equal(l.events.some((e) => e.type === "result"), false);
  l.close();
});

const VOICE = Buffer.from(encodeWav(Int16Array.from({ length: 16_000 }, (_, i) => 5000 * Math.sin(i / 10))));
const SILENCE = Buffer.from(encodeWav(new Int16Array(16_000)));
/** pendingId: 話し始めた時点で画面に出ていた確認。省けば、最後に届いた状態のもの */
let shown = "";
const talk = async (heard, intent, pendingId = shown) => {
  fake.heard = heard;
  fake.reply = intent;
  fake.calls = [];
  const r = await post("/api/voice", VOICE, { headers: { "X-Eye-Pending": pendingId } });
  await new Promise((done) => setTimeout(done, 50)); // 状態の通知を待つ
  return { status: r.status, ...JSON.parse(r.body) };
};

test("声: 形式の違う音声と無音は、認識器に渡さない", async () => {
  fake.calls = [];
  const bad = Buffer.from(VOICE);
  bad.writeUInt32LE(0xffffffff, 40);
  for (const b of [Buffer.from("hello"), bad, Buffer.alloc(400_000)])
    assert.equal((await post("/api/voice", b)).status, 400);
  const quiet = await post("/api/voice", SILENCE);
  assert.match(quiet.body, /聞き取れません/);
  assert.equal(fake.calls.length, 0);
});

test("声: 指示を実行する", async () => {
  const l = listen();
  await l.until(l.state);
  const find = await talk("コップはどこ？", { op: "find", text: "コップはどこ？", action: "" });
  assert.equal(find.say, "探します");
  await l.until(() => l.state().task?.kind === "find");

  const stop = await talk("止めて。", { op: "plan", text: "x", action: "" });
  assert.equal(stop.say, "止めました");
  assert.equal(fake.calls.some((c) => c.url.includes("/chat/")), false, "停止は AI の解釈を待たない");
  await l.until(() => l.state().task === null);

  await talk("人が来たら教えて", { op: "watch", text: "人がいる", action: "教えて" });
  await l.until(() => l.state().sensors.length === 1);
  assert.equal(l.state().sensors[0].action, "");
  await talk("コップがあったら箱に運んで", { op: "watch", text: "コップがある", action: "箱に運んで" });
  assert.equal(l.state().sensors.length, 1, "承諾の前に登録しない");
  assert.equal((await talk("実行して", {})).say, "見張ります");
  await l.until(() => l.state().sensors.length === 2);
  assert.equal(l.state().sensors[1].action, "箱に運んで");

  const none = await talk("いい天気ですね", { op: "unknown", text: "", action: "" });
  assert.match(none.say, /できません/);
  for (const s of l.state().sensors) await command({ op: "removeSensor", id: s.id });
  l.close();
});

const PLAN = { op: "plan", text: "ペンを箱に入れて", action: "" };

test("確認: 声の「動かす」は、承諾するまで実行しない", async () => {
  const l = listen();
  await l.until(l.state);
  const asked = await talk("ペンを箱に入れて", PLAN);
  assert.match(asked.say, /「ペンを箱に入れて」を行います。動かすなら/);
  await l.until(() => l.state().pending);
  assert.equal(l.state().task, null);

  // 曖昧な返事や無関係な言葉では動かず、聞き返す
  for (const t of ["はい。", "うん", "お願いします", "いいです", "大丈夫です", "結構です"]) {
    assert.match((await talk(t, PLAN)).say, /実行して.*いいえ/);
    assert.equal(l.state().task, null);
  }
  assert.match((await talk("えっと", { op: "unknown", text: "", action: "" })).say, /実行して.*いいえ/);

  const yes = await talk("はい、実行してください。", PLAN);
  assert.equal(yes.say, "始めます");
  assert.equal(fake.calls.some((c) => c.url.includes("/chat/")), false, "承諾は AI に判断させない");
  await l.until(() => l.state().task?.text === "ペンを箱に入れて" && !l.state().pending);
  await command({ op: "cancel" });
  l.close();
});

test("確認: いいえ、停止、時間切れで取り消す", async () => {
  const l = listen();
  await l.until(l.state);
  for (const end of [
    async () => assert.equal((await talk("いいえ", {})).say, "取り消しました"),
    async () => assert.equal((await talk("止めて", {})).say, "止めました"),
    () => new Promise((r) => setTimeout(r, 1100)),
  ]) {
    await talk("x", PLAN);
    await l.until(() => l.state().pending);
    await end();
    await l.until(() => !l.state().pending);
    assert.match((await talk("実行して", {})).say, /ありません/);
    assert.equal(l.state().task, null);
  }
  l.close();
});

test("確認: 画面のボタンは、表示中の確認にだけ効く", async () => {
  const l = listen();
  await l.until(l.state);
  await talk("x", PLAN);
  const old = (await l.until(() => l.state().pending)).id;
  await talk("y", { ...PLAN, text: "別の指示" });
  await l.until(() => l.state().pending?.text === "別の指示");
  for (const id of [old, undefined, null, "x"])
    assert.equal((await command({ op: "confirm", id })).status, 409);
  assert.equal(l.state().task, null);
  const { id } = l.state().pending;
  assert.equal((await command({ op: "confirm", id })).status, 200);
  await l.until(() => l.state().task?.text === "別の指示");
  assert.equal((await command({ op: "confirm", id })).status, 409, "二度は効かない");
  await command({ op: "cancel" });
  l.close();
});

test("確認: 話している間に別の確認へ替わったら、「実行して」は効かない", async () => {
  const l = listen();
  await l.until(l.state);
  await talk("x", PLAN);
  const old = (await l.until(() => l.state().pending)).id;
  // 録音している間に、別の端末の指示で確認が入れ替わる
  await talk("y", { ...PLAN, text: "別の指示" });
  await l.until(() => l.state().pending?.text === "別の指示");
  for (const id of [old, "", "x"]) {
    assert.match((await talk("実行して", {}, id)).say, /変わりました/);
    assert.equal(l.state().task, null);
    assert.equal(l.state().pending?.text, "別の指示");
  }
  assert.match((await talk("いいえ", {}, old)).say, /変わりました/);
  assert.equal((await talk("実行して", {})).say, "始めます");
  await l.until(() => l.state().task?.text === "別の指示");
  await command({ op: "cancel" });
  l.close();
});

test("確認: 復唱した内容と、実行する内容が一致する", async () => {
  const l = listen();
  await l.until(l.state);
  await talk("x", { ...PLAN, text: "  ペンを\n箱に　入れて " });
  const p = await l.until(() => l.state().pending);
  assert.ok(p.ask.includes(`「${p.text}」`), p.ask);
  await talk("実行して", {});
  assert.equal((await l.until(() => l.state().task)).text, p.text);
  await command({ op: "cancel" });

  // 切り詰めると意味が変わりうるもの、見えない文字を含むもの、空のものは受け付けない
  const long = "あ".repeat(119) + "を箱に入れないで";
  for (const bad of [
    { ...PLAN, text: long },
    { ...PLAN, text: "ペンを\u202e箱に" },
    { ...PLAN, text: "ペン\u200bを箱に" },
    { ...PLAN, text: "   " },
    { op: "watch", text: long, action: "運んで" },
    { op: "watch", text: "コップがある", action: long },
    { op: "watch", text: "   ", action: "運んで" },
  ]) {
    assert.match((await talk("x", bad)).say, /言い直して/, JSON.stringify(bad));
    assert.equal(l.state().pending, null);
  }
  l.close();
});

test("確認: 読み上げが途中で切れる長さの復唱は出さない", async () => {
  const l = listen();
  await l.until(l.state);
  const part = "あ".repeat(100);
  const r = await talk("x", { op: "watch", text: part, action: `${part}しないで` });
  assert.match(r.say, /言い直して/);
  assert.equal(l.state().pending, null);
  l.close();
});

test("確認: 出した復唱は、全文がそのまま音声合成に渡る", async () => {
  const l = listen();
  await l.until(l.state);
  // 受け付けられる最長の復唱を探す
  let ask = "";
  for (let n = 120; n > 0 && !ask; n--) {
    await talk("x", { op: "watch", text: "あ".repeat(n), action: "い".repeat(n) });
    ask = l.state().pending?.ask ?? "";
  }
  assert.ok(ask.length > 150, `${ask.length}`);
  fake.calls = [];
  assert.equal((await post("/api/speak", { text: ask })).status, 200);
  const q = fake.calls.find((c) => c.url.startsWith("/audio_query"));
  assert.equal(new URL(q.url, "http://x").searchParams.get("text"), ask);
  await command({ op: "cancel" });
  l.close();
});

test("読み上げは、長すぎる文を切り詰めずに断る", async () => {
  fake.calls = [];
  assert.equal((await post("/api/speak", { text: "あ".repeat(201) })).status, 400);
  assert.equal(fake.calls.length, 0);
});

test("文字の指示も、長すぎるものは切り詰めずに断る", async () => {
  const long = "あ".repeat(121);
  for (const b of [
    { op: "find", text: long }, { op: "plan", text: long },
    { op: "addSensor", text: long }, { op: "addSensor", text: "a", action: long },
  ])
    assert.equal((await command(b)).status, 400, b.op);
  const l = listen();
  await l.until(l.state);
  assert.deepEqual([l.state().task, l.state().sensors], [null, []]);
  l.close();
});

test("声: 長くても、停止は必ず効く", async () => {
  const l = listen();
  await l.until(l.state);
  for (const heard of [
    "止めて、".repeat(60),
    "ちょっと、" + "ストップ、".repeat(40),
    "あ".repeat(130) + "、止めて",
    "待って、" + "そうじゃなくて".repeat(20),
  ]) {
    assert.ok(heard.length > 120);
    await command({ op: "plan", text: "ペンを箱に入れて" });
    await l.until(() => l.state().task);
    const r = await talk(heard, {});
    assert.equal(r.say, "止めました", heard.slice(0, 12));
    assert.equal(fake.calls.some((c) => c.url.includes("/chat/")), false);
    await l.until(() => l.state().task === null);
  }
  l.close();
});

test("声: 長すぎる聞き取り結果は、切り詰めて解釈しない", async () => {
  const r = await talk("あ".repeat(118) + "を運ばないで", PLAN);
  assert.match(r.say, /言い直して/);
  assert.equal(fake.calls.some((c) => c.url.includes("/chat/")), false);
});

test("確認: 実行できなかった確認は残さない", async () => {
  const l = listen();
  await l.until(l.state);
  await talk("x", { op: "watch", text: "コップがある", action: "運んで" });
  const { id } = await l.until(() => l.state().pending);
  const add = (t) => command({ op: "addSensor", text: t });
  // 登録すると確認は消えるため、消えた確認は実行できない
  await add("a");
  assert.equal((await command({ op: "confirm", id })).status, 409);
  await add("b");
  await add("c");
  const full = await talk("x", { op: "watch", text: "コップがある", action: "運んで" });
  assert.match(full.say, /3個まで/);
  await l.until(() => l.state().sensors.length === 3);
  assert.equal(l.state().pending, null);
  for (const s of l.state().sensors) await command({ op: "removeSensor", id: s.id });
  l.close();
});

test("確認: 返事を聞いている間に替わった確認は承諾しない", async () => {
  const l = listen();
  await l.until(l.state);
  await talk("x", PLAN);
  await l.until(() => l.state().pending);
  fake.delay = 400;
  const yes = talk("実行して", {});
  await new Promise((r) => setTimeout(r, 100));
  await command({ op: "cancel" });
  fake.delay = 0;
  assert.match((await yes).say, /過ぎました/);
  assert.equal(l.state().task, null);
  l.close();
});

test("確認: 解釈している間に止めたら、確認も出さない", async () => {
  const l = listen();
  await l.until(l.state);
  fake.delay = 200;
  const asked = talk("x", PLAN);
  await new Promise((r) => setTimeout(r, 300));
  await command({ op: "cancel" });
  assert.match((await asked).say, /止めたので/);
  fake.delay = 0;
  assert.equal(l.state().pending, null);
  l.close();
});

test("確認: 探す、知らせるだけの見張り、文字の指示は待たせない", async () => {
  const l = listen();
  await l.until(l.state);
  await talk("コップはどこ", { op: "find", text: "コップはどこ", action: "" });
  await l.until(() => l.state().task?.kind === "find");
  await command({ op: "plan", text: "ペンを取って" });
  await l.until(() => l.state().task?.kind === "plan");
  await command({ op: "cancel" });
  await talk("人がいたら教えて", { op: "watch", text: "人がいる", action: "教えて" });
  await l.until(() => l.state().sensors.length === 1);
  assert.equal(l.state().pending, null);
  await command({ op: "removeSensor", id: l.state().sensors[0].id });
  l.close();
});

test("声: 解釈に失敗しても、次の指示を受けられる", async () => {
  fake.raw = "{broken";
  assert.equal((await talk("x", {})).status, 502);
  fake.raw = null;
  assert.equal((await talk("x", { op: "unknown", text: "", action: "" })).status, 200);
});

// 回数制限を使い切るので最後に置く
test("LAN の失敗は Mac を締め出さず、接続元の偽装も効かない", async () => {
  let last;
  for (let i = 0; i < 12; i++)
    last = await post("/api/pair", { code: "WRONG" }, { headers: { "X-Eye-Client": `10.0.0.${i}` } });
  assert.equal(last.status, 429);
  const mac = await post("/api/pair", { code }, { base: `http://127.0.0.1:${PORT}` });
  assert.equal(mac.status, 200);
});
