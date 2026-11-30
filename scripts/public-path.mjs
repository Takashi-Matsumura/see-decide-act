/** LAN に出すパスの許可リスト。増やすときは tests/public-path.test.mjs も更新する */
const PUBLIC =
  /^\/(?:|eye|favicon\.ico|api\/(?:pair|events|look|preview|command|speak|voice)|_next\/static\/(?:[\w~-][\w.~-]*\/)*[\w~-][\w.~-]*)$/;

/** @param {string | undefined} url リクエスト行そのまま（正規化していないもの） */
export function isPublicPath(url) {
  return PUBLIC.test((url ?? "").split("?", 1)[0]);
}
