import type { HubState, Result } from "./types";

export type Phase = "see" | "confirm" | "think" | "act" | "result";

/** iPhone の画面が今どの状態か。動いているものがある間は stoppable が必ず真になる */
export function phaseOf(
  state: Pick<HubState, "pending" | "task" | "queue">, shown: Result | null, step: number, halted: boolean,
): { phase: Phase; stoppable: boolean } {
  const acting = !!shown && step < shown.steps.length && !halted;
  const waiting = !!state.task || state.queue.length > 0;
  const stoppable = acting || waiting;
  if (state.pending) return { phase: "confirm", stoppable };
  if (acting) return { phase: "act", stoppable };
  if (waiting) return { phase: "think", stoppable };
  return { phase: shown ? "result" : "see", stoppable };
}
