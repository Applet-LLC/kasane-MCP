import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const GROUNDING =
  "答えは、kasane_read_doc で読んだマニュアルの内容に基づけること（kasane_search_docs の抜粋だけで答えない）。ドキュメントに無いこと（ドライバの内部動作など）は推測せず、「ドキュメントには書かれていない」と答えること。";

function user(text: string) {
  return { messages: [{ role: "user" as const, content: { type: "text" as const, text } }] };
}

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "setup-first-time",
    { title: "はじめての設定", description: "インストールから、最初のリマップまでを案内する" },
    () =>
      user(
        [
          "kasane を初めて使うユーザーを、次の順に案内してください。",
          "1. kasane_read_doc で 01-install、03-license、06-calibration を読み、導入の手順を短くまとめる。",
          "2. 緊急解除の方法（kasane_read_doc の 07-emergency）を、設定を変える前に必ず伝える。",
          "3. kasane_status と kasane_get_license_status で、ライセンスの状態を確かめる。フリー版のときは、接続中のすべてのキーボードに同じ設定が入ること（キーボードごとの設定はできないこと）と、設定はメインのキーボード 1 台で作ることを、先に伝える。",
          "4. 最初のリマップを1つ決めてもらい、エディタでの設定手順を案内する。",
          GROUNDING,
        ].join("\n"),
      ),
  );

  server.registerPrompt(
    "remap-key",
    {
      title: "キーを割り当てる",
      description: "やりたいキー割り当てを、エディタでの手順にして案内する",
      argsSchema: { request: z.string().describe("例: CapsLock を左Ctrl にしたい") },
    },
    ({ request }) =>
      user(
        [
          `ユーザーの依頼: ${request}`,
          "次の順に進めてください。",
          "1. kasane_status で、導入状況とライセンスの版を確かめる。",
          "   - フリー版（license.edition が free）は、設定が全キーボードで 1 つだけ。「外付けだけ」「このキーボードだけ」という依頼なら、キーボードごとには分けられないことを伝え、すべてのキーボードに同じ設定が入ってよいかを、先に確かめる。分けるにはサブスクか Pro が要ることは、一度だけ伝え、購入は勧めない。それ以外の機能は、フリー版でも同じように使える。",
          "   - 版が分からないとき（kasane が無い環境など）は、キーボードごとに分けられると決めつけず、フリー版なら全キーボードに入ることを添える。",
          "   - 他のソフトの設定ファイルを移す依頼なら、先に kasane_get_file_format の「他のソフトの設定をもとにするとき」を読み、その進め方に従う（エディタのインポートで取り込める形式なら、それを勧める）。",
          "2. kasane_list_devices と kasane_get_keymap で、今の割り当てを確かめる。フリー版では、どのキーボードで見ても、設定は共通。",
          "3. 使うキーコードは、書く前に kasane_search_keycodes で確かめる。マクロやコンボなどの書き方は、kasane_read_doc で、該当するページ（08-key-assign、09-advanced、12-recipes）を全文読んで確かめる。",
          "4. 設定ファイルの書式は、推測せず kasane_get_file_format で確かめる（必須の項目と、動く例が返る）。",
          "5. 設定を *.kasane.json にして、kasane_validate_keymap で点検し、通ったら kasane_create_keymap_file で保存する。",
          "6. 結果の stepsForUser、sharing、sharingWarnings、ifLockedOut を、ユーザーにそのまま伝える。",
          "設定の書き込みは、この MCP からは行えません。ファイルを作るだけで、ユーザーがエディタで読み込んで適用します。",
          "電源系のキー（スリープ、電源）を割り当てる場合は、その危険を先に伝えてください。",
          GROUNDING,
        ].join("\n"),
      ),
  );

  server.registerPrompt(
    "recover-lockout",
    { title: "入力できなくなったとき", description: "緊急解除の手順を案内する" },
    () =>
      user(
        [
          "キーボードから入力できなくなったユーザーを助けてください。",
          "kasane_read_doc で 07-emergency を読み、緊急解除の手順（既定は左右の Ctrl と左右の Shift を3秒同時に押す）を最初に伝える。",
          "そのあと、原因になった設定を、エディタで直す手順を案内する。",
          GROUNDING,
        ].join("\n"),
      ),
  );
}
