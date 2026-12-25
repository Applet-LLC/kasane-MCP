import type { TokenResult } from "../keycodes/index.js";
import { FORMAT_HINT } from "./format.js";
import { validateKanaLayout } from "./kana.js";
import { MAX_STEPS, measureText, splitText } from "./text.js";
import { DANGEROUS_KEYS, DEBOUNCE_MS, MAX_COMBOS, MAX_DEBOUNCES, MAX_KEY_OVERRIDES, MAX_LAYERS, MAX_MACROS, MAX_TAPDANCES, checkModMask, checkToken, parseRawScanCode } from "../keycodes/index.js";

export interface Issue {
  level: "error" | "warning";
  /** 例: keyboards[0].layers[1].keys.SC_003A */
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  /** 書式の誤りがあるときの、直し方の案内。 */
  hint?: string;
  errors: Issue[];
  warnings: Issue[];
  summary: { keyboards: number; layers: number; keys: number; macros: number; combos: number; tapDances: number; keyOverrides: number; debounces: number; kanaEntries: number };
}

const SCOPES = ["all", "keyboard", "layer"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** *.kasane.json（Format="kasane-export"、Version 1 か 2）の中身を、ドライバや設定に触れずに点検する。 */
export function validateKeymap(input: unknown): ValidationResult {
  const issues: Issue[] = [];
  const err = (path: string, message: string): undefined => {
    issues.push({ level: "error", path, message });
    return undefined;
  };
  const warn = (path: string, message: string): undefined => {
    issues.push({ level: "warning", path, message });
    return undefined;
  };
  const summary = { keyboards: 0, layers: 0, keys: 0, macros: 0, combos: 0, tapDances: 0, keyOverrides: 0, debounces: 0, kanaEntries: 0 };

  let doc: unknown = input;
  if (typeof input === "string") {
    try {
      doc = JSON.parse(input);
    } catch (e) {
      err("", `JSON として読めません: ${(e as Error).message}`);
      return finish(issues, summary);
    }
  }
  if (!isObj(doc)) {
    err("", "ファイルの最上位は、オブジェクトにしてください");
    return finish(issues, summary);
  }

  if (doc.Format !== "kasane-export") err("Format", 'Format は "kasane-export" にしてください');
  if (doc.Version !== 1 && doc.Version !== 2) err("Version", "Version は 1 にしてください（Physical のキー置換を含むときだけ 2。kasane 1.04 が読めるのは 2 まで）");
  if (typeof doc.Scope !== "string" || !SCOPES.includes(doc.Scope.toLowerCase())) err("Scope", "Scope は All / Keyboard / Layer のいずれかにしてください");

  if (!Array.isArray(doc.Keyboards) || doc.Keyboards.length === 0) {
    err("Keyboards", "キーボードの設定が入っていません");
    return finish(issues, summary);
  }

  if (doc.Recovery !== undefined) {
    warn("Recovery", "復旧用の設定（トレイの設定、緊急解除の組み合わせ、優先キーボードなど）は、kasane-MCP では作らず、点検もしません。緊急解除が変わるおそれがあるので、エディタで確かめてください");
  }

  if (doc.Tray !== undefined) {
    warn("Tray", "トレイの設定（全キーボード共通のヘルパーを含む）は、kasane-MCP では作らず、点検もしません。エディタで確かめてください");
  }

  const dangerSeen = new Set<string>();
  const danger = (path: string, keys: string[]) => {
    for (const k of keys) if (DANGEROUS_KEYS.has(k)) dangerSeen.add(`${path}: ${k}`);
  };
  const checkTok = (path: string, value: unknown, opts: { allowEmpty?: boolean } = {}): TokenResult | undefined => {
    if (typeof value !== "string") return err(path, "文字列にしてください");
    if (value === "" && opts.allowEmpty) return undefined;
    const r = checkToken(value);
    if (!r.ok) return err(path, r.error ?? "使えないキーコードです");
    danger(path, r.baseKeys);
    return r;
  };

  // エディタが、置ける場所ごとに受け付ける範囲（kasane の ProjectService.cs と同じ）。
  const TAP_KINDS = ["none", "key", "modded", "macro"];
  const HOLD_KINDS = ["none", "key", "modded", "mod-tap", "layer-tap", "macro"];
  /** 場所ごとの制約を点検する。許されない種類なら、エラーにする。 */
  const restrict = (path: string, r: TokenResult | undefined, allowed: (r: TokenResult) => boolean, what: string) => {
    if (r && !allowed(r)) err(path, `ここには置けません。${what}にしてください（エディタが、読み込み後の適用で断ります）`);
  };
  /** タップダンスの 4 つの欄に置けるレイヤー操作（kasane 1.04 以上）。 */
  const tdLayerOk = (r: TokenResult) => ["TO", "TG", "DF", "OSL"].includes(r.fn ?? "");
  const tapOk = (r: TokenResult) => TAP_KINDS.includes(r.kind ?? "") || tdLayerOk(r);
  const holdOk = (r: TokenResult) => HOLD_KINDS.includes(r.kind ?? "") || r.fn === "LM" || tdLayerOk(r);
  /** null は、項目が無いのと同じ（エディタの書き出しに出る）。 */
  const given = (v: unknown) => v !== undefined && v !== null;

  /** テキストマクロの出力配列。分からない（自動で決まる）ときは "auto"、組み込み以外は null（点検できない）。 */
  const checkTextLayout = (kb: Obj, kp: string): { layout: "jis" | "us" | "auto" | null } => {
    const uses = Array.isArray(kb.Macros) && kb.Macros.some((m: unknown) => isObj(m) && given(m.Text));
    if (given(kb.TextLayoutFiles)) warn(`${kp}.TextLayoutFiles`, "自作の出力配列の中身は、kasane-MCP では点検しません");
    if (!given(kb.TextLayout)) return { layout: "auto" };
    if (typeof kb.TextLayout !== "string") {
      err(`${kp}.TextLayout`, '"jis"、"us"、"auto" のような文字列にしてください');
      return { layout: "auto" };
    }
    const id = kb.TextLayout.trim().toLowerCase();
    if (id === "" || id === "auto") return { layout: "auto" };
    if (id === "jis" || id === "us") return { layout: id };
    if (uses) warn(`${kp}.TextLayout`, `出力配列「${kb.TextLayout}」は組み込み（jis、us）ではないので、テキストマクロの文字が打てるかを点検できません`);
    return { layout: null };
  };

  /** テキストマクロ（kasane 1.04 以上）。エディタが適用のときに断る条件を調べる。 */
  const checkTextMacro = (e: Obj, p: string, layout: "jis" | "us" | "auto" | null): void => {
    if (typeof e.Text !== "string") return void err(`${p}.Text`, "文字列にしてください");
    if (given(e.Keys) && !Array.isArray(e.Keys)) err(`${p}.Keys`, "キーコードの配列にしてください（テキストマクロでは、書かなくてよい）");
    else if (Array.isArray(e.Keys) && e.Keys.length > 0) warn(`${p}.Keys`, "Text があるので、Keys は使われません");
    if (e.Text === "") return void warn(`${p}.Text`, "中身が空のマクロです");
    for (const piece of splitText(e.Text)) danger(`${p}.Text`, piece.baseKeys ?? []);
    if (layout === null) return;
    const results = (layout === "auto" ? (["jis", "us"] as const) : [layout]).map((id) => ({ id, ...measureText(e.Text as string, id) }));
    const chars = (r: { bad: string[] }) => `「${r.bad.join("」「")}」`;
    const problem = (r: (typeof results)[number]) => (r.bad.length ? `${chars(r)}は、${r.id} の配列では打てません` : r.steps > MAX_STEPS ? `${r.id} の配列では長すぎます（${r.steps} ステップ。上限は ${MAX_STEPS} で、1 文字が 2、Shift が要る文字は 4 を使います）` : null);
    const problems = results.map(problem).filter((x): x is string => x !== null);
    if (problems.length === 0) return;
    const hint = results.some((r) => r.bad.length) ? "。かなや漢字は、テキストマクロでは打てません（ローマ字のキーを Keys に並べます）" : "";
    if (problems.length === results.length) err(`${p}.Text`, problems[0] + hint);
    else warn(`${p}.Text`, `${problems[0]}。ユーザーの Windows のキーボード配列を確かめてください`);
  };

  doc.Keyboards.forEach((kb: unknown, ki: number) => {
    const kp = `Keyboards[${ki}]`;
    if (!isObj(kb)) return err(kp, "オブジェクトにしてください");
    summary.keyboards++;

    const macroIds = new Set<number>();
    const tdIds = new Set<number>();
    const usedMacros: Array<[string, number]> = [];
    const usedTds: Array<[string, number]> = [];
    const usedLayers: Array<[string, number]> = [];
    /** キー置換の Layers（効くレイヤー）に書かれた番号。 */
    const overrideLayers: Array<[string, number]> = [];
    const note =(path: string, r: ReturnType<typeof checkTok>) => {
      if (r?.layerRef !== undefined) usedLayers.push([path, r.layerRef]);
      if (r?.macroId !== undefined) usedMacros.push([path, r.macroId]);
      if (r?.tapDanceId !== undefined) usedTds.push([path, r.tapDanceId]);
    };

    if (kb.Layers !== undefined) {
      if (!Array.isArray(kb.Layers)) err(`${kp}.Layers`, "配列にしてください");
      else {
        const seen = new Set<number>();
        kb.Layers.forEach((layer: unknown, li: number) => {
          const lp = `${kp}.Layers[${li}]`;
          if (!isObj(layer)) return err(lp, "オブジェクトにしてください");
          summary.layers++;
          const idx = layer.Index;
          if (!Number.isInteger(idx) || (idx as number) < 0 || (idx as number) >= MAX_LAYERS) err(`${lp}.Index`, `レイヤー番号は 0〜${MAX_LAYERS - 1} です`);
          else if (seen.has(idx as number)) err(`${lp}.Index`, `レイヤー ${idx} が重複しています`);
          else seen.add(idx as number);
          if (!isObj(layer.Keys)) return err(`${lp}.Keys`, '"SC_001E": "KC_B" の形のオブジェクトにしてください');
          for (const [sc, tok] of Object.entries(layer.Keys)) {
            const p = `${lp}.Keys.${sc}`;
            summary.keys++;
            if (parseRawScanCode(sc) === null) err(p, "キーの名前は SC_XXXX（16進4桁。例: SC_003A）にしてください");
            note(p, checkTok(p, tok));
            if (typeof tok === "string" && tok === "KC_TRNS") warn(p, "透過（KC_TRNS）のキーは、書かなくても同じです");
          }
        });
        if (seen.size > 0 && !seen.has(0)) warn(`${kp}.Layers`, "レイヤー 0（基本のレイヤー）がありません");
      }
    }

    const idList = (key: string, max: number, ids: Set<number>, each: (e: Obj, p: string) => void, count: () => void) => {
      const v = kb[key];
      if (v === undefined) return;
      if (!Array.isArray(v)) return err(`${kp}.${key}`, "配列にしてください");
      v.forEach((e: unknown, i: number) => {
        const p = `${kp}.${key}[${i}]`;
        if (!isObj(e)) return err(p, "オブジェクトにしてください");
        count();
        if (!Number.isInteger(e.Id) || (e.Id as number) < 0 || (e.Id as number) >= max) err(`${p}.Id`, `番号は 0〜${max - 1} です`);
        else if (ids.has(e.Id as number)) err(`${p}.Id`, `番号 ${e.Id} が重複しています`);
        else ids.add(e.Id as number);
        each(e, p);
      });
    };

    const { layout: textLayout } = checkTextLayout(kb, kp);
    idList("Macros", MAX_MACROS, macroIds, (e, p) => {
      if (given(e.Text)) return checkTextMacro(e, p, textLayout);
      if (!Array.isArray(e.Keys)) return err(`${p}.Keys`, "キーコードの配列にしてください");
      if (e.Keys.length === 0) warn(`${p}.Keys`, "中身が空のマクロです");
      let steps = 0;
      e.Keys.forEach((k: unknown, i: number) => {
        const r = checkTok(`${p}.Keys[${i}]`, k);
        restrict(`${p}.Keys[${i}]`, r, (x) => x.kind === "key" || x.kind === "modded", "キー（KC_*）か、修飾付きキー（LCTL(KC_C) など）");
        steps += r?.steps ?? 0;
      });
      if (steps > MAX_STEPS) err(`${p}.Keys`, `長すぎます（${steps} ステップ。上限は ${MAX_STEPS} で、キー 1 つが 2、修飾キー 1 つにつき 2 を使います）`);
    }, () => summary.macros++);

    const comboIds = new Set<number>();
    idList("Combos", MAX_COMBOS, comboIds, (e, p) => {
      // コンボのメンバーは、KC_ ではなくスキャンコード（SC_XXXX）で書く（エディタの読み込みがそう読む）。
      for (const f of ["Key1", "Key2"]) {
        if (typeof e[f] !== "string" || parseRawScanCode(e[f] as string) === null) err(`${p}.${f}`, "コンボのキーは SC_XXXX（16進4桁。例: SC_0024）で書きます。KC_ の名前は使えません");
      }
      if (e.Key1 !== undefined && e.Key1 === e.Key2) err(`${p}.Key2`, "コンボの2つのキーは、別のキーにしてください");
      const out = checkTok(`${p}.Output`, e.Output);
      restrict(`${p}.Output`, out, (x) => x.kind === "key" || x.kind === "modded" || x.kind === "macro", "キー（KC_*）、修飾付きキー（LCTL(KC_Z) など）、MACRO(n) のどれか");
      note(`${p}.Output`, out);
    }, () => summary.combos++);

    idList("TapDances", MAX_TAPDANCES, tdIds, (e, p) => {
      for (const f of ["SingleTap", "SingleHold", "DoubleTap", "TripleTap"]) {
        const r = checkTok(`${p}.${f}`, e[f] ?? "", { allowEmpty: true });
        if (f === "SingleHold") restrict(`${p}.${f}`, r, holdOk, "キー（KC_*）、MT(mod,kc)、LT(layer,kc)、修飾付きキー、LM(layer,mod)、MACRO(n)、TO/TG/DF/OSL(n)、空欄のどれか（押している間だけレイヤーを切り替えるなら、MO(n) の代わりに LT(n,KC_NO)）");
        else restrict(`${p}.${f}`, r, tapOk, "キー（KC_*）、修飾付きキー（LCTL(KC_C) など）、MACRO(n)、TO/TG/DF/OSL(n)、空欄のどれか");
        note(`${p}.${f}`, r);
      }
    }, () => summary.tapDances++);

    idList("KeyOverrides", MAX_KEY_OVERRIDES, new Set(), (e, p) => {
      if (typeof e.Mods !== "string" || !checkModMask(e.Mods)) err(`${p}.Mods`, "MOD_LSFT や MOD_LCTL|MOD_LSFT の形にしてください");
      restrict(`${p}.Key`, checkTok(`${p}.Key`, e.Key), (x) => x.kind === "key", "単純なキー（KC_*）");
      if (e.Physical !== undefined && typeof e.Physical !== "boolean") err(`${p}.Physical`, "true か false にしてください");
      if (e.Physical === true && doc.Version === 1) err("Version", `押した物理キーで判定するキー置換（${p}.Physical）を含むので、Version を 2 にしてください`);
      const rep = checkTok(`${p}.Replacement`, e.Replacement);
      restrict(`${p}.Replacement`, rep, (x) => ["key", "modded", "macro", "helper", "mark"].includes(x.kind ?? "") || ["OSL", "TG", "TO", "DF"].includes(x.fn ?? ""), "キー（KC_*）、修飾付きキー、MACRO(n)、OSL/TG/TO/DF(n)、HLP(n)、MARK(...) のどれか");
      note(`${p}.Replacement`, rep);
      // 効くレイヤー（kasane 1.03 以上）。省略は全レイヤーで効く。書いたときは、そのレイヤーのどれかが立っているあいだだけ効く。
      if (e.Layers !== undefined) {
        if (!Array.isArray(e.Layers)) err(`${p}.Layers`, "レイヤー番号（0〜15）の配列にしてください。例: [1]。全レイヤーで効かせるときは、項目ごと省きます");
        else if (e.Layers.length === 0) warn(`${p}.Layers`, "空の配列は、全レイヤーで効く（項目を省いたのと同じ）になります。書かなくて構いません");
        else {
          e.Layers.forEach((n: unknown, i: number) => {
            if (!Number.isInteger(n) || (n as number) < 0 || (n as number) >= MAX_LAYERS) err(`${p}.Layers[${i}]`, `効くレイヤーは 0〜${MAX_LAYERS - 1} の整数です`);
            else overrideLayers.push([`${p}.Layers[${i}]`, n as number]);
          });
        }
      }
    }, () => summary.keyOverrides++);

    // チャタリング防止（kasane 1.04 以上）。キーは、コンボと同じくスキャンコードで書く。
    const debounceKeys = new Set<number>();
    idList("Debounces", MAX_DEBOUNCES, new Set(), (e, p) => {
      const sc = typeof e.Key === "string" ? parseRawScanCode(e.Key) : null;
      if (sc === null) err(`${p}.Key`, "キーは SC_XXXX（16進4桁。例: SC_001E）で書きます。KC_ の名前は使えません");
      else if (sc >> 8 === 0xe1) err(`${p}.Key`, "Pause キーには使えません");
      else if (e.Disabled !== true) {
        if (debounceKeys.has(sc)) err(`${p}.Key`, "同じキーが、2 件以上で登録されています");
        debounceKeys.add(sc);
      }
      if (!Number.isInteger(e.TimeMs) || (e.TimeMs as number) < DEBOUNCE_MS.min || (e.TimeMs as number) > DEBOUNCE_MS.max) err(`${p}.TimeMs`, `時間は ${DEBOUNCE_MS.min}〜${DEBOUNCE_MS.max} の整数（ms）です`);
    }, () => summary.debounces++);

    // かな配列（kasane 1.04 以上）。キーボードに置けるかな配列は、NICOLA を含めて 1 つだけ。
    if (given(kb.KanaLayout)) {
      const p = `${kp}.KanaLayout`;
      if (given(kb.Nicola)) err(p, "Nicola と KanaLayout の両方があります。置けるかな配列は 1 つなので、どちらかを消してください");
      const kana = validateKanaLayout(kb.KanaLayout, p, err, warn, danger);
      summary.kanaEntries += kana.entries;
      if (kana.enabled && kana.layer !== null && kana.layer !== 0 && !usedLayers.some(([, n]) => n === kana.layer))
        warn(`${p}.Layer`, `レイヤー ${kana.layer} が有効な間だけ働きますが、このファイルに、そのレイヤーへ切り替えるキーがありません。読み込んだあと、エディタの「設定...」の「かな配列」タブで「IME 連動」を使うよう、ユーザーに伝えてください`);
    }
    if (given(kb.Nicola)) warn(`${kp}.Nicola`, "NICOLA（親指シフト）の設定は、kasane-MCP では点検しません。エディタで確かめてください");

    if (Array.isArray(kb.Layers) && kb.Layers.length > 0) {
      const count = Math.max(...kb.Layers.map((l: unknown) => (isObj(l) && Number.isInteger(l.Index) ? (l.Index as number) + 1 : 0)));
      for (const [p, n] of usedLayers) if (n >= count) warn(p, `レイヤー ${n} へ切り替えますが、このファイルにレイヤー ${n} がありません（読み込むと、レイヤーが足りない旨の注意が出ます）`);
      // 無いレイヤーを条件にしたキー置換は、エディタの読み込みで、そのレイヤーが外される。全部外れると、そのキー置換は読み込まれない。
      for (const [p, n] of overrideLayers) if (n >= count) err(p, `効くレイヤー ${n} が、このファイルにありません（Layers にレイヤー ${n} を足すか、番号を直してください。エディタは、無いレイヤーを外し、全部外れたキー置換は読み込みません）`);
    }
    // ヘルパー（アプリ別レイヤー、文字列入力、プログラムの起動など）は、この MCP では作らず、点検もしない。
    if (kb.Helper !== undefined) {
      warn(`${kp}.Helper`, "ヘルパーの設定（プログラムの起動、文字列の入力、アプリ別レイヤーなど）は、kasane-MCP では点検できません。起動や入力を伴う動作なので、エージェントは書かず、エディタで作って確かめてください");
    }
    for (const [p, id] of usedMacros) if (!macroIds.has(id)) warn(p, `MACRO(${id}) を使っていますが、このキーボードにマクロ ${id} の定義がありません`);
    for (const [p, id] of usedTds) if (!tdIds.has(id)) warn(p, `TAPDANCE(${id}) を使っていますが、このキーボードにタップダンス ${id} の定義がありません`);
  });

  for (const d of dangerSeen) {
    const [path, key] = d.split(": ");
    warn(path, `${key} は、電源・スリープに関わるキーです。OS の設定によっては、押すだけでシャットダウンや休止になります。本当に必要な場合だけ使ってください`);
  }

  return finish(issues, summary);
}

function finish(issues: Issue[], summary: ValidationResult["summary"]): ValidationResult {
  const errors = issues.filter((i) => i.level === "error");
  const result: ValidationResult = { ok: errors.length === 0, errors, warnings: issues.filter((i) => i.level === "warning"), summary };
  // 最上位の項目が足りない・違うときは、書式の説明とひな形のありかを添える。
  if (errors.some((e) => ["", "Format", "Version", "Scope", "Keyboards"].includes(e.path))) result.hint = FORMAT_HINT;
  return result;
}
