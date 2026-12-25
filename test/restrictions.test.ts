import { describe, expect, it } from "vitest";
import { validateKeymap } from "../src/keymap/validate.js";

// エディタ（kasane の ProjectService.cs）が置く場所ごとに受け付ける範囲と、検証が同じになっていること。
const doc = (kb: Record<string, unknown>) => ({ Format: "kasane-export", Version: 1, Scope: "Keyboard", Keyboards: [{ Layers: [{ Index: 0, Keys: { SC_003A: "KC_LCTL" } }, { Index: 1, Keys: {} }], ...kb }] });
const td = (f: Record<string, string>) => doc({ TapDances: [{ Id: 0, ...f }] });
const errorPaths = (d: unknown) => validateKeymap(d).errors.map((i) => i.path);

describe("タップダンス", () => {
  it("長押しに MO(n) は置けない（エディタが断る）", () => {
    const r = validateKeymap(td({ SingleTap: "KC_A", SingleHold: "MO(1)" }));
    expect(r.ok).toBe(false);
    expect(errorPaths(td({ SingleTap: "KC_A", SingleHold: "MO(1)" }))).toContain("Keyboards[0].TapDances[0].SingleHold");
  });
  it("長押しに置けるもの: KC_*、修飾付き、MT、LT、LM、MACRO、TO/TG/DF/OSL、空欄、KC_NO", () => {
    for (const h of ["KC_LCTL", "LCTL(KC_Z)", "MT(MOD_LCTL, KC_A)", "LT(1, KC_A)", "LM(1, MOD_LSFT)", "TG(1)", "OSL(1)", "TO(1)", "DF(1)", "KC_NO", ""]) {
      expect(errorPaths(td({ SingleTap: "KC_A", SingleHold: h })), h).toEqual([]);
    }
    expect(errorPaths(doc({ Macros: [{ Id: 0, Keys: ["KC_A"] }], TapDances: [{ Id: 0, SingleTap: "KC_A", SingleHold: "MACRO(0)" }] }))).toEqual([]);
  });
  it("長押しに置けないもの: TT / OSM / MARK / HLP / TAPDANCE / KC_TRNS", () => {
    for (const h of ["TT(1)", "OSM(MOD_LSFT)", "MARK(on)", "HLP(1)", "TAPDANCE(1)", "KC_TRNS"]) {
      expect(errorPaths(td({ SingleTap: "KC_A", SingleHold: h })), h).toContain("Keyboards[0].TapDances[0].SingleHold");
    }
  });
  it("タップ側は、キー・修飾付き・MACRO・TO/TG/DF/OSL だけ。MO / MT / LT は置けない", () => {
    for (const f of ["SingleTap", "DoubleTap", "TripleTap"]) {
      expect(errorPaths(td({ [f]: "KC_A" }))).toEqual([]);
      expect(errorPaths(td({ [f]: "LCTL(KC_C)" }))).toEqual([]);
      for (const t of ["TG(1)", "OSL(1)", "TO(1)", "DF(1)"]) expect(errorPaths(td({ [f]: t })), `${f} ${t}`).toEqual([]);
      for (const t of ["MO(1)", "MT(MOD_LCTL, KC_A)", "LT(1, KC_A)", "TT(1)"]) expect(errorPaths(td({ [f]: t })), `${f} ${t}`).toContain(`Keyboards[0].TapDances[0].${f}`);
    }
  });
});

describe("コンボの出力", () => {
  const combo = (o: string) => doc({ Combos: [{ Id: 0, Key1: "SC_001E", Key2: "SC_0030", Output: o }] });
  it("キー・修飾付き・MACRO だけ", () => {
    expect(errorPaths(combo("KC_ESC"))).toEqual([]);
    expect(errorPaths(combo("LCTL(KC_Z)"))).toEqual([]);
    for (const o of ["MO(1)", "MT(MOD_LCTL, KC_A)", "KC_TRNS", "KC_NO"]) expect(errorPaths(combo(o)), o).toContain("Keyboards[0].Combos[0].Output");
  });
});

describe("マクロの中身", () => {
  const macro = (k: string) => doc({ Macros: [{ Id: 0, Keys: [k] }] });
  it("キーと修飾付きキーだけ", () => {
    expect(errorPaths(macro("KC_A"))).toEqual([]);
    expect(errorPaths(macro("LCTL(KC_C)"))).toEqual([]);
    for (const k of ["MO(1)", "MACRO(1)", "KC_TRNS", "KC_NO"]) expect(errorPaths(macro(k)), k).toContain("Keyboards[0].Macros[0].Keys[0]");
  });
});

describe("キー置換", () => {
  const ko = (key: string, rep: string) => doc({ KeyOverrides: [{ Id: 0, Mods: "MOD_LSFT", Key: key, Replacement: rep }] });
  it("置き換え先: キー・修飾付き・MACRO・OSL/TG/TO/DF・HLP・MARK。MO / LM / OSM / MT / LT は置けない", () => {
    for (const r of ["KC_A", "LCTL(KC_Z)", "MACRO(0)", "OSL(1)", "TG(1)", "TO(1)", "DF(1)", "HLP(1)", "MARK(on)"]) expect(errorPaths(ko("KC_1", r)), r).not.toContain("Keyboards[0].KeyOverrides[0].Replacement");
    for (const r of ["MO(1)", "LM(1, MOD_LSFT)", "OSM(MOD_LSFT)", "MT(MOD_LCTL, KC_A)", "LT(1, KC_A)", "TT(1)"]) expect(errorPaths(ko("KC_1", r)), r).toContain("Keyboards[0].KeyOverrides[0].Replacement");
  });
  it("対象のキーは、単純なキー（KC_*）だけ", () => {
    expect(errorPaths(ko("KC_1", "KC_A"))).not.toContain("Keyboards[0].KeyOverrides[0].Key");
    expect(errorPaths(ko("LCTL(KC_1)", "KC_A"))).toContain("Keyboards[0].KeyOverrides[0].Key");
  });
});

describe("キー置換の Layers（効くレイヤー。kasane 1.03 以上）", () => {
  const withLayers = (layers: unknown, fileLayers = [0, 1]) => ({
    Format: "kasane-export",
    Version: 1,
    Scope: "Keyboard",
    Keyboards: [{ Layers: fileLayers.map((i) => ({ Index: i, Keys: {} })), KeyOverrides: [{ Id: 0, Mods: "MOD_LCTL", Key: "KC_L", Replacement: "LCTL(KC_PGUP)", Layers: layers }] }],
  });
  const msgs = (d: unknown) => validateKeymap(d).errors.map((i) => `${i.path}: ${i.message}`);

  it("書かない・正しい番号なら通る", () => {
    expect(validateKeymap(withLayers([1])).errors).toEqual([]);
    expect(validateKeymap(withLayers([0, 1])).errors).toEqual([]);
    expect(validateKeymap(withLayers([1, 1])).errors).toEqual([]); // 重複は、エディタが整理する
    expect(validateKeymap(withLayers(undefined)).errors).toEqual([]);
  });
  it("配列でない、整数でない、範囲外は、エラー", () => {
    expect(errorPaths(withLayers(1))).toContain("Keyboards[0].KeyOverrides[0].Layers");
    expect(errorPaths(withLayers("1"))).toContain("Keyboards[0].KeyOverrides[0].Layers");
    for (const bad of [-1, 16, 1.5, "1", null]) expect(errorPaths(withLayers([bad])), String(bad)).toContain("Keyboards[0].KeyOverrides[0].Layers[0]");
  });
  it("ファイルに無いレイヤーを条件にすると、エラー（エディタは、無いレイヤーを外し、全部外れたキー置換を読み込まない）", () => {
    expect(msgs(withLayers([3]))[0]).toContain("レイヤー 3");
    expect(errorPaths(withLayers([1, 3]))).toEqual(["Keyboards[0].KeyOverrides[0].Layers[1]"]);
  });
  it("ファイルに Layers の定義が無いときは、判断できないので、エラーにしない", () => {
    const d = { Format: "kasane-export", Version: 1, Scope: "Keyboard", Keyboards: [{ KeyOverrides: [{ Id: 0, Mods: "MOD_LCTL", Key: "KC_L", Replacement: "KC_PGUP", Layers: [3] }] }] };
    expect(validateKeymap(d).errors).toEqual([]);
  });
  it("空の配列は、全レイヤーで効くのと同じなので、警告", () => {
    const r = validateKeymap(withLayers([]));
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.path)).toContain("Keyboards[0].KeyOverrides[0].Layers");
  });
});

describe("ヘルパー・トレイ・復旧用の設定は、点検しない（警告）", () => {
  const base = () => ({ Format: "kasane-export", Version: 1, Scope: "Keyboard", Keyboards: [{ Layers: [{ Index: 0, Keys: { SC_003A: "KC_LCTL" } }] }] as Record<string, unknown>[] });
  it("Keyboards[].Helper", () => {
    const d = base();
    d.Keyboards[0].Helper = { Actions: [{ Id: 1, Type: "Launch" }] };
    const r = validateKeymap(d);
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.path)).toContain("Keyboards[0].Helper");
  });
  it("Recovery と Tray", () => {
    const d = { ...base(), Recovery: { Priority: {} }, Tray: { Helper: {} } };
    const r = validateKeymap(d);
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.path)).toEqual(expect.arrayContaining(["Recovery", "Tray"]));
  });
  it("書かなければ、警告は出ない", () => expect(validateKeymap(base()).warnings).toEqual([]));
});
