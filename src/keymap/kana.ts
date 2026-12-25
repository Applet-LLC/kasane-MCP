import { MAX_LAYERS, checkToken } from "../keycodes/index.js";
import { MAX_STEPS, splitText } from "./text.js";

// かな配列（KanaLayout）の点検。kasane の KanaLayoutService.BuildBlob と同じ規則（適用のときに断る条件）。

export const MAX_KANA_KEYS = 128;
export const MAX_KANA_ENTRIES = 8192;
export const MAX_KANA_STATES = 255;
export const MAX_KANA_TOTAL_STEPS = 16384;

/** ローマ字入力で打つ文字数ごとの「かな」（kasane の NicolaKana.RomajiTable）。 */
const ROMAJI: Array<[number, string]> = [
  [1, "あいうえおー。、・，．"],
  [2, "かきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽヴゔぁぃぅぇぉ"],
  [3, "ゃゅょっゎ"],
];
/** JIS かな入力で、1 キーで打つ文字・Shift が要る文字・濁点や半濁点を足して 2 キーで打つ文字（NicolaKana の JisKanaTable と DakutenTable）。 */
const JIS_PLAIN = "ぬふあうえおやゆよわほへーたていすかんなにらせ゛゜ちとしはきくまのりれけむつさそひこみもねるめろ";
const JIS_SHIFT = "ぁぅぇぉゃゅょをぃっ、。・，．";
const JIS_VOICED = "がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽヴゔ";

const kanaSteps = (jis: boolean): Map<string, number> => {
  const m = new Map<string, number>();
  if (jis) {
    for (const c of JIS_PLAIN) m.set(c, 2);
    for (const c of JIS_SHIFT) m.set(c, 4);
    for (const c of JIS_VOICED) m.set(c, 4);
  } else for (const [n, s] of ROMAJI) for (const c of s) m.set(c, n * 2);
  return m;
};
const STEPS = { romaji: kanaSteps(false), "jis-kana": kanaSteps(true) };

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
type Report = (path: string, message: string) => void;

export interface KanaSummary {
  /** 判定するレイヤー（既定 1）。範囲外なら null。 */
  layer: number | null;
  enabled: boolean;
  entries: number;
}

export function validateKanaLayout(def: unknown, path: string, err: Report, warn: Report, onBaseKeys: (path: string, keys: string[]) => void): KanaSummary {
  const out: KanaSummary = { layer: null, enabled: true, entries: 0 };
  if (!isObj(def)) {
    err(path, "オブジェクトにしてください");
    return out;
  }
  const str = (o: Obj, key: string, p: string, dflt: string): string => {
    const v = o[key];
    if (v === undefined) return dflt;
    if (typeof v === "string") return v.trim();
    err(`${p}.${key}`, "文字列にしてください");
    return dflt;
  };
  const bool = (o: Obj, key: string, p: string, dflt: boolean): boolean => {
    const v = o[key];
    if (v === undefined) return dflt;
    if (typeof v === "boolean") return v;
    err(`${p}.${key}`, "true か false にしてください");
    return dflt;
  };
  const int = (o: Obj, key: string, p: string, dflt: number, max: number, what: string): number | null => {
    const v = o[key];
    if (v === undefined) return dflt;
    if (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max) return v as number;
    err(`${p}.${key}`, `${what}は 0〜${max} の整数です`);
    return null;
  };
  /** 単純なキーの、スキャンコード。空と KC_NO は 0（なし）。使えなければ null。 */
  const key = (v: string, p: string, allowEmpty: boolean): number | null => {
    if (v === "" || v === "KC_NO") {
      if (allowEmpty) return 0;
      err(p, "キーを指定してください");
      return null;
    }
    const r = checkToken(v);
    if (r.ok && r.kind === "key") {
      onBaseKeys(p, r.baseKeys);
      return r.scanCode!;
    }
    err(p, `「${v}」は使えません。単純なキー（KC_*）にしてください`);
    return null;
  };

  const output = str(def, "Output", path, "romaji");
  if (output !== "romaji" && output !== "jis-kana") err(`${path}.Output`, 'Output は "romaji" か "jis-kana" にしてください');
  const mode = str(def, "Mode", path, "press");
  if (mode !== "press" && mode !== "release") err(`${path}.Mode`, 'Mode は "press"（押下式）か "release"（離鍵式）にしてください');
  const release = mode === "release";
  out.enabled = bool(def, "Enabled", path, true);
  out.layer = int(def, "Layer", path, 1, MAX_LAYERS - 1, "レイヤー番号");
  int(def, "TermMs", path, 0, 1000, "判定の時間（ms）");
  int(def, "RatioPercent", path, 0, release ? 100 : 1000, "割合（%）");
  int(def, "MinOverlapMs", path, 0, 1000, "最小の重なり（ms）");
  int(def, "RepeatDelayMs", path, 0, 10000, "キーリピートまでの時間（ms）");
  if (bool(def, "ContinuousShift", path, false) && release) err(`${path}.ContinuousShift`, "押下式（press）だけで使えます");
  if (bool(def, "AllReleaseKeys", path, false) && !release) err(`${path}.AllReleaseKeys`, "離鍵式（release）だけで使えます");
  for (const f of ["OnEnter", "OnExit"]) key(str(def, f, path, ""), `${path}.${f}`, true);

  // 配列が使うキー。値は、親指キーか。
  const keys = new Map<number, boolean>();
  const thumbs = new Set<string>();
  if (!Array.isArray(def.Keys) || def.Keys.length === 0) err(`${path}.Keys`, "配列が使うキーを、1 つ以上書いてください");
  else {
    if (def.Keys.length > MAX_KANA_KEYS) err(`${path}.Keys`, `キーが多すぎます（${def.Keys.length} 個。${MAX_KANA_KEYS} 個まで）`);
    def.Keys.forEach((k: unknown, i: number) => {
      const p = `${path}.Keys[${i}]`;
      if (!isObj(k)) return err(p, '{ "Key": "KC_F" } の形のオブジェクトにしてください');
      const sc = key(str(k, "Key", p, ""), `${p}.Key`, false);
      const thumb = str(k, "Thumb", p, "");
      if (thumb !== "" && thumb !== "left" && thumb !== "right") err(`${p}.Thumb`, '"left" か "right" にしてください（親指キーでなければ、書かない）');
      else if (thumb !== "" && release) err(`${p}.Thumb`, "親指キーは、押下式（press）だけで使えます");
      else if (thumb !== "" && thumbs.has(thumb)) err(`${p}.Thumb`, "親指キーは、左右それぞれ 1 つまでです");
      if (thumb !== "") thumbs.add(thumb);
      if (bool(k, "Release", p, false) && !release) err(`${p}.Release`, "離鍵キーは、離鍵式（release）だけで使えます");
      const tap = key(str(k, "Tap", p, ""), `${p}.Tap`, true);
      if (tap && thumb === "") err(`${p}.Tap`, "単独で打ったときのキーは、親指キーだけに書けます");
      if (sc === null) return;
      if (keys.has(sc)) err(`${p}.Key`, "同じキーが 2 回以上あります");
      else keys.set(sc, thumb !== "");
    });
  }

  if (def.Entries === undefined) return out;
  if (!Array.isArray(def.Entries)) {
    err(`${path}.Entries`, "配列にしてください");
    return out;
  }
  out.entries = def.Entries.length;
  if (def.Entries.length > MAX_KANA_ENTRIES) {
    err(`${path}.Entries`, `項目が多すぎます（${def.Entries.length} 個。${MAX_KANA_ENTRIES} 個まで）`);
    return out;
  }
  const table = STEPS[output === "jis-kana" ? "jis-kana" : "romaji"];
  const seen = new Set<string>();
  // 同じ手順の出力は、ドライバへ送るときに 1 つにまとまる。
  const shared = new Map<string, number>();
  def.Entries.forEach((e: unknown, i: number) => {
    const p = `${path}.Entries[${i}]`;
    if (!isObj(e)) return err(p, '{ "Keys": ["KC_F"], "Output": "か" } の形のオブジェクトにしてください');
    const state = int(e, "State", p, 0, MAX_KANA_STATES - 1, "状態");
    int(e, "NextState", p, 0, MAX_KANA_STATES - 1, "次の状態");

    if (!Array.isArray(e.Keys) || e.Keys.length < 1 || e.Keys.length > 3) err(`${p}.Keys`, "同時に打つキーを、1〜3 個の配列で書いてください");
    else {
      const chord: number[] = [];
      e.Keys.forEach((k: unknown, n: number) => {
        const r = typeof k === "string" ? checkToken(k) : undefined;
        if (!r?.ok || r.kind !== "key" || !keys.has(r.scanCode!)) err(`${p}.Keys[${n}]`, `「${String(k)}」が、この配列の Keys にありません`);
        else if (chord.includes(r.scanCode!)) err(`${p}.Keys[${n}]`, "同じキーが 2 回あります");
        else chord.push(r.scanCode!);
      });
      if (chord.length === e.Keys.length) {
        const thumbCount = chord.filter((c) => keys.get(c)).length;
        if (!release && !((chord.length === 1 && thumbCount === 0) || (chord.length === 2 && thumbCount === 1)))
          err(`${p}.Keys`, "押下式（press）の組は、文字キー 1 つか、文字キー 1 つと親指キー 1 つです");
        const id = `${state}:${chord.sort((a, b) => a - b).join(",")}`;
        if (seen.has(id)) err(`${p}.Keys`, "同じ状態に、同じキーの組が 2 回以上あります");
        seen.add(id);
      }
    }

    // かなは空白も意味を持つので、str と違って前後を削らない。
    if (e.Output !== undefined && typeof e.Output !== "string") return err(`${p}.Output`, "文字列にしてください");
    const text = (e.Output as string | undefined) ?? "";
    let steps = 0;
    const bad = new Set<string>();
    for (const piece of splitText(text)) {
      if (piece.token !== undefined) {
        steps += piece.steps ?? 0;
        onBaseKeys(`${p}.Output`, piece.baseKeys ?? []);
        continue;
      }
      for (const { segment } of segmenter.segment(piece.text)) {
        const n = table.get(segment);
        if (n === undefined) bad.add(segment);
        else steps += n;
      }
    }
    if (bad.size > 0) warn(`${p}.Output`, `「${[...bad].join("」「")}」は、${output === "jis-kana" ? "JIS かな" : "ローマ字"}入力では打てません。エディタは、この項目の出力を空にします。キーを送るときは {KC_SPACE} のように {} で囲みます`);
    else if (steps > MAX_STEPS) err(`${p}.Output`, `長すぎます（${steps} ステップ。上限は ${MAX_STEPS}）`);
    else shared.set(text, steps);
  });
  const total = [...shared.values()].reduce((a, b) => a + b, 0);
  if (total > MAX_KANA_TOTAL_STEPS) err(`${path}.Entries`, `出力の手順が多すぎます（合計 ${total}。${MAX_KANA_TOTAL_STEPS} まで）`);
  return out;
}
