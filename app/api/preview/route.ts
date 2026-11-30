import { requirePaired } from "@/lib/server/auth";
import { readJpeg } from "@/lib/server/body";
import { emit } from "@/lib/server/hub";

export async function POST(req: Request) {
  const denied = requirePaired(req);
  if (denied) return denied;
  const frame = await readJpeg(req);
  if (!frame) return Response.json({ error: "bad image" }, { status: 400 });
  emit({ type: "preview", frame });
  return new Response(null, { status: 204 });
}
