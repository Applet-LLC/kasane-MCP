# kasane-MCP

日本語 | [English](README.en.md)

Windows 11 向けキーリマップソフト [kasane（かさね）](https://appletllc.com/%e3%82%ad%e3%83%bc%e3%83%aa%e3%83%9e%e3%83%83%e3%83%97%e3%82%bd%e3%83%95%e3%83%88-%e3%81%8b%e3%81%95%e3%81%ad%e3%80%80/) の設定ファイル作成を実施する MCP サーバーです。

作られた設定ファイルを、かさねエディタ上でインポートすると、かさね側の設定に反映できます。

状態: v0.3.1（ドキュメント参照、読み取りツール、設定ファイルの生成）。対応する kasane は **1.04 以上** です。kasane 1.03 では、画面の名前と使える設定が違うので、kasane を更新するか、登録の `kasane-mcp` を `kasane-mcp@0.2.0` に変えてください。

フリー版の kasane でも、すべてのツールを使えます。フリー版では設定が全キーボードで 1 つなので、作ったファイルを適用すると、接続中のすべてのキーボードに同じ設定が入ります。

## 提供するもの

| 種類 | 名前 | 内容 |
|---|---|---|
| ツール | `kasane_list_docs` | マニュアルと CLI チュートリアルのページの一覧（ページ名、題名、節の見出し）。`language` で日本語（`ja`）か英語（`en`）を選ぶ |
| ツール | `kasane_read_doc` | ページの全文（または 1 つの節）を返す。長いページは、続きの位置（`offset`）を返す。エージェントが、検索の抜粋で推測せず、全文を読むためのツール |
| ツール | `kasane_search_docs` | マニュアルと CLI チュートリアルを検索し、節の抜粋とページ名を返す。`language` で日本語か英語を選ぶ |
| ツール | `kasane_status` | 導入状況（KeymapTool、マニュアル、kasane と kasane-MCP のバージョン、キーボード数、ライセンスの状態）と、次にやること |
| ツール | `kasane_mcp_version` | kasane-MCP 自身のバージョン |
| ツール | `kasane_get_license_status` | ライセンスの状態（有効か、前回は有効で確認待ちか、無効か）と、フリー版か。フリー版では、接続中の全キーボードに同じ設定が入る |
| ツール | `kasane_get_priority_status` | 優先キーボードの設定と、各キーボードの状態（止められているか、内蔵か、入力に使われているか） |
| ツール | `kasane_get_output_settings` | 設定ファイルの保存先（既定、環境変数 `KASANE`、`KASANE` への保存の許可の有無） |
| ツール | `kasane_list_devices` | 接続中のキーボードの一覧（UniqId など） |
| ツール | `kasane_get_keymap` | キーボードに今読み込まれているキーマップ（リマップされたキーだけ。`all` で全部） |
| ツール | `kasane_get_layer_state` | 有効なレイヤー、リマップの ON/OFF、かな配列（NICOLA を含む）の判定の ON/OFF |
| ツール | `kasane_get_settings` | 機能の有効/無効、タイミング、チャタリング防止（登録したキーと、捨てた回数）、設定の共有範囲 |
| ツール | `kasane_search_keycodes` | `KC_*` のキーコードを、名前の一部やスキャンコードで探す |
| ツール | `kasane_get_file_format` | 設定ファイル（`*.kasane.json`）の書式の説明と、動く例を返す。ファイルを書く前に呼ぶ |
| ツール | `kasane_validate_keymap` | `*.kasane.json` を、設定に触れずに点検する（キーコード、置き場所ごとに置ける動作、番号の範囲、重複、存在しないレイヤーへの参照、キー置換の効くレイヤー、テキストマクロの文字と長さ、チャタリング防止、かな配列、電源キーの警告。ヘルパー・トレイ・NICOLA・復旧用の設定は点検せず、警告にする） |
| ツール | `kasane_create_keymap_file` | 検証に通った設定を、`*.kasane.json` として新しいファイルに保存する。反映の手順と、どのキーボードに効くかを返す。保存先は `destination` で選べる（`KASANE` は許可が要る） |
| リソース | `kasane-doc://manual/ja/{page}`、`kasane-doc://manual/en/{page}` | マニュアル（日本語、英語）のページ全文。クライアントによっては、エージェントが自分では読めない（人が添付する）ので、エージェントには `kasane_read_doc` を使わせる |
| リソース | `kasane-doc://format/kasane-export` | 設定ファイルの書式の説明と例（`kasane_get_file_format` と同じ） |
| リソース | `kasane-doc://cli-tutorial` | KeymapTool（CLI）のチュートリアル |
| プロンプト | `setup-first-time` / `remap-key` / `recover-lockout` | 初回設定、キーの割り当て、入力できなくなったとき |

## 使い方

Claude Desktop での登録のしかた、キーの入れ替えやキーの列の出力などの頼み方は、[はじめてのガイド](docs/GETTING-STARTED.md)にあります。以下は、要点だけです。

kasane をインストールした Windows で、MCP クライアントに登録します。

```json
{
  "mcpServers": {
    "kasane": { "command": "npx", "args": ["-y", "kasane-mcp"] }
  }
}
```

kasane が入っていない環境（Linux や macOS、クラウド側の AI の VM など）でも、起動できます。使えるのは、キーコードの検索、書式の説明、設定ファイルの検証と作成です。キーボードの読み取りは、kasane が入った Windows でだけ動きます。マニュアルの検索は、公式の Web 版マニュアルの写しを置き、環境変数 `KASANE_HOME` で指せば、動きます。作ったファイルは、その環境の中にできるので、ユーザーが自分のパソコンに持ってきて、エディタで読み込みます。Muse（muse.ai）に、自分の VM へ入れてもらう手順書は、[docs/FOR-MUSE.md](docs/FOR-MUSE.md) です。

（npm への公開前は、リポジトリを clone して `npm install && npm run build` のあと、`node dist/index.js` を指定してください。）

ドキュメントは、次の順に探します。

1. 環境変数 `KASANE_HOME`（`manual\ja`・`manual\en` と `docs\TUTORIAL-CLI.md` があるフォルダ）
2. レジストリの `InstallDir`
3. `C:\Program Files\applet\kasane`

見つからないときも、サーバーは起動します。ツールが、見つからないことを伝えます。

## 設定の反映のしかた

このサーバーは、設定ファイルを作るだけです。キーボードに反映するのは、ユーザー自身です。

1. エージェントに、「CapsLock を左 Ctrl にして」のように頼む。
2. エージェントが `*.kasane.json` を作る（既定の保存先は `ドキュメント\kasane-mcp\`。環境変数 `KASANE_MCP_OUTPUT_DIR` で変えられます）。
3. kasane のエディタで、設定を入れるキーボードを選ぶ。「この設定は「…」と共有しています。」と出たら、「「…」を開く」を押して、メインのキーボードに切り替える。
4. 下の「エクスポート／インポート...」の「インポート」タブで、「形式」の「kasane の設定ファイル...」を選んで「開く」を押し、そのファイルを選ぶ。
5. 読み込み方は、今の設定に足すだけなら「追加」を選ぶ（「置き換え」は、ファイルに無いキーを初期状態に戻します）。「内容確認」で結果を見て、「読み込む」を押す。
6. 「キーボードに適用(ON)」を押す。設定を共有しているキーボード（フリー版では、接続中のすべてのキーボード）にも、同じ設定が入る。「予約されたキーの警告」が出たら、使えなくなる操作の一覧を読み、意図した割り当てなら「それでも適用する」を押す。

### 他のソフトの設定を移すとき

このサーバーには、他のソフトの設定ファイルを変換する機能はありません。のどか、DvorakJ、Kanata、Karabiner-Elements、QMK の `keymap.json` は、kasane のエディタが直接取り込めます（Kanata、Karabiner-Elements、QMK は実験実装です）。「インポート」タブの「形式」で選んでください。

それ以外のソフトの設定は、エージェントに頼めます。設定ファイルを添付するか、中身を貼り付けて、「この設定を kasane 用に作り直して」のように頼むと、エージェントが読んで書き直します。kasane に無い機能は移せません。このサーバーの検証では、元のソフトと同じ動きになるかまでは分からないので、読み込む前に「内容確認」で確かめてください。

作ったファイルは、エディタの読み込みコード（`PortableIO` と `PortableImporter`）に通して、読み込めることを確認しています。保存のときは、上書きせず、出力フォルダの外にも書きません。

## 設定ファイルの保存先

- **既定**は、`ドキュメント\kasane-mcp\` です。環境変数 `KASANE_MCP_OUTPUT_DIR` で、別のフォルダーにできます。
- **kasane の設定フォルダー**（環境変数 `KASANE`）の下の `kasane-mcp\` にも、保存できます。`KASANE` は、プロセスの環境変数から読みます。MCP のクライアントが環境変数を絞って渡さないときは、Windows のレジストリ（ユーザーごと、マシン全体の順）から、読み取りだけで取得します。エディタの読み込みの画面は、設定フォルダーの下の `_imports\kasane` を最初に開くので、2 つ上のフォルダーに戻ると `kasane-mcp` があります。ただし、**ユーザーが許可したときだけ**使えます。MCP の設定の kasane の項目に、`env` を足してください。許可は、エージェントからは変えられません。

  ```json
  "kasane": {
    "command": "npx",
    "args": ["-y", "kasane-mcp"],
    "env": { "KASANE_MCP_ALLOW_KASANE_DIR": "1" }
  }
  ```

  許可すると、エージェントが `kasane_create_keymap_file` の `destination` に `kasane` を指定したときだけ、`KASANE\kasane-mcp\` に保存します。指定しなければ、既定の保存先です。`KASANE` が未設定、絶対パスでない、実在しないフォルダーのときは、保存しません。設定フォルダーを新しく作ることもしません。
- ファイル名は、必ず `kasane-mcp-` で始まります。kasane が自動で読む `kasane-import.json` と `kasane-recovery.kasane.json` には、決して書きません。設定フォルダーの `project.json` などにも、触りません。

## 安全の仕組み

- KeymapTool.exe は、読み取りのコマンド（`--list`、`--get*`）だけを起動します。`--set-*`、`--on`、`--off`、`--apply*` などは、コードの上で許可していません。
- UniqId は16進数の最大8桁だけを受け付けます。それ以外は、起動前に拒否します。
- 管理者権限は要りません。

## キーコード表について

`src/keycodes/data.ts` は、kasane の `KeycodeTable.cpp` から `tools/gen-keycodes.mjs` で生成したものです。kasane のキーコードが増えたら、次のように作り直します（暫定の方法で、将来は kasane のリリースで作る「知識パック」から取得する予定です）。

```
node tools/gen-keycodes.mjs <kasane>\driver\KeymapTool\KeycodeTable.cpp
```

テキストマクロの文字表 `src/keymap/textlayouts.ts` も、kasane の `kasane\Keycodes\TextLayouts` から、`tools/gen-textlayouts.mjs` で生成しています。

```
node tools/gen-textlayouts.mjs <kasane>\kasane\Keycodes\TextLayouts
```

## 開発

```
npm install
npm run build
npm test
```

## ライセンス

Apache License 2.0。

## リリース（メンテナ向け）

タグ（`vX.Y.Z`）の push で、`.github/workflows/release.yml` が npm に公開します。長期有効なトークンは使わず、npm の Trusted Publishing（OIDC）です。最初の公開の前に、`release.yml` の冒頭にある準備（初回の手動公開と、Trusted publisher の登録）が要ります。リポジトリを public にしてから行います。

公開前の点検は `node scripts/check-package.mjs` で行えます（`dist/` が入っていること、テストのフィクスチャや開発用ファイルが入っていないことを確かめます）。
