import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyNote, type Edition } from "./edition.js";
import { validateKeymap, type Issue, type ValidationResult } from "./validate.js";

export function defaultOutputDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.KASANE_MCP_OUTPUT_DIR || path.join(os.homedir(), "Documents", "kasane-mcp");
}

/** ファイル名に使える文字だけを残す。区切り文字（\ / :）や拡張子は含められない。 */
export function safeStem(name: string | undefined): string {
  const s = (name ?? "").normalize("NFC").replace(/\.kasane\.json$/i, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return s;
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export type CreateResult =
  | { ok: true; path: string; validation: ValidationResult }
  | { ok: false; reason: "invalid"; validation: ValidationResult }
  | { ok: false; reason: "io"; message: string; validation: ValidationResult };

/**
 * 検証に通った設定を、出力フォルダに新しいファイルとして保存する。
 * 上書きはしない（同名があれば、連番をつける）。フォルダの外には書かない。
 */
export function createKeymapFile(keymap: unknown, opts: { name?: string; dir?: string; now?: Date } = {}): CreateResult {
  const parsed = typeof keymap === "string" ? safeParse(keymap) : keymap;
  const validation = validateKeymap(parsed ?? keymap);
  if (!validation.ok) return { ok: false, reason: "invalid", validation };

  const dir = path.resolve(opts.dir ?? defaultOutputDir());
  const stem = [stamp(opts.now ?? new Date()), safeStem(opts.name)].filter(Boolean).join("-");
  const text = JSON.stringify(parsed, null, 2) + "\n";
  try {
    mkdirSync(dir, { recursive: true });
    for (let n = 0; n < 100; n++) {
      const file = path.join(dir, `kasane-mcp-${stem}${n ? `-${n + 1}` : ""}.kasane.json`);
      if (path.dirname(file) !== dir) throw new Error("出力フォルダの外には書けません");
      try {
        writeFileSync(file, text, { encoding: "utf8", flag: "wx" });
        return { ok: true, path: file, validation };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
    }
    throw new Error("同じ名前のファイルが多すぎます");
  } catch (e) {
    return { ok: false, reason: "io", message: (e as Error).message, validation };
  }
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

export type { Issue };

/** 保存したあとに、ユーザーがエディタでやる手順（kasane 1.04 の画面。マニュアル 13-settings の「メインのキーボード」と 14-import-export に沿う）。 */
export function importSteps(file: string, opts: { edition?: Edition; scope?: string } = {}): string[] {
  const scope = (opts.scope ?? "Keyboard").toLowerCase();
  const steps = [
    "エディタを開き、設定を入れるキーボードを選ぶ。「この設定は「…」と共有しています。」と出たら、「「…」を開く」を押して、メインのキーボードに切り替える（メイン以外では、インポートも適用もできない）。画面の上に「閲覧専用モードです。キーボードに適用するには、管理者として再起動してください」と出ているときは、「管理者として再起動」を押す（管理者として実行していないと、キーボードに適用できない）。",
    "（念のため）エディタの下の「エクスポート／インポート...」の「エクスポート」タブで、今の設定を書き出して、バックアップを取っておく。",
    `「インポート」タブで、「形式」の「kasane の設定ファイル...」を選んで「開く」を押し、次のファイルを選ぶ: ${file}`,
  ];
  const mode =
    "「読み込む項目」を確かめ、読み込み方を選ぶ。今の設定に、この変更だけを足すときは「追加」（ほかのキーは、今のまま残る）。「置き換え」は、選んだ項目を、このファイルの内容で作り直す（ファイルに無いキーは、初期状態に戻る）ので、設定全体を入れ替えるときだけ使う。";
  if (scope === "layer") steps.push("「行き先」で、新しいレイヤーとして追加するか、どのレイヤーを上書きするかを選ぶ。");
  else steps.push(mode);
  if (scope === "all") steps.push("ファイルの中の設定を、どのキーボードに読み込むかを確かめて、「読み込む」を押す（全体一括のファイルでは、「内容確認」は使えない）。");
  else steps.push("「内容確認」を押して、結果を確かめる。問題がなければ「読み込む」を押す。");
  steps.push(`最後に「キーボードに適用(ON)」を押す。ここで初めて、キーボードの動きが変わる。${applyNote(opts.edition ?? "unknown")}「予約されたキーの警告」が出たら、Windows の予約された操作（ナレーターのキーになる Caps Lock、Ctrl+Alt+Del など）が使えなくなる、という知らせ。Caps Lock を入れ替える設定でも出る。一覧を読み、意図した割り当てなら「それでも適用する」、そうでなければ「戻る」（既定）を押す。`);
  return steps;
}

export const EMERGENCY_NOTE =
  "適用後にキーボードから入力できなくなったときは、左右の Ctrl と左右の Shift（既定の組み合わせ）を3秒同時に押し続けると、リマップが OFF になる。";
