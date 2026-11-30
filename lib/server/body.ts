import "server-only";

/** Content-Length を信用せず、実際に読んだ量で上限をかける */
export async function readBody(req: Request, limit: number): Promise<Buffer | null> {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function readJson(req: Request, limit = 4096): Promise<Record<string, unknown> | null> {
  try {
    const body = await readBody(req, limit);
    const v: unknown = body && JSON.parse(body.toString("utf8"));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function readJpeg(req: Request): Promise<string | null> {
  const body = await readBody(req, 1_000_000);
  if (!body || body.length < 4 || body[0] !== 0xff || body[1] !== 0xd8) return null;
  return `data:image/jpeg;base64,${body.toString("base64")}`;
}
