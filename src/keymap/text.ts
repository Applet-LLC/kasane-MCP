import { checkToken } from "../keycodes/index.js";
import { TEXT_LAYOUTS } from "./textlayouts.js";

/** 1 つのマクロ・かな配列の出力で送れる手順の上限（押す・離すで 1 つずつ数える）。 */
export const MAX_STEPS = 64;

/** 出力の 1 区切り。token があれば {KC_…} のキー、無ければ文字列。 */
export interface Piece {
  text: string;
  token?: string;
  steps?: number;
  baseKeys?: string[];
}

/** 文字に混ぜた {KC_ENTER} や {LCTL(KC_V)} を分ける（kasane の KanaOutput.Split と同じ。キーとして読めない「{」は、文字のまま）。 */
export function splitText(text: string): Piece[] {
  const pieces: Piece[] = [];
  let buf = "";
  for (let i = 0; i < text.length; i++) {
    const close = text[i] === "{" ? text.indexOf("}", i + 1) : -1;
    if (close >= 0) {
      const token = text.slice(i + 1, close).trim();
      const r = checkToken(token);
      if (r.ok && (r.kind === "key" || r.kind === "modded")) {
        if (buf) pieces.push({ text: buf });
        buf = "";
        pieces.push({ text: text.slice(i, close + 1), token, steps: r.steps, baseKeys: r.baseKeys });
        i = close;
        continue;
      }
    }
    buf += text[i];
  }
  if (buf) pieces.push({ text: buf });
  return pieces;
}

export type BuiltinLayout = keyof typeof TEXT_LAYOUTS;

/** 全角の英数字と記号を、半角にする（kasane の DvorakJOutput.ToAscii と同じ）。 */
function toAscii(ch: string): string {
  const c = ch.charCodeAt(0);
  if (c >= 0xff01 && c <= 0xff5e) return String.fromCharCode(c - 0xfee0);
  return { "￥": "\\", "’": "'", "”": '"' }[ch] ?? ch;
}

function charSteps(ch: string, layout: BuiltinLayout): number | null {
  if (ch === "\n" || ch === "\t") return 2;
  const table = TEXT_LAYOUTS[layout];
  const get = (c: string) => (Object.hasOwn(table, c) ? table[c] : undefined);
  const v = get(ch) ?? (ch.length === 1 ? get(toAscii(ch)) : undefined);
  if (v === undefined) return null;
  return (typeof v === "string" ? [v] : v).reduce((n, t) => n + (checkToken(t).steps ?? 0), 0);
}

export interface TextResult {
  /** 打てない文字（重複は除く）。 */
  bad: string[];
  steps: number;
}

/** テキストマクロの文字列を、組み込みの配列でキーにしたときの手順の数と、打てない文字。 */
export function measureText(text: string, layout: BuiltinLayout): TextResult {
  const bad = new Set<string>();
  let steps = 0;
  for (const p of splitText(text)) {
    if (p.token !== undefined) {
      steps += p.steps ?? 0;
      continue;
    }
    for (const ch of p.text.replace(/\r\n?/g, "\n")) {
      const n = charSteps(ch, layout);
      if (n === null) bad.add(ch);
      else steps += n;
    }
  }
  return { bad: [...bad], steps };
}
