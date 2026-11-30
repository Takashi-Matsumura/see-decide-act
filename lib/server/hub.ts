import "server-only";
import type { HubEvent, HubState } from "@/lib/types";

type Hub = { state: HubState; /** 止めた回数。判断の途中で止められたかを見分ける */ stops: number; listeners: Set<(e: HubEvent) => void> };

// Route Handler ごとにモジュールが分かれても状態を共有するため globalThis に置く
const g = globalThis as typeof globalThis & { __eyeHub?: Hub };
export const hub: Hub = (g.__eyeHub ??= {
  state: { sensors: [], task: null, queue: [], busy: false, pending: null },
  stops: 0,
  listeners: new Set(),
});

export function emit(e: HubEvent) {
  for (const l of hub.listeners) l(e);
}
export const emitState = () => emit({ type: "state", state: hub.state, now: Date.now() });
