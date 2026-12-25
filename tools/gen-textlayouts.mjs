// kasane の kasane/Keycodes/TextLayouts/{jis,us}.json（テキストマクロの「文字 → キー」の表）から、
// src/keymap/textlayouts.ts を作る開発用スクリプト。kasane のソースは、この生成のときだけ読む。
//
// 使い方: node tools/gen-textlayouts.mjs <TextLayouts フォルダのパス>
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node tools/gen-textlayouts.mjs <kasane/Keycodes/TextLayouts>");
  process.exit(2);
}
const read = (id) => {
  const j = JSON.parse(readFileSync(path.join(dir, `${id}.json`), "utf8"));
  if (j.Id !== id) throw new Error(`${id}.json の Id が ${j.Id} です`);
  const n = Object.keys(j.Chars).length;
  if (n < 90) throw new Error(`${id}: 取り出せた文字が少なすぎます: ${n}`);
  return j.Chars;
};
const body = ["jis", "us"].map((id) => `  ${id}: ${JSON.stringify(read(id), null, 2).replace(/\n/g, "\n  ")},`).join("\n");
const out = `// 自動生成: tools/gen-textlayouts.mjs（kasane の Keycodes/TextLayouts から）。手で編集しない。
// テキストマクロの出力配列ごとの、文字 → キー。値が配列なら、そのキーを順に打つ。
export const TEXT_LAYOUTS: Readonly<Record<"jis" | "us", Readonly<Record<string, string | readonly string[]>>>> = {
${body}
};
`;
const dest = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "keymap", "textlayouts.ts");
writeFileSync(dest, out);
console.log(`${dest} に書きました`);
