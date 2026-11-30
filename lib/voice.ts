/** 声の指示の、AI を使わない部分。ブラウザとサーバの両方から使う */
export const RATE = 16_000;
export const MAX_SECONDS = 8;
const HEADER = 44;

/** 16kHz・モノラル・16bit の WAV を組み立てる */
export function encodeWav(pcm: Int16Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(HEADER + pcm.length * 2);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(HEADER + i * 2, pcm[i], true);
  return out;
}

/** encodeWav が作る形だけを受け付ける。ヘッダの解釈が食い違う余地を残さない */
export function decodeWav(bytes: Uint8Array): Int16Array | null {
  const size = bytes.length - HEADER;
  if (size <= 0 || size % 2 || size > RATE * 2 * (MAX_SECONDS + 1)) return null;
  const pcm = new Int16Array(size / 2);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < pcm.length; i++) pcm[i] = v.getInt16(HEADER + i * 2, true);
  const expected = encodeWav(pcm);
  for (let i = 0; i < HEADER; i++) if (bytes[i] !== expected[i]) return null;
  return pcm;
}

/** 無音を認識させると、whisper は無関係な定型文を作り出す。声がありそうな音量かを先に見る */
export function hasVoice(pcm: Int16Array) {
  const frame = RATE / 50;
  let loud = 0;
  for (let i = 0; i + frame <= pcm.length; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j++) sum += pcm[j] * pcm[j];
    if (Math.sqrt(sum / frame) > 300) loud++;
  }
  return loud >= 8; // 合計 0.16 秒以上
}

const trim = (s: string) => s.trim().replace(/[\s。、！!？?.]+$/u, "");

// 停止は取りこぼすほうが危ないため、前置き・繰り返し・よくある聞き違え（泊めて、ストック）も受け付ける
const LEAD =
  /^(?:ちょっと|ちょい|もう|はい|あの|えっと|ええと|えー|ねえ|おい|早く|はやく|今すぐ|すぐに?|いったん|一旦|ロボット|アーム|動き|動作|それ|これ|全部|[をはのも])+/u;
/** 停止の言葉。完全一致の判定と、長い発話に含まれるかの判定で、必ず同じものを使う */
const STOP_WORD =
  "(?:(?:[止停泊留]|と)め(?:て|ろ)?|(?:[止停留]|と)ま(?:って|れ)|(?:や|辞)め(?:て|ろ)?|ストッ[プク](?:して|しろ)?|停止(?:して|しろ)?|中止(?:して)?|中断(?:して)?|キャンセル(?:して)?|待って|まって)";
const STOPS = new RegExp(`^(?:${STOP_WORD}(?:くれ|ください|下さい|よ|ね|ってば|お願い(?:します)?)*)+$`, "u");
const ANY_STOP = new RegExp(STOP_WORD, "u");

const bare = (s: string) => s.replace(/[\s。、，．！!？?.…ー〜~]/gu, "");

/** 停止は AI の解釈を待たない */
export const isStop = (s: string) =>
  STOPS.test(bare(s).replace(LEAD, "").replace(/(?<=[てれプク])(?:もう|ちょっと|早く|はやく)/gu, ""));

/** 長すぎて解釈しない発話に、停止らしい言葉があるか。誤って止まるほうが、止まらないより安全 */
export const hintsStop = (s: string) => ANY_STOP.test(bare(s));

/**
 * 動き出す合図。whisper は雑音の多くを「はい」と聞くため、「はい」だけでは承諾にしない
 * （停止とは逆に、迷ったら動かない）
 */
export const isYes = (s: string) =>
  /^(?:はい)?(?:実行(?:して|します)(?:ください|下さい)?)+$/u.test(bare(s));

export const isNo = (s: string) =>
  /^(?:(?:いいえ|いえ|いや|違う|違います|ちがう|ちがいます|だめ|ダメ|駄目|やらないで|しないで|取り消し(?:て)?|取消|なし|です|ください|下さい))+$/u.test(bare(s));

/** 承諾とも断りとも取れる返事。聞き返す */
export const isUnclear = (s: string) =>
  /^(?:実行|はい|うん|ええ|オッケー?|オケ|OK|ok|お願い(?:します)?|どうぞ|やって|ん|あい|いいです|いいよ|いい|良いです|良い|よいです|よい|大丈夫|大丈夫です|結構です|けっこうです|別に|たぶん|多分)+$/u.test(bare(s));

/** 「教えて」など、知らせるだけの言葉は行動ではない */
export const cleanAction = (s: string) =>
  /^(?:私に|わたしに|声で|すぐに?)*(?:教え|おしえ|知らせ|しらせ|通知し|報告し|呼ん)(?:て|で)?(?:ください|下さい|ほしい|欲しい)?$/u.test(trim(s))
    ? ""
    : trim(s);
