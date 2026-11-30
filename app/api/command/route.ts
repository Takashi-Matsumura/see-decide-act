import { requirePaired } from "@/lib/server/auth";
import { readJson } from "@/lib/server/body";
import { runCommand } from "@/lib/server/commands";

export async function POST(req: Request) {
  const denied = requirePaired(req);
  if (denied) return denied;
  const failed = runCommand((await readJson(req)) ?? {});
  return failed
    ? Response.json({ error: failed.error }, { status: failed.status })
    : Response.json({ ok: true });
}
