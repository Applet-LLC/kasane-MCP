import { describe, expect, it } from "vitest";
import { validateKeymap } from "../src/keymap/validate.js";

// kasane 1.04 で増えた設定の点検。エディタが適用のときに断る条件と、同じになっていること。
const doc = (kb: Record<string, unknown>, Version = 1) => ({ Format: "kasane-export", Version, Scope: "Keyboard", Keyboards: [{ Layers: [{ Index: 0, Keys: { SC_003A: "TG(1)" } }, { Index: 1, Keys: {} }], ...kb }] });
const errs = (d: unknown) => validateKeymap(d).errors.map((e) => e.path);
const warns = (d: unknown) => validateKeymap(d).warnings.map((e) => e.path);

describe("Version と Physical", () => {
  const ko = (Physical: unknown, v: number) => doc({ KeyOverrides: [{ Id: 0, Mods: "MOD_LSFT", Key: "KC_6", Replacement: "KC_A", Physical }] }, v);
  it("Physical が true のときは、Version 2 が要る", () => {
    expect(errs(ko(true, 2))).toEqual([]);
    expect(errs(ko(true, 1))).toEqual(["Version"]);
    expect(errs(ko(false, 1))).toEqual([]);
    expect(errs(ko("yes", 2))).toEqual(["Keyboards[0].KeyOverrides[0].Physical"]);
  });
});

describe("テキストマクロ", () => {
  const m = (Text: unknown, kb: Record<string, unknown> = {}) => doc({ Macros: [{ Id: 0, Text }], ...kb });
  const p = "Keyboards[0].Macros[0].Text";
  it("英数字、記号、{} のキー、改行は通る", () => {
    for (const t of ["user@example.com{KC_ENTER}", "a\r\nb\tc", "{LCTL(KC_V)}", "f(x) { }", "ＡＢＣ"]) expect(errs(m(t)), t).toEqual([]);
  });
  it("打てない文字、空、文字列でない値", () => {
    expect(errs(m("こんにちは"))).toEqual([p]);
    expect(errs(m(5))).toContain(p);
  });
  it("64 ステップまで。Shift が要る文字は 4 ステップ", () => {
    expect(errs(m("a".repeat(32)))).toEqual([]);
    expect(errs(m("a".repeat(33)))).toEqual([p]);
    expect(errs(m("A".repeat(16)))).toEqual([]);
    expect(errs(m("A".repeat(17)))).toEqual([p]);
  });
  it("JIS だけで打てる長さは、TextLayout が無ければ警告、us を指定すればエラー", () => {
    const t = "@".repeat(17); // JIS は 2 ステップ、US は Shift が要るので 4 ステップ
    expect(errs(m(t))).toEqual([]);
    expect(warns(m(t))).toContain(p);
    expect(errs(m(t, { TextLayout: "jis" }))).toEqual([]);
    expect(errs(m(t, { TextLayout: "us" }))).toEqual([p]);
  });
});

describe("チャタリング防止", () => {
  const d = (...e: unknown[]) => doc({ Debounces: e });
  it("正しい登録", () => expect(errs(d({ Id: 0, Key: "SC_001E", TimeMs: 5 }, { Id: 15, Key: "SC_E01D", TimeMs: 200 }))).toEqual([]));
  it("番号、キー、時間の範囲", () => {
    for (const e of [{ Id: 16, Key: "SC_001E", TimeMs: 30 }, { Id: 0, Key: "KC_A", TimeMs: 30 }, { Id: 0, Key: "SC_001E", TimeMs: 4 }, { Id: 0, Key: "SC_001E", TimeMs: 201 }, { Id: 0, Key: "SC_001E", TimeMs: 30.5 }]) expect(errs(d(e)), JSON.stringify(e)).toHaveLength(1);
  });
  it("同じキーは 1 件だけ。無効にした件は数えない", () => {
    expect(errs(d({ Id: 0, Key: "SC_001E", TimeMs: 30 }, { Id: 1, Key: "SC_001E", TimeMs: 40 }))).toHaveLength(1);
    expect(errs(d({ Id: 0, Key: "SC_001E", TimeMs: 30 }, { Id: 1, Key: "SC_001E", TimeMs: 40, Disabled: true }))).toEqual([]);
  });
});

describe("かな配列", () => {
  const kana = (o: Record<string, unknown>, kb: Record<string, unknown> = {}) => doc({ KanaLayout: { Mode: "release", Keys: [{ Key: "KC_F" }, { Key: "KC_J" }], Entries: [{ Keys: ["KC_F"], Output: "か" }], ...o }, ...kb });
  const at = (s: string) => `Keyboards[0].KanaLayout.${s}`;
  it("書式の説明の例は、通る", () => {
    const r = validateKeymap(kana({ Name: "例", Layer: 1, Entries: [{ Keys: ["KC_F"], Output: "か" }, { Keys: ["KC_F", "KC_J"], Output: "が" }] }));
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.summary).toMatchObject({ kanaEntries: 2 });
  });
  it.each([
    ["Mode", { Mode: "x" }, "Mode"],
    ["割合は、離鍵式では 100 まで", { RatioPercent: 101 }, "RatioPercent"],
    ["ContinuousShift は、押下式だけ", { ContinuousShift: true }, "ContinuousShift"],
    ["使うキーの重複", { Keys: [{ Key: "KC_F" }, { Key: "KC_F" }] }, "Keys[1].Key"],
    ["Keys に無いキー", { Entries: [{ Keys: ["KC_A"], Output: "か" }] }, "Entries[0].Keys[0]"],
    ["4 キーの組", { Entries: [{ Keys: ["KC_F", "KC_J", "KC_F", "KC_J"], Output: "か" }] }, "Entries[0].Keys"],
    ["状態は 254 まで", { Entries: [{ State: 255, Keys: ["KC_F"], Output: "か" }] }, "Entries[0].State"],
    ["同じ状態で、同じ組", { Entries: [{ Keys: ["KC_F", "KC_J"], Output: "か" }, { Keys: ["KC_J", "KC_F"], Output: "き" }] }, "Entries[1].Keys"],
    ["1 件 64 ステップ", { Entries: [{ Keys: ["KC_F"], Output: "か".repeat(17) }] }, "Entries[0].Output"],
    ["押下式で、文字キーどうし", { Mode: "press", Entries: [{ Keys: ["KC_F", "KC_J"], Output: "が" }] }, "Entries[0].Keys"],
  ] as Array<[string, Record<string, unknown>, string]>)("%s", (_n, o, p) => expect(errs(kana(o))).toEqual([at(p)]));
  it("打てない文字は、エディタと同じく警告", () => {
    expect(errs(kana({ Entries: [{ Keys: ["KC_F"], Output: "漢" }] }))).toEqual([]);
    expect(warns(kana({ Entries: [{ Keys: ["KC_F"], Output: "漢" }] }))).toEqual([at("Entries[0].Output")]);
  });
  it("NICOLA とは、両方置けない。レイヤーに切り替えるキーが無ければ、警告", () => {
    expect(errs(kana({}, { Nicola: {} })).length).toBeGreaterThan(0);
    const d = kana({}, { Layers: [{ Index: 0, Keys: {} }, { Index: 1, Keys: {} }] });
    expect(errs(d)).toEqual([]);
    expect(warns(d).length).toBeGreaterThan(0);
  });
});
