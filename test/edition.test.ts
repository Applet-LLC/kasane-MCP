import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { KeymapTool, type Runner } from "../src/adapters/keymaptool.js";
import type { DocsIndex } from "../src/docs/index.js";
import { applyNote, sharingNote, sharingWarnings, type Edition } from "../src/keymap/edition.js";
import { importSteps } from "../src/keymap/write.js";
import { describeAction, kasaneVersion, registerTools } from "../src/tools.js";

// フリー版は、設定が全キーボードで 1 つだけ。キーボードを分けて使えると読める案内を、出さないこと。
const fx = (name: string) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "keymaptool", name), "utf8");
const PER_KEYBOARD = /対応づけ|選んでいるキーボードに入り|キーボードごとに(設定|割り当て)(でき|し)|型番ごと/;

const list = (n: number) => `DeviceCount=${n}\n` + ["55F70000|F1DF0000", "CFE60000|6C1A0000", "391B0000|6C1A0000"].slice(0, n).map((d) => {
  const [id, model] = d.split("|");
  return `  UniqId=${id} HasLayerMap=1 Enabled=1 ActiveLayerMask=0x0001 HardwareId=HID\\X\n    InstanceKey=${id} ModelKey=${model} Binding=model\n`;
}).join("");

const runner = (license: string | null, keyboards: number, debounce = true): Runner => async (_exe, args) => {
  const fail = { ok: false, error: "failed. Error: 1", stdout: "" };
  switch (args[0]) {
    case "--license-status": return license ? { ok: true, stdout: fx(license) } : fail;
    case "--list": return { ok: true, stdout: list(keyboards) };
    case "--get-debounce": return debounce ? { ok: true, stdout: fx("get-debounce.txt") } : fail;
    case "--get-config": return { ok: true, stdout: fx("get-config.txt") };
    case "--get-features": return { ok: true, stdout: fx("get-features.txt") };
    case "--get-scope": return { ok: true, stdout: fx("get-scope.txt") };
    case "--get": return { ok: true, stdout: fx("get.txt") };
    default: return fail;
  }
};

const docs = { pages: [], location: { home: null }, manualHeader: () => "かさね1.04 2026-12-07" } as unknown as DocsIndex;
const keymap = (keyboards = 1) => ({ Format: "kasane-export", Version: 1, Scope: "Keyboard", Keyboards: Array.from({ length: keyboards }, () => ({ Layers: [{ Index: 0, Keys: { SC_003A: "KC_LCTL" } }] })) });

let dir: string;
let saved: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "kasane-edition-"));
  saved = process.env.KASANE_MCP_OUTPUT_DIR;
  process.env.KASANE_MCP_OUTPUT_DIR = dir;
});
afterEach(() => {
  if (saved === undefined) delete process.env.KASANE_MCP_OUTPUT_DIR;
  else process.env.KASANE_MCP_OUTPUT_DIR = saved;
  rmSync(dir, { recursive: true, force: true });
});

async function call(tool: KeymapTool, name: string, args: Record<string, unknown> = {}) {
  const server = new McpServer({ name: "t", version: "0" });
  registerTools(server, docs, tool);
  const client = new Client({ name: "c", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const r = await client.callTool({ name, arguments: args });
  await client.close();
  return JSON.parse((r.content as Array<{ text: string }>)[0].text);
}
const toolOf = (license: string | null, keyboards: number, debounce = true) => new KeymapTool("x", runner(license, keyboards, debounce));

describe("設定ファイルを作ったときの案内（版 × 台数）", () => {
  const editions: Array<[Edition, string | null]> = [["free", "license-status-free.txt"], ["unrestricted", "license-status-unrestricted.txt"], ["unknown", "license-status-invalid.txt"], ["unknown", null]];
  for (const [edition, license] of editions)
    for (const n of [0, 1, 3])
      it(`${edition}（${license ?? "読めない"}）、${n} 台`, async () => {
        const r = await call(toolOf(license, n), "kasane_create_keymap_file", { keymap: keymap() });
        expect(r.saved).toBe(true);
        expect(readdirSync(dir)).toHaveLength(1);
        const text = [r.sharing, ...r.sharingWarnings, ...r.stepsForUser].join("\n");
        if (edition === "free") expect(text).toContain("接続中のすべてのキーボード");
        if (edition === "unknown") expect(text).toContain("フリー版の場合は");
        if (edition !== "unrestricted") expect(text).not.toMatch(PER_KEYBOARD);
        else expect(text).not.toContain("フリー版");
        // 型番が 2 種類あるときだけ、フリー版で注意する。
        expect(r.sharingWarnings).toHaveLength(edition === "free" && n === 3 ? 1 : 0);
      });

  it("KeymapTool が無い環境でも、作れる", async () => {
    const r = await call(new KeymapTool(null), "kasane_create_keymap_file", { keymap: JSON.stringify(keymap()) });
    expect(r.saved).toBe(true);
    expect(r.sharing).toContain("フリー版の場合は");
  });
  it("キーボードの設定が 2 件以上あるファイルは、フリー版では使い分けられない", async () => {
    const w = async (license: string | null) => (await call(toolOf(license, 1), "kasane_create_keymap_file", { keymap: keymap(2) })).sharingWarnings;
    expect((await w("license-status-free.txt"))[0]).toContain("フリー版では、キーボードごとに使い分けられず");
    expect((await w(null))[0]).toContain("フリー版の場合は、キーボードごとに使い分けられず");
    expect(await w("license-status-unrestricted.txt")).toEqual([]);
  });
});

describe("読み取りのツールの案内", () => {
  it("フリー版: 一覧・キーマップ・設定に、共通の設定だと添える", async () => {
    const t = toolOf("license-status-free.txt", 3);
    for (const [name, args] of [["kasane_list_devices", {}], ["kasane_get_keymap", { uniqId: "55F70000" }], ["kasane_get_settings", { uniqId: "55F70000" }]] as const)
      expect((await call(t, name, args)).sharing, name).toContain("すべてのキーボードで共通");
  });
  it("フリー版でない・分からないときは、添えない", async () => {
    for (const l of ["license-status-unrestricted.txt", null]) expect((await call(toolOf(l, 3), "kasane_list_devices")).sharing).toBeUndefined();
  });
  it("kasane_status: 素通しのキーボードがあれば、適用を押し直すよう案内する", async () => {
    const mixed = await call(toolOf("license-status-free-mixed.txt", 2), "kasane_status");
    expect(JSON.stringify(mixed)).toContain("フリー版の共通の設定が、まだ効いていないキーボードがあります（CFE60000）");
    expect(JSON.stringify(await call(toolOf("license-status-free.txt", 2), "kasane_status"))).not.toContain("まだ効いていない");
  });
  it("kasane_get_settings: チャタリング防止を返す。読めなければ null と理由を返し、ほかの項目は返す", async () => {
    const ok = await call(toolOf(null, 1), "kasane_get_settings", { uniqId: "55F70000" });
    expect(ok.debounce[0]).toMatchObject({ key: "KC_A", timeMs: 30, dropped: 4 });
    const old = await call(toolOf(null, 1, false), "kasane_get_settings", { uniqId: "55F70000" });
    expect(old.debounce).toBeNull();
    expect(old.debounceNote).toContain("1.04");
    expect(old.config).toMatchObject({ tapTermMs: 200, repress: "600ms" });
  });
});

describe("importSteps（1.04 の画面）", () => {
  it("メインのキーボードを選んでから、形式を選んで開く。対応づけの手順は無い", () => {
    const s = importSteps("C:\\a.kasane.json", { edition: "unrestricted" });
    expect(s[0]).toContain("メインのキーボード");
    expect(s.join("\n")).toContain("「kasane の設定ファイル...」");
    expect(s.join("\n")).not.toMatch(/対応づけ|ファイルを選ぶ\.\.\./);
  });
  it("管理者での起動と、予約されたキーの警告を案内する", () => {
    const s = importSteps("a", { edition: "unrestricted" });
    expect(s[0]).toContain("閲覧専用モードです");
    expect(s[0]).toContain("「管理者として再起動」");
    const last = s[s.length - 1];
    expect(last).toContain("「予約されたキーの警告」");
    expect(last).toContain("「それでも適用する」");
    expect(last).toContain("「戻る」");
  });
  it("レイヤー 1 枚のファイルは「行き先」、全体一括は「内容確認」を使わない", () => {
    expect(importSteps("a", { scope: "Layer" }).join("\n")).toContain("「行き先」");
    expect(importSteps("a", { scope: "Layer" }).join("\n")).not.toContain("「置き換え」");
    expect(importSteps("a", { scope: "All" }).join("\n")).toContain("「内容確認」は使えない");
  });
  it("文は、版ごとに変わる", () => {
    for (const f of [applyNote, (e: Edition) => sharingNote({ edition: e, keyboards: 2, models: 1 })]) expect(new Set((["free", "unrestricted", "unknown"] as const).map(f)).size).toBe(3);
    expect(sharingWarnings({ edition: "unknown", keyboards: 3, models: 2 }, 1)).toEqual([]);
  });
});

describe("表示の変換", () => {
  it("MARK", () => {
    expect(describeAction("MARK", 0, "0x0000")).toBe("MARK(on)");
    expect(describeAction("MARK", 1, "0x0000")).toBe("MARK(off)");
    expect(describeAction("MARK", 2, "0x0003")).toBe("MARK(toggle, 2)");
    expect(describeAction("MARK", 2, "0x0010")).toBe("MARK(toggle, 15)");
  });
  it("kasane の版は、日本語版と英語版のどちらのマニュアルからも読む", () => {
    const v = (h: string) => kasaneVersion({ manualHeader: () => h } as unknown as DocsIndex);
    expect(v('<div class="pagehead">かさね1.04 2026-12-07')).toBe("1.04");
    expect(v('<div class="pagehead">kasane 1.04 2026-12-07')).toBe("1.04");
  });
});
