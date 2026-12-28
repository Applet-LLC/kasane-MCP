import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DocsIndex } from "./docs/index.js";
import { KeymapTool, KeymapToolError, type KeymapEntry } from "./adapters/keymaptool.js";
import { nameForScanCode, scanCodeHex, searchKeycodes } from "./keycodes/index.js";
import { validateKeymap } from "./keymap/validate.js";
import { renderFormat } from "./keymap/format.js";

const FORMAT_URI = "kasane-doc://format/kasane-export";
import { FREE_NOTE, editionOf, readEdition, readSharing, sharingNote, sharingWarnings } from "./keymap/edition.js";
import { EMERGENCY_NOTE, createKeymapFile, importSteps } from "./keymap/write.js";
import { ALLOW_ENV, outputSettings, resolveDestination } from "./keymap/output.js";
import { OTHER_SOFTWARE_HINT } from "./keymap/othersoftware.js";
import { NAME, VERSION } from "./version.js";

type Content = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const json = (value: unknown): Content => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const failure = (text: string): Content => ({ isError: true, content: [{ type: "text", text }] });

const OLD_DRIVER = "ドライバが、このコマンドに答えませんでした。kasane 1.04 より古いドライバかもしれません（この版の kasane-MCP は、kasane 1.04 以上に対応しています）。kasane を更新して、再起動してください。";

async function guard(fn: () => Promise<Content>): Promise<Content> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof KeymapToolError) return failure(e.message);
    throw e;
  }
}

const RO = { readOnlyHint: true, openWorldHint: false } as const;
const uniqId = z.string().regex(/^[0-9A-Fa-f]{1,8}$/).describe("kasane_list_devices で得た UniqId（16進数。例: 55F70000）");

/** kasane のバージョンを、マニュアルの先頭行（「かさね1.04 2026-12-07」、英語版は「kasane 1.04 …」）から読む。 */
export function kasaneVersion(docs: DocsIndex): string | null {
  const html = docs.manualHeader();
  return html ? (/(?:かさね|kasane)\s*([0-9]+(?:\.[0-9]+)+)/.exec(html)?.[1] ?? null) : null;
}

function describeEntry(e: KeymapEntry) {
  const src = parseInt(e.source, 16);
  return {
    key: nameForScanCode(src) ?? scanCodeHex(src),
    scanCode: scanCodeHex(src),
    layers: e.layers.map((l) => ({ layer: l.layer, action: describeAction(l.type, l.param1, l.param2) })),
  };
}

export function describeAction(type: string, p1: number, p2: string): string {
  const sc = parseInt(p2, 16);
  const key = nameForScanCode(sc) ?? scanCodeHex(sc);
  switch (type) {
    case "none": return "KC_NO";
    case "transparent": return "KC_TRNS";
    case "key": return key;
    case "MO": case "TG": case "DF": case "OSL": case "TO": case "TT": return `${type}(${p1})`;
    case "MACRO": case "TAPDANCE": return `${type}(${p1})`;
    case "LT": return `LT(${p1}, ${key})`;
    case "HLP": return `HLP(${sc})`;
    // 第 2 引数は、マークの間だけ有効なレイヤー + 1（0 = なし）。
    case "MARK": return `MARK(${["on", "off", "toggle"][p1] ?? p1}${sc > 0 ? `, ${sc - 1}` : ""})`;
    default: return `${type}(param1=${p1}, param2=${p2})`;
  }
}

export function registerTools(server: McpServer, docs: DocsIndex, tool: KeymapTool): void {
  server.registerTool(
    "kasane_status",
    {
      title: "kasane の状態",
      description:
        "kasane の導入状況を調べる。KeymapTool とドキュメントの有無、バージョン、接続中のキーボード数、ライセンスの状態（有効か、フリー版か）を返し、次にやることを示す。導入やトラブルの相談では、最初にこれを呼ぶ。読み取り専用。",
      inputSchema: {},
      annotations: RO,
    },
    async () => {
      const next: string[] = [];
      const status: Record<string, unknown> = {
        kasaneHome: docs.location.home,
        docsFound: docs.pages.length > 0,
        keymapToolFound: tool.exe !== null,
        keymapToolPath: tool.exe,
        kasaneVersion: kasaneVersion(docs),
        kasaneMcpVersion: VERSION,
        kasaneDataDir: outputSettings().kasaneDataDir,
        outputDir: outputSettings().defaultDir,
      };
      if (!tool.exe) next.push("kasane をインストールするか、環境変数 KASANE_HOME にインストール先を設定してください。");
      else {
        try {
          const list = await tool.list();
          status.deviceCount = list.deviceCount;
          status.devices = list.devices.length;
          let licenseInvalid = false;
          try {
            const lic = await tool.licenseStatus();
            status.license = { state: lic.state, edition: lic.edition, globalOnly: lic.globalOnly };
            licenseInvalid = lic.state === "invalid";
            if (lic.state === "invalid") next.push("ライセンスが有効ではありません。License Manager でライセンスキーを入力してください（kasane_read_doc の 03-license）。有効でないあいだは、キーボードが一覧に出ません。");
            else if (lic.state === "provisional") next.push("ライセンスは、前回は有効でした。起動してから、まだ確かめていません。しばらくしてから、もう一度確かめてください。");
            if (editionOf(lic) === "free") {
              status.licenseNote = FREE_NOTE;
              const off = lic.keyboards.filter((k) => k.remapped === false).map((k) => k.uniqId);
              if (off.length) next.push(`フリー版の共通の設定が、まだ効いていないキーボードがあります（${off.join("、")}）。エディタでメインのキーボードを選び、「キーボードに適用(ON)」を押し直すと、すべてのキーボードに同じ設定が入ります。`);
            }
          } catch {
            status.license = null;
            status.licenseNote = "ライセンスの状態を読めませんでした。kasane 1.04 より古いドライバかもしれません。";
          }
          if (list.deviceCount === 0 && !licenseInvalid) next.push(list.emptyHint ?? "キーボードが 0 台です。ドライバの導入と、再起動を確認してください（kasane_read_doc の 01-install）。");
        } catch (e) {
          status.keymapToolError = (e as Error).message;
          next.push("KeymapTool がデバイス一覧を返しませんでした。ドライバの導入と、再起動の保留を確認してください。");
        }
      }
      if (docs.pages.length === 0) next.push("マニュアルが見つかりません。");
      status.next = next.length ? next : ["特に問題は見つかりませんでした。"];
      return json(status);
    },
  );

  server.registerTool(
    "kasane_list_devices",
    {
      title: "キーボードの一覧",
      description: "ドライバが認識している、接続中のキーボードを一覧にする（UniqId、リマップが有効か、レイヤーの状態、HardwareId）。他の kasane_get_* ツールに渡す UniqId は、ここから得る。何台か並んでいても、別々に設定できるとは限らない（フリー版では、設定は全キーボードで共通。結果の sharing に出る）。読み取り専用。",
      inputSchema: {},
      annotations: RO,
    },
    () => guard(async () => {
      const [list, edition] = await Promise.all([tool.list(), readEdition(tool)]);
      return json(edition === "free" ? { ...list, sharing: FREE_NOTE } : list);
    }),
  );

  server.registerTool(
    "kasane_get_license_status",
    {
      title: "ライセンスの状態",
      description:
        "ドライバが見ているライセンスの状態を返す: state（valid、provisional=前回は有効で起動後はまだ確かめていない、invalid）、edition（free＝フリー版、unrestricted＝サブスク・Pro・評価版のどれか。ドライバは、この 3 つを区別しない）、フリー版のときは、キーボードごとに設定が効くか。フリー版は、接続中のすべてのキーボードに同じ設定が入り、キーボードごとの設定はできない。invalid のあいだは、キーボードが kasane_list_devices に出ない。読み取り専用。",
      inputSchema: {},
      annotations: RO,
    },
    () => guard(async () => {
      try {
        return json(await tool.licenseStatus());
      } catch (e) {
        if (e instanceof KeymapToolError && /KeymapTool.exe が見つかりません/.test(e.message)) throw e;
        return failure(OLD_DRIVER);
      }
    }),
  );

  server.registerTool(
    "kasane_get_priority_status",
    {
      title: "優先キーボードの状態",
      description:
        "優先キーボードの設定（policy: 有効か、方式 priority/allowlist/internal/none、内蔵を許すか）、並べたキーボードの ID（entries）、接続中の各キーボードの状態（suppressed=止められていて入力が届かない、internal=内蔵、inUse=入力に使われている、entry=何番目か）を返す。外付けキーボードを使う間は内蔵を止める、といった設定の確認に使う。設定の変更はできない（変更は kasane のエディタで行う）。読み取り専用。",
      inputSchema: {},
      annotations: RO,
    },
    () => guard(async () => {
      try {
        return json(await tool.priorityStatus());
      } catch (e) {
        if (e instanceof KeymapToolError && /KeymapTool.exe が見つかりません/.test(e.message)) throw e;
        return failure(OLD_DRIVER);
      }
    }),
  );

  server.registerTool(
    "kasane_get_keymap",
    {
      title: "今のキーマップ",
      description:
        "キーボードに今読み込まれているキーマップを返す。既定では、レイヤー 0 で元のキーと違うキー（リマップされたキー）と、レイヤー 1 以降に割り当てのあるキーだけを返す。all=true で全キー。読み取り専用で、ドライバの設定は変えない。",
      inputSchema: { uniqId, all: z.boolean().optional().describe("true で、変更のないキーも含めて全部返す") },
      annotations: RO,
    },
    ({ uniqId: id, all }) =>
      guard(async () => {
        const [km, edition] = await Promise.all([tool.keymap(id), readEdition(tool)]);
        const described = km.entries.map((e) => ({ raw: e, d: describeEntry(e) }));
        const changed = described.filter(({ raw, d }) => {
          if (all) return true;
          return raw.layers.some((l) => (l.layer === 0 ? !(l.type === "key" && parseInt(l.param2, 16) === parseInt(raw.source, 16)) : l.type !== "transparent"));
        });
        return json({
          uniqId: km.uniqId,
          layerCount: km.layerCount,
          keyCount: km.keyCount,
          shown: changed.length,
          note: all ? undefined : "元のキーと同じ割り当てのキーは省いています（all=true で全部）。",
          sharing: edition === "free" ? FREE_NOTE : undefined,
          keys: changed.map((x) => x.d),
        });
      }),
  );

  server.registerTool(
    "kasane_get_layer_state",
    {
      title: "レイヤーの状態",
      description: "今有効なレイヤー（ビットマスク）、リマップが ON か、かな配列（NICOLA を含む）の判定が働いているか（kanaLayout）を返す。読み取り専用。",
      inputSchema: { uniqId },
      annotations: RO,
    },
    ({ uniqId: id }) => guard(async () => json(await tool.layerState(id))),
  );

  server.registerTool(
    "kasane_get_settings",
    {
      title: "キーボードの設定",
      description: "機能の有効・無効（マクロ、コンボ、タップダンス、キー置換）、タイミング（TapTerm など）、チャタリング防止（登録したキー、時間、捨てた回数）、設定の共有範囲（型番ごと、この1台、すべて）をまとめて返す。フリー版では、共有範囲は「すべて」だけで、設定は全キーボードで共通。読み取り専用。",
      inputSchema: { uniqId },
      annotations: RO,
    },
    ({ uniqId: id }) =>
      guard(async () => {
        const [features, config, scope, debounce, edition] = await Promise.all([
          tool.features(id),
          tool.config(id),
          tool.scope(id),
          tool.debounce(id).catch(() => null),
          readEdition(tool),
        ]);
        return json({
          features,
          config,
          scope,
          debounce: debounce?.map((d) => ({ key: nameForScanCode(parseInt(d.scanCode, 16)) ?? undefined, ...d })) ?? null,
          debounceNote: debounce === null ? "チャタリング防止を読めませんでした。kasane 1.04 より古いドライバかもしれません。" : undefined,
          sharing: edition === "free" ? FREE_NOTE : undefined,
        });
      }),
  );

  server.registerTool(
    "kasane_search_keycodes",
    {
      title: "キーコードを探す",
      description:
        "kasane で使える KC_* のキーコードを、名前の一部（英語。例: CAPS、ENTER、LCTL、HENK）かスキャンコード（SC_003A）で探す。キーコードを書く前に、推測せずこれで確かめる。電源系のキーには dangerous=true が付く。読み取り専用。",
      inputSchema: { query: z.string().min(1), limit: z.number().int().min(1).max(50).optional() },
      annotations: RO,
    },
    ({ query, limit }) => {
      const hits = searchKeycodes(query, limit ?? 20);
      return hits.length ? json(hits) : { content: [{ type: "text" as const, text: "該当するキーコードはありません。英語の名前の一部（例: CAPS）で試してください。" }] };
    },
  );

  server.registerTool(
    "kasane_mcp_version",
    {
      title: "kasane-MCP のバージョン",
      description: "kasane-MCP 自身（このサーバー）のバージョンを返す。kasane 本体のバージョンは、kasane_status が返す。「kasane-MCP のバージョンは？」と聞かれたら、これを使う。読み取り専用。",
      inputSchema: {},
      annotations: RO,
    },
    () => json({ name: NAME, version: VERSION, kasaneVersion: kasaneVersion(docs) }),
  );

  server.registerTool(
    "kasane_get_output_settings",
    {
      title: "設定ファイルの保存先",
      description:
        "設定ファイルの保存先を返す: 既定の保存先、環境変数 KASANE（kasane の設定フォルダー）の値、KASANE への保存をユーザーが許可しているか。KASANE への保存は、許可されていないと使えない。許可されていないときは、ユーザーに伝える設定の書き方も返す。読み取り専用。",
      inputSchema: {},
      annotations: RO,
    },
    () => {
      const s = outputSettings();
      return json({
        defaultDir: s.defaultDir,
        kasaneEnv: s.kasaneEnv,
        kasaneEnvSource: s.kasaneEnvSource,
        kasaneUsable: s.kasaneUsable,
        kasaneDataDir: s.kasaneDataDir,
        kasaneOutputDir: s.kasaneOutputDir,
        kasaneAllowed: s.kasaneAllowed,
        note: s.kasaneAllowed
          ? 'destination="kasane" で、kasaneOutputDir に保存できる（kasaneUsable が true のとき）。'
          : `KASANE への保存は、許可されていない。許可するには、ユーザーが MCP の設定の kasane の項目に "env": { "${ALLOW_ENV}": "1" } を書いて、アプリを起動し直す。`,
      });
    },
  );

  server.registerTool(
    "kasane_get_file_format",
    {
      title: "設定ファイルの書式",
      description:
        "kasane の設定ファイル（*.kasane.json）の書式の説明と、動く例（キーの入れ替え、マクロとキー置換、複数のレイヤー、効くレイヤーを限ったキー置換、テキストマクロ、押した物理キーで判定するキー置換、チャタリング防止）を返す。kasane 1.04 以上に対応。必須の項目（Format、Version、Scope、Keyboards）、レイヤー・マクロ・コンボ・タップダンス・キー置換・チャタリング防止・かな配列の書き方、動作の書き方（MO、LT、MT、LCTL(KC_C) など）、スキャンコードの例が入っている。設定ファイルを書く前に、まず呼ぶ。読み取り専用。" +
        OTHER_SOFTWARE_HINT,
      inputSchema: {},
      annotations: RO,
    },
    () => ({ content: [{ type: "text" as const, text: renderFormat() }] }),
  );

  server.registerResource(
    "file-format",
    FORMAT_URI,
    { title: "kasane の設定ファイルの書式", mimeType: "text/markdown" },
    () => ({ contents: [{ uri: FORMAT_URI, mimeType: "text/markdown", text: renderFormat() }] }),
  );

  server.registerTool(
    "kasane_validate_keymap",
    {
      title: "設定ファイルを検証",
      description:
        "kasane の設定ファイル（*.kasane.json。Format=\"kasane-export\"）の中身を、ドライバにも設定にも触れずに点検する。キーコードの書き方、置き場所ごとに置ける動作、番号の範囲、重複、使っていないマクロの参照、キー置換の効くレイヤー（Layers）、テキストマクロの文字が打てるか、チャタリング防止、かな配列（KanaLayout）、電源系キーの警告を返す。ヘルパー・トレイ・NICOLA・復旧用の設定は点検せず、警告にする。設定を人に渡す前に必ず使う。書式が分からないときは、先に kasane_get_file_format を呼ぶ（推測で組み立てない）。",
      inputSchema: { keymap: z.union([z.string(), z.record(z.unknown())]).describe("*.kasane.json の中身（JSON の文字列、またはオブジェクト）") },
      annotations: RO,
    },
    ({ keymap }) => json(validateKeymap(keymap)),
  );

  server.registerTool(
    "kasane_create_keymap_file",
    {
      title: "設定ファイルを作る",
      description:
        "kasane の設定ファイル（*.kasane.json。Format=\"kasane-export\"、キーは \"SC_003A\": \"KC_LCTL\" のスキャンコード形式）を、検証したうえで出力フォルダ（既定: ドキュメント\\kasane-mcp）に新しいファイルとして保存する。検証でエラーがあれば保存しない。ドライバにも kasane の設定にも書き込まない: 反映は、ユーザーがエディタの「エクスポート／インポート...」で読み込み、「キーボードに適用(ON)」を押して行う。結果の手順（stepsForUser）、どのキーボードに効くか（sharing）、緊急解除の方法を、そのままユーザーに伝えること。フリー版では、設定は全キーボードで共通なので、「外付けだけ」「このキーボードだけ」と頼まれたら、作る前に、できないことを伝えて、全部に入ってよいかを確かめる。一部のキーだけを変える設定は、ユーザーに「追加」で読み込むよう伝える（「置き換え」だと、ファイルに無いキーが初期状態に戻る）。キーコードは、書く前に kasane_search_keycodes で確かめる。ファイルの書式（必須の項目、レイヤー・マクロ・コンボなどの書き方）と動く例は、kasane_get_file_format で得られる。書く前に、まず呼ぶ。" +
        OTHER_SOFTWARE_HINT,
      inputSchema: {
        keymap: z.union([z.string(), z.record(z.unknown())]).describe("*.kasane.json の中身（JSON の文字列、またはオブジェクト）"),
        name: z.string().max(60).optional().describe("ファイル名に入れる短い名前（例: capslock-to-ctrl）。省略可"),
        destination: z
          .enum(["default", "kasane"])
          .optional()
          .describe("保存先。省略すると default（ドキュメント\\kasane-mcp）。kasane は、kasane の設定フォルダー（環境変数 KASANE）の下の kasane-mcp フォルダー。ユーザーが MCP の設定で許可しているときだけ使える（許可の状態は kasane_get_output_settings で確かめる）。ユーザーに頼まれたとき以外は、省略する"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ keymap, name, destination }) => {
      const dest = resolveDestination(destination);
      if (!dest.ok) return failure(dest.message);
      const r = createKeymapFile(keymap, { name, dir: dest.dir });
      if (!r.ok && r.reason === "invalid") {
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ saved: false, message: "検証でエラーが見つかったため、ファイルは作っていません。直してから、もう一度呼んでください。", errors: r.validation.errors, warnings: r.validation.warnings, hint: r.validation.hint }, null, 2) }] };
      }
      if (!r.ok) return failure(`ファイルを保存できませんでした: ${r.message}`);
      const sharing = await readSharing(tool);
      const parsed = (typeof keymap === "string" ? JSON.parse(keymap) : keymap) as { Scope?: string };
      return json({
        saved: true,
        path: r.path,
        destination: dest.destination,
        summary: r.validation.summary,
        warnings: r.validation.warnings,
        sharing: sharingNote(sharing),
        sharingWarnings: sharingWarnings(sharing, r.validation.summary.keyboards),
        stepsForUser: importSteps(r.path, { edition: sharing.edition, scope: parsed.Scope }),
        ifLockedOut: EMERGENCY_NOTE,
        note: "このファイルを作っただけで、キーボードの設定は何も変わっていません。",
      });
    },
  );
}
