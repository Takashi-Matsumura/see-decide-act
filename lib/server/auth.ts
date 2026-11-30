import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE = "eye_session";
const WINDOW_MS = 60_000;
const MAX_FAILURES = 10;
/** 接続元を変えながらの総当たりに対する全体の上限（Mac 自身は対象外） */
const MAX_LAN_FAILURES = 100;
const LOCAL = "local";

type AuthStore = { token: string; failures: { from: string; at: number }[] };
const g = globalThis as typeof globalThis & { __eyeAuth?: AuthStore };
const store = (): AuthStore =>
  (g.__eyeAuth ??= { token: randomBytes(32).toString("hex"), failures: [] });

const same = (a: string, b: string) =>
  timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );

/** コードが未設定（npm run eye 以外での起動）のときは誰も通さない */
export function checkCode(req: Request, code: string): "ok" | "bad" | "locked" {
  // プロキシを通らない接続は Mac 自身（Next.js は 127.0.0.1 でのみ待ち受ける）
  const from = req.headers.get("x-eye-client") ?? LOCAL;
  const expected = process.env.EYE_PAIRING_CODE;
  const s = store();
  const now = Date.now();
  s.failures = s.failures.filter((f) => now - f.at < WINDOW_MS);
  const mine = s.failures.filter((f) => f.from === from).length;
  const lan = s.failures.filter((f) => f.from !== LOCAL).length;
  if (mine >= MAX_FAILURES || (from !== LOCAL && lan >= MAX_LAN_FAILURES)) return "locked";
  if (expected && same(code.trim().toUpperCase(), expected)) return "ok";
  s.failures.push({ from, at: now });
  return "bad";
}

export function sessionCookie(req: Request) {
  const secure = req.headers.get("x-forwarded-proto") === "https" ? "; Secure" : "";
  return `${COOKIE}=${store().token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}`;
}

export function isPaired(req: Request) {
  const cookie = (req.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`));
  return !!cookie && same(cookie.slice(COOKIE.length + 1), store().token);
}

export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

/** 全 API の認可ゲート。通してよいときは null を返す */
export function requirePaired(req: Request): Response | null {
  if (!isPaired(req)) return Response.json({ error: "unpaired" }, { status: 401 });
  if (req.method !== "GET" && !sameOrigin(req))
    return Response.json({ error: "bad origin" }, { status: 403 });
  return null;
}
