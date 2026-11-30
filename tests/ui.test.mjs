// 実際のブラウザで、どの状態でも操作が画面内にあり押せることを確かめる。カメラと AI は偽物
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import test, { after, before } from "node:test";
import playwright from "playwright";
import { encodeWav } from "../lib/voice.ts";

const PORT = 3901, TLS = 3944, URL_ = `https://127.0.0.1:${TLS}/eye`;
const ENGINE = process.env.EYE_BROWSER ?? "chromium";
const SIZES = [[393, 852], [393, 660], [320, 480], [852, 393], [568, 320]];
const WAV = Buffer.from(encodeWav(Int16Array.from({ length: 16_000 }, (_, i) => 5000 * Math.sin(i / 10)))).toString("base64");
const LONG = "とても長い名前の青い油性ボールペンを棚の上の赤い箱に入れてから".repeat(3);
const PLAN = {
  objects: [{ label: "ペン", bbox_2d: [100, 400, 300, 500] }, { label: "コップ", bbox_2d: [600, 400, 800, 600] }],
  feasible: true, reason: "ペンとコップが見えます",
  steps: [{ action: "move", target: 0 }, { action: "grasp", target: 0 }, { action: "move", target: 1 }, { action: "release", target: 1 }],
};
const fake = { reply: {}, heard: "", hold: null, image: "" };
let ai, child, browser, page, code;
const errors = [];

before(async () => {
  ai = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      fake.image = Buffer.concat(chunks).toString().match(/data:image\/jpeg;base64,[^"]+/)?.[0] ?? fake.image;
      if (req.url.startsWith("/synthesis")) return res.end("RIFF");
      if (req.url.startsWith("/inference")) return res.end(JSON.stringify({ text: fake.heard }));
      const content = JSON.stringify(fake.reply);
      await fake.hold;
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${ai.address().port}`;
  let log = "";
  child = spawn(process.execPath, ["scripts/eye.mjs"], {
    env: { ...process.env, EYE_HOST: "127.0.0.1", EYE_PORT: PORT, EYE_TLS_PORT: TLS, EYE_VLM_URL: url, EYE_VOICE_URL: url, EYE_STT_URL: url, EYE_CONFIRM_MS: "60000" },
  });
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (log += d));
  for (let i = 0; i < 240 && !(code && /Ready in/.test(log)); i++) {
    if (child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 500));
    code = log.match(/ペアリングコード\s+(\w{8})/)?.[1];
  }
  if (!code) throw new Error(`起動できない:\n${log}`);
  browser = await playwright[ENGINE].launch();
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 }, hasTouch: true });
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    // 模様のある景色。__dx を変えると、カメラを動かしたことになる
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const g = c.getContext("2d");
    window.__dx = 0;
    const paint = () => {
      for (let y = 0; y < 12; y++)
        for (let x = 0; x < 16; x++) {
          const s = Math.sin((x + window.__dx) * 12.9898 + y * 78.233) * 43758.5453;
          const k = Math.floor((s - Math.floor(s)) * 220);
          g.fillStyle = `rgb(${k},${k},${k})`;
          g.fillRect(x * 40, y * 40, 40, 40);
        }
      // 縦画面では画面の外になる両端を、赤く塗っておく
      g.fillStyle = "#f00";
      g.fillRect(0, 0, 40, 480);
      g.fillRect(600, 0, 40, 480);
    };
    paint();
    setInterval(paint, 50);
    if (window.MediaDevices) MediaDevices.prototype.getUserMedia = async (o) => {
      if (!o.video) throw new DOMException("no mic", "NotAllowedError");
      return c.captureStream(20);
    };
  });
  await page.goto(URL_);
  await page.getByLabel("Mac のターミナルに出ているコード").fill(code);
  await page.getByRole("button", { name: "つなぐ" }).click();
  await page.getByRole("button", { name: "眼をひらく" }).waitFor();
});
after(async () => {
  await browser?.close();
  child?.kill("SIGTERM");
  ai?.close();
  ai?.closeAllConnections();
});

const button = (name) => page.getByRole("button", { name, exact: true });
const command = (b) => page.evaluate((x) => fetch("/api/command", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }).then((r) => r.status), b);
const voice = (heard, reply) => {
  Object.assign(fake, { heard, reply });
  return page.evaluate((b64) => fetch("/api/voice", { method: "POST", body: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), headers: { "X-Eye-Pending": "" } }).then((r) => r.json()), WAV);
};
async function shot(name) {
  if (process.env.EYE_SHOTS) await page.screenshot({ path: `${process.env.EYE_SHOTS}/${ENGINE}-${name}.png` });
}
/** 指定のボタンが画面内にあり、何にも覆われていないこと。画面はスクロールしないこと */
async function check(names, label, sizes = SIZES) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const found = await page.evaluate(async (names) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const out = names.map((n) => {
        const b = [...document.querySelectorAll("button")].find((e) => e.checkVisibility() && (e.ariaLabel || e.textContent) === n);
        if (!b) return `${n}: ない`;
        const r = b.getBoundingClientRect();
        if (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) return `${n}: 画面の外`;
        if (Math.min(r.width, r.height) < 44) return `${n}: 小さい ${r.width}x${r.height}`;
        for (const [x, y] of [[0.5, 0.5], [0.1, 0.2], [0.9, 0.8]])
          if (!b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))) return `${n}: 覆われている`;
        return "";
      }).filter(Boolean);
      const d = document.documentElement;
      if (d.scrollHeight > innerHeight || d.scrollWidth > innerWidth) out.push("スクロールする");
      return out;
    }, names);
    if (label) await shot(`${label}-${width}x${height}`);
    assert.deepEqual(found, [], `${label} ${width}x${height}`);
  }
  await page.setViewportSize({ width: 393, height: 852 });
}
const act = async () => {
  await page.evaluate(() => (window.__dx = 0));
  fake.reply = PLAN;
  await command({ op: "plan", text: "ペンをコップに" });
  await page.getByText("1/4 ペンへ移動").waitFor();
};
const mode = (m) => page.locator(`[data-mode=${m}]`).waitFor();
const toCamera = async () => {
  await button("カメラへ").click();
  await button("話しかける").waitFor();
};

test("画面: 見る", async () => {
  await check(["眼をひらく", "文字"], "start");
  await button("眼をひらく").click();
  await button("話しかける").waitFor();
  await check(["話しかける", "文字"], "see");
});

test("画面: 確認中は「実行する」「やめる」が押せる（長い指示でも）", async () => {
  const at = await button("話しかける").boundingBox();
  await voice("長い指示", { op: "plan", text: LONG, action: "" });
  await button("実行する").waitFor();
  assert.equal(await button("実行する").isDisabled(), true, "出た直後は押せない");
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).textContent, [at.x + at.width / 2, at.y + at.height / 2]);
  assert.equal(hit, "やめる", "「話しかける」の連打で実行されない");
  await page.waitForTimeout(800);
  await check(["実行する", "やめる"], "confirm");
  await button("やめる").click();
  await button("話しかける").waitFor();
});

test("画面: 確認の文が隠れている間は、承諾できない", async () => {
  await page.setViewportSize({ width: 568, height: 320 });
  await voice("長い指示", { op: "plan", text: LONG, action: "" });
  const wait = button("下まで読むと実行できます");
  await wait.waitFor();
  await page.waitForTimeout(900);
  assert.equal(await wait.isDisabled(), true);
  await page.locator("[role=alertdialog] > div").first().evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await button("実行する").waitFor();
  assert.equal(await button("実行する").isEnabled(), true);
  await page.setViewportSize({ width: 393, height: 852 });
  await button("やめる").click();
  await button("話しかける").waitFor();
});

test("画面: 考え中は「止める」が押せる", async () => {
  let release;
  fake.hold = new Promise((r) => (release = r));
  fake.reply = PLAN;
  await command({ op: "plan", text: LONG });
  await button("止める").waitFor();
  await check(["止める"], "think");
  await button("止める").click();
  release();
  fake.hold = null;
  await button("話しかける").waitFor();
});

test("画面: 動作中は「止める」が押せ、押すと止まる", async () => {
  await act();
  await check(["止める"], "act", SIZES.slice(0, 1));
  await check(["止める"], "", SIZES);
  await button("止める").click();
  await page.getByText("手順を終えたところで止めました").waitFor();
  await check(["カメラへ"], "halted");
  await toCamera();
});

test("画面: 動作中に確認が出ても「止める」は残る", async () => {
  await act();
  await voice("箱に入れて", { op: "plan", text: "箱に入れて", action: "" });
  await button("実行する").waitFor();
  await check(["止める", "やめる", "実行する"], "act-confirm", SIZES);
  await button("やめる").click();
  if (await button("止める").isVisible()) await button("止める").click();
  await toCamera();
});

test("画面: Mac と通信できなくても、画面のロボットは止まる", async () => {
  await act();
  await page.route("**/api/command", (r) => r.abort());
  await button("止める").click();
  await page.getByText("手順を終えたところで止めました").waitFor();
  await page.unroute("**/api/command");
  await toCamera();
});

test("重ね表示: 止まっていればライブ、動かすと静止画、戻せばライブ", async () => {
  await act();
  await mode("live");
  await shot("live");
  await page.evaluate(() => (window.__dx = 5));
  await mode("still");
  await page.getByText("判断したときの画像").waitFor();
  await shot("still");
  await page.evaluate(() => (window.__dx = 0));
  await mode("live");
  await page.getByText("4手順を終えました").waitFor();
  await check(["カメラへ", "もう一度動かす"], "result");
  await toCamera();
});

test("重ね表示: 枠は、AI に渡した画像の中の位置と一致する", async () => {
  await act();
  await mode("live");
  const got = await page.evaluate(() => {
    const v = document.querySelector("video").getBoundingClientRect();
    const b = [...document.querySelectorAll("[data-mode] span")].find((s) => s.textContent === "コップ").parentElement.getBoundingClientRect();
    return [(b.left - v.left) / v.width, (b.top - v.top) / v.height, b.width / v.width, b.height / v.height];
  });
  [0.6, 0.4, 0.2, 0.2].forEach((x, i) => assert.ok(Math.abs(got[i] - x) < 0.01, String(got)));
  await button("止める").click();
  await toCamera();
});

test("重ね表示: 画面の外に写っている物は、AI に渡さない", async () => {
  fake.image = "";
  await act();
  const got = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    let red = 0, black = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 150 && data[i + 1] < 80) red++;
      if (data[i] + data[i + 1] + data[i + 2] < 6) black++;
    }
    const v = document.querySelector("video");
    return { red, black: black / (data.length / 4), ratio: c.width / c.height / (v.clientWidth / v.clientHeight) };
  }, fake.image);
  assert.equal(got.red, 0, "画面の外が写っている");
  assert.ok(got.black < 0.3, `余白が混ざっている ${got.black}`);
  assert.ok(Math.abs(got.ratio - 1) < 0.02, String(got.ratio));
  await button("止める").click();
  await toCamera();
});

test("文字: 見張りを登録でき、動き出せば入力より「止める」が前に出る", async () => {
  await button("文字").click();
  await page.getByLabel("見張る", { exact: true }).fill("コップがある");
  await check(["追加", "閉じる"], "sheet");
  await button("探す").first().click();
  await page.getByLabel("探す", { exact: true }).fill("書きかけ");
  await act();
  await check(["止める"], "", SIZES);
  await button("止める").click();
  await button("カメラへ").click();
  assert.equal(await page.getByLabel("探す", { exact: true }).inputValue(), "書きかけ");
  await button("閉じる").click();
});

test("画面でエラーが起きていない", () => assert.deepEqual(errors, []));
