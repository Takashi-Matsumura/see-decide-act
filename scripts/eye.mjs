// Next.js は 127.0.0.1 だけで待ち受け、この HTTPS プロキシだけを LAN に公開する。
// iPhone の Safari は HTTPS でないとカメラを使えないため。
import { spawn, execFileSync } from "node:child_process";
import { randomInt, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { isPublicPath } from "./public-path.mjs";

const PORT = Number(process.env.EYE_PORT ?? 3000);
const TLS_PORT = Number(process.env.EYE_TLS_PORT ?? 3443);
const ip = process.env.EYE_HOST ?? execIp();
function execIp() {
  const nets = os.networkInterfaces();
  const order = ["en0", ...Object.keys(nets).filter((n) => /^en\d/.test(n))];
  for (const n of order)
    for (const a of nets[n] ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  console.error("LAN の IPv4 アドレスが見つかりません。Wi-Fi を確認してください。");
  process.exit(1);
}

// 使用中のポートがあれば、ビルドで稼働中のサーバの .next を壊す前に止まる
const inUse = (port, host) =>
  new Promise((done) => {
    const probe = net.createServer();
    probe.once("error", () => done(true));
    probe.listen(port, host, () => probe.close(() => done(false)));
  });
for (const [port, host] of [[PORT, "127.0.0.1"], [TLS_PORT, ip]]) {
  if (await inUse(port, host)) {
    console.error(`ポート ${port} は使用中です。起動済みの See Decide Act がないか確認してください。`);
    process.exit(1);
  }
}

mkdirSync(".eye", { recursive: true, mode: 0o700 });
const [key, cert] = [".eye/key.pem", ".eye/cert.pem"];
const usable = () => {
  if (!existsSync(key) || !existsSync(cert)) return false;
  const c = new X509Certificate(readFileSync(cert));
  return !!c.checkIP(ip) && new Date(c.validTo) > new Date();
};
if (!usable()) {
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
    "-keyout", key, "-out", cert, "-days", "90", "-subj", "/CN=see-decide-act",
    "-addext", `subjectAltName=IP:${ip}`, "-addext", "extendedKeyUsage=serverAuth",
    "-addext", "basicConstraints=critical,CA:FALSE",
  ], { stdio: ["ignore", "ignore", "pipe"] });
}

const ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const code = Array.from({ length: 8 }, () => ABC[randomInt(ABC.length)]).join("");

const proxy = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) });
const forward = (req) => ({
  // 本文を読み残した接続を使い回すと次の通信が固まるため、毎回つなぎ直す
  agent: false,
  host: "127.0.0.1", port: PORT, method: req.method, path: req.url,
  headers: {
    ...req.headers,
    "x-forwarded-proto": "https",
    "x-forwarded-for": req.socket.remoteAddress ?? "",
    // 端末が同名のヘッダを送っても、必ず実際の接続元で上書きする
    "x-eye-client": req.socket.remoteAddress ?? "unknown",
  },
});
// LAN に出すのは iPhone が使うものだけ。WebSocket も中継しない
proxy.on("request", (req, res) => {
  if (!isPublicPath(req.url)) {
    res.writeHead(404, { Connection: "close" });
    res.end();
    return;
  }
  const up = http.request(forward(req), (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  // 端末が切断したら上流も閉じる（SSE の購読を残さない）
  res.on("close", () => up.destroy());
  req.pipe(up);
});
proxy.on("error", (e) => {
  console.error(`HTTPS プロキシを起動できません: ${e.message}`);
  stop(1);
});

// 開発サーバには認証のない MCP やデバッガ接続の口があるため、本番ビルドで動かす
const NEXT = "node_modules/next/dist/bin/next";
try {
  execFileSync(process.execPath, [NEXT, "build"], { stdio: "inherit" });
} catch {
  console.error("ビルドに失敗しました。");
  process.exit(1);
}
// 声の指示に使う whisper.cpp。モデルが無ければ、声の指示だけを使えなくする
const STT_PORT = 8085;
const model =
  process.env.EYE_WHISPER_MODEL ??
  path.join(os.homedir(), ".local/share/whisper-models/ggml-large-v3-turbo-q5_0.bin");
let sttUrl = process.env.EYE_STT_URL ?? "";
let whisper = null;
if (!sttUrl && existsSync(model)) {
  if (await inUse(STT_PORT, "127.0.0.1")) {
    console.error(`ポート ${STT_PORT} は使用中のため、声の指示は使えません。`);
  } else {
    sttUrl = `http://127.0.0.1:${STT_PORT}`;
    // 認識した言葉が標準出力に出るため、ログに残さない
    whisper = spawn(
      "whisper-server",
      ["-m", model, "--host", "127.0.0.1", "--port", String(STT_PORT), "-l", "ja", "-nt"],
      { stdio: "ignore" },
    );
    whisper.on("error", () => console.error("whisper-server を起動できません。声の指示は使えません。"));
    whisper.on("exit", (c) => c && console.error("whisper-server が停止しました。声の指示は使えません。"));
  }
}
const next = spawn(
  process.execPath,
  [NEXT, "start", "-H", "127.0.0.1", "-p", String(PORT)],
  { stdio: "inherit", env: { ...process.env, EYE_PAIRING_CODE: code, EYE_STT_URL: sttUrl } },
);
// 判断の途中で Mac がアイドルスリープすると応答が数分止まるため、起動中だけ防ぐ
if (process.platform === "darwin")
  spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" }).on("error", () => {});

function stop(status) {
  whisper?.kill("SIGTERM");
  next.kill("SIGTERM");
  process.exit(status);
}
next.on("exit", (c) => stop(c ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

proxy.listen(TLS_PORT, ip, () => {
  console.log(`
  iPhone（眼）  https://${ip}:${TLS_PORT}/eye
  Mac（脳）     http://127.0.0.1:${PORT}/console
  ペアリングコード  ${code}
  声の指示      ${sttUrl ? "使えます" : "使えません（whisper.cpp のモデルがありません）"}
`);
});
