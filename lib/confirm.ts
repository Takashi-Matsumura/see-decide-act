import { SPEAK_LIMIT, TEXT_LIMIT } from "./limits";
import type { Pending } from "./types";

/** 復唱と実行に同じ値を使うための正規化。切り詰めず、意味が変わりうるものは拒む */
function exact(s: string): string | null {
  const t = s.replace(/[\s　]+/gu, " ").trim();
  return t.length <= TEXT_LIMIT && !/[\p{C}]/u.test(t) ? t : null;
}

/** 声の指示から、承諾を求める内容を作る。そのまま実行できないものは null */
export function buildPending(
  op: Pending["op"], rawText: string, rawAction: string, heard: string,
): Omit<Pending, "id" | "expires"> | null {
  const text = exact(rawText);
  const action = exact(rawAction);
  if (!text || action === null || (op === "addSensor" && !action)) return null;
  const what =
    op === "plan" ? `「${text}」を行います。` : `「${text}」を見つけたら、「${action}」を行います。`;
  const ask = `${what}動かすなら「実行して」と言ってください`;
  return ask.length <= SPEAK_LIMIT ? { op, text, action, heard, ask } : null;
}
