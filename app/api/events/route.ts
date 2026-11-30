import { requirePaired } from "@/lib/server/auth";
import { hub } from "@/lib/server/hub";
import type { HubEvent } from "@/lib/types";

export async function GET(req: Request) {
  const denied = requirePaired(req);
  if (denied) return denied;

  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const push = (e: HubEvent) => {
        // 受信が遅い端末には映像を間引く。溜め続けるとメモリを食う
        if (e.type === "preview" && (controller.desiredSize ?? 0) <= 0) return;
        try {
          controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          stop();
        }
      };
      const ping = setInterval(() => {
        try {
          controller.enqueue(enc.encode(": ping\n\n"));
        } catch {
          stop();
        }
      }, 15_000);
      stop = () => {
        clearInterval(ping);
        hub.listeners.delete(push);
      };
      hub.listeners.add(push);
      push({ type: "state", state: hub.state, now: Date.now() });
      req.signal.addEventListener("abort", () => {
        stop();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      stop();
    },
  }, { highWaterMark: 8 });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-store, no-transform",
    },
  });
}
