import { checkCode, isPaired, sameOrigin, sessionCookie } from "@/lib/server/auth";
import { readJson } from "@/lib/server/body";

export async function GET(req: Request) {
  return Response.json({ paired: isPaired(req) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "bad origin" }, { status: 403 });
  const body = await readJson(req, 256);
  const verdict = checkCode(req, typeof body?.code === "string" ? body.code : "");
  if (verdict === "locked")
    return Response.json({ error: "試行回数が多すぎます。1分待ってください" }, { status: 429 });
  if (verdict === "bad") return Response.json({ error: "コードが違います" }, { status: 401 });
  return Response.json({ paired: true }, { headers: { "Set-Cookie": sessionCookie(req) } });
}
