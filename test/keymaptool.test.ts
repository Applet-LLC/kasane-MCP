import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GLOBAL_READ_COMMANDS, KeymapTool, KeymapToolError, parseConfig, parseDebounce, parseKeymap, parseLicenseStatus, parseList, parsePriorityStatus, type Runner } from "../src/adapters/keymaptool.js";

const fx = (name: string) => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "keymaptool", name), "utf8");

describe("parseList（実機の出力）", () => {
  const list = parseList(fx("list.txt"));
  it("台数と各デバイスを読む", () => {
    expect(list.deviceCount).toBe(4);
    expect(list.devices).toHaveLength(4);
    expect(list.devices[0]).toMatchObject({ uniqId: "55F70000", hasLayerMap: true, enabled: true, modelKey: "F1DF0000", binding: "model" });
    expect(list.devices[1].hardwareId).toBe("HID\\VID_04F2&PID_0400&REV_0103");
    expect(list.emptyHint).toBeUndefined();
  });
  it("0 台のときは、原因の候補（ライセンスが有効でない、など）を返す。ドライバは、ライセンスが有効でないと何も一覧に出さない", () => {
    const l = parseList(fx("list-empty.txt"));
    expect(l.deviceCount).toBe(0);
    expect(l.devices).toEqual([]);
    expect(l.emptyHint).toContain("ライセンス");
    expect(l.emptyHint).toContain("kasane_get_license_status");
  });
  it("UniqId=00000000 を、ライセンスの兆候としては扱わない（ドライバは、そのような一覧を返さない）", () => {
    const l = parseList("DeviceCount=1\n  UniqId=00000000 HasLayerMap=0 Enabled=0 ActiveLayerMask=0x0001 HardwareId=X\n");
    expect(l.emptyHint).toBeUndefined();
  });
});

// 実機（kasane 1.03 の KeymapTool、フリー版）の出力は license-status-free.txt と priority-status.txt。
// それ以外の状態（有効、前回は有効、無効、フリー版で保存先が global でないキーボード、優先キーボードの設定あり）は、
// 実機では作りにくいので、KeymapTool の Main.cpp（CmdLicenseStatus、CmdPriorityStatus）の printf の書式どおりに作った。
describe("parseLicenseStatus（--license-status）", () => {
  it("フリー版（実機の出力）: 全キーボードが共有で、設定が効く", () => {
    const s = parseLicenseStatus(fx("license-status-free.txt"));
    expect(s).toMatchObject({ state: "valid", flags: "0x00000001", globalOnly: true, edition: "free" });
    expect(s.keyboards).toEqual([
      { uniqId: "55F70000", scope: "global", remapped: true },
      { uniqId: "CFE60000", scope: "global", remapped: true },
    ]);
  });
  it("フリー版で、保存先が global でないキーボードは、素通し", () => {
    const s = parseLicenseStatus(fx("license-status-free-mixed.txt"));
    expect(s.keyboards[1]).toEqual({ uniqId: "CFE60000", scope: "model", remapped: false });
  });
  it("サブスク・Pro・評価版は、区別できない（edition は unrestricted）", () => {
    expect(parseLicenseStatus(fx("license-status-unrestricted.txt"))).toMatchObject({ state: "valid", globalOnly: false, edition: "unrestricted", keyboards: [] });
  });
  it("前回は有効で、起動してから確かめていない（provisional）", () => {
    expect(parseLicenseStatus(fx("license-status-provisional.txt"))).toMatchObject({ state: "provisional", edition: "unrestricted" });
  });
  it("無効のときは、版が分からない", () => {
    expect(parseLicenseStatus(fx("license-status-invalid.txt"))).toMatchObject({ state: "invalid", edition: null, globalOnly: false });
  });
});

describe("parsePriorityStatus（--priority-status）", () => {
  it("設定なし（実機の出力）", () => {
    const p = parsePriorityStatus(fx("priority-status.txt"));
    expect(p.policy).toEqual({ enabled: false, mode: "none", allowInternal: false, entryCount: 0 });
    expect(p.entries).toEqual([]);
    expect(p.keyboards).toHaveLength(2);
    expect(p.keyboards[0]).toMatchObject({ uniqId: "55F70000", suppressed: false, internal: true, inUse: true, entry: null, instanceId: "ACPI\\LEN0071\\4&e940ebc&0", modelId: "ACPI\\VEN_LEN&DEV_0071" });
    expect(p.keyboards[1].containerId).toBe("{86952425-B7C7-11F1-A5ED-00E04C3699CB}");
  });
  it("優先順位の設定あり: 並び、止められたキーボード、何番目か", () => {
    const p = parsePriorityStatus(fx("priority-status-policy.txt"));
    expect(p.policy).toEqual({ enabled: true, mode: "priority", allowInternal: true, entryCount: 2 });
    expect(p.entries).toEqual([
      { index: 0, match: "model", id: "HID\\VID_04F2&PID_0400&REV_0103" },
      { index: 1, match: "instance", id: "HID\\VID_276D&PID_FFE2\\c&1&0000" },
    ]);
    expect(p.keyboards.map((k) => [k.uniqId, k.suppressed, k.entry])).toEqual([["55F70000", true, null], ["CFE60000", false, 0], ["C6DE0000", false, 1]]);
    expect(p.keyboards[2].virtual).toBe(true);
    expect(p.keyboards[1].containerId).toBeNull();
  });
});

describe("parseKeymap（実機の出力）", () => {
  const km = parseKeymap(fx("get.txt"));
  it("ヘッダーとキーを読む", () => {
    expect(km.uniqId).toBe("55F70000");
    expect(km.layerCount).toBe(16);
    expect(km.keyCount).toBe(109);
    expect(km.entries[0]).toEqual({ source: "0x0001", layers: [{ layer: 0, type: "key", typeCode: 2, param1: 0, param2: "0x0001" }] });
  });
  it("未知の Type は unknown にする", () => {
    const k = parseKeymap("UniqId=1 BlobLength=1\n  Layers=16 KeyCount=1\n    [0] SourceScanCode=0x003A\n      L1: Type=99 Param1=0 Param2=0x0000\n");
    expect(k.entries[0].layers[0].type).toBe("unknown(99)");
  });
});

describe("parseConfig と parseDebounce（1.04）", () => {
  it("離した修飾キーを、押し直すまでの待ち（実機の出力）", () => {
    expect(parseConfig(fx("get-config.txt"))).toMatchObject({ tapTermMs: 200, repress: "600ms", ttcount: 5 });
  });
  it("チャタリング防止の登録なし（実機の出力）", () => expect(parseDebounce("UniqId=55F70000: (no debounce entries)\n")).toEqual([]));
  // 登録ありの出力は、KeymapTool の Main.cpp の printf の書式どおりに作った。
  it("チャタリング防止の登録あり", () => {
    expect(parseDebounce(fx("get-debounce.txt"))).toEqual([
      { id: 0, scanCode: "0x001E", timeMs: 30, dropped: 4, shortestMs: 7.25 },
      { id: 3, scanCode: "0xE01D", timeMs: 50, dropped: 0, shortestMs: null },
    ]);
  });
});

describe("KeymapTool の呼び出し", () => {
  const calls: string[][] = [];
  const run: Runner = async (_exe, args) => {
    calls.push(args);
    return { ok: true, stdout: args[0] === "--list" ? fx("list.txt") : fx("get-layer-state.txt") };
  };
  const tool = new KeymapTool("C:\\fake\\KeymapTool.exe", run);

  it("読み取りコマンドを引数つきで起動する", async () => {
    const s = await tool.layerState("55F70000");
    expect(calls.at(-1)).toEqual(["--get-layer-state", "55F70000"]);
    expect(s).toMatchObject({ uniqId: "55F70000", layerMap: true, kanaLayout: false });
  });
  it("不正な UniqId は、起動せずに拒否する", async () => {
    const before = calls.length;
    for (const bad of ["", "ZZZ", "123456789", "55F70000 --off", "55F7;calc"]) {
      await expect(tool.layerState(bad)).rejects.toBeInstanceOf(KeymapToolError);
    }
    expect(calls.length).toBe(before);
  });
  it("許可リストに無いコマンドは拒否する", async () => {
    await expect(tool.deviceRead("--off" as never, "55F70000")).rejects.toBeInstanceOf(KeymapToolError);
    await expect(tool.deviceRead("--set-scope" as never, "55F70000")).rejects.toBeInstanceOf(KeymapToolError);
  });
  it("ドライバ全体の読み取りは、読み取り専用の 2 つだけを許す（書き込みの --priority-set などは通らない）", async () => {
    expect([...GLOBAL_READ_COMMANDS]).toEqual(["--license-status", "--priority-status"]);
    const seen: string[][] = [];
    const t = new KeymapTool("C:\\fake\\KeymapTool.exe", async (_e, args) => {
      seen.push(args);
      return { ok: true, stdout: fx("license-status-free.txt") };
    });
    expect((await t.licenseStatus()).edition).toBe("free");
    expect(seen.at(-1)).toEqual(["--license-status"]);
    for (const bad of ["--priority-set", "--priority-on", "--priority-off", "--priority-clear", "--set-key-override", "--apply"]) {
      await expect(t.globalRead(bad as never)).rejects.toBeInstanceOf(KeymapToolError);
    }
    expect(seen).toHaveLength(1);
  });
  it("古いドライバで失敗したときは、エラーとして伝わる", async () => {
    const t = new KeymapTool("x", async () => ({ ok: false, error: "IOCTL_KBDLAYER_GET_LICENSE_STATE failed. Error: 1", stdout: "" }));
    await expect(t.licenseStatus()).rejects.toBeInstanceOf(KeymapToolError);
  });
  it("KeymapTool が無いときは、分かる文言で失敗する", async () => {
    await expect(new KeymapTool(null).list()).rejects.toThrow(/見つかりません/);
  });
  it("使い方が返ったら、エラーにする", async () => {
    const t = new KeymapTool("x", async () => ({ ok: true, stdout: "Usage:\n  KeymapTool.exe --list\n" }));
    await expect(t.list()).rejects.toThrow(/使い方/);
  });
});
