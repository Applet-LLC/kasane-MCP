import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * KeymapTool.exe の読み取り系コマンドだけを、許可リスト方式で起動する。
 * KeymapTool は --json を持たず、出力は平文なので、パーサーはこのファイルに閉じ込める。
 */

/** 読み取りだけのコマンド（デバイスを指定するもの）。書き込み系（--set-*、--on、--off、--apply* など）は入れない。 */
export const DEVICE_READ_COMMANDS = ["--get", "--get-layer-state", "--get-features", "--get-scope", "--get-config", "--get-debounce"] as const;
export type DeviceReadCommand = (typeof DEVICE_READ_COMMANDS)[number];

/** 読み取りだけのコマンド（デバイスを指定しないもの。ドライバ全体の状態）。kasane 1.03 で追加された。 */
export const GLOBAL_READ_COMMANDS = ["--license-status", "--priority-status"] as const;
export type GlobalReadCommand = (typeof GLOBAL_READ_COMMANDS)[number];

const UNIQ_ID = /^[0-9A-Fa-f]{1,8}$/;

export type RunResult = { ok: true; stdout: string } | { ok: false; error: string; stdout: string };

export type Runner = (exe: string, args: string[]) => Promise<RunResult>;

export const defaultRunner: Runner = (exe, args) =>
  new Promise((resolve) => {
    execFile(exe, args, { timeout: 10_000, windowsHide: true, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) resolve({ ok: false, error: (stderr || error.message).trim(), stdout: stdout ?? "" });
      else resolve({ ok: true, stdout });
    });
  });

export function locateKeymapTool(home: string | null, env: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = [env.KASANE_KEYMAPTOOL, home ? path.join(home, "KeymapTool.exe") : undefined];
  return candidates.find((c): c is string => !!c && existsSync(c)) ?? null;
}

export class KeymapToolError extends Error {}

export class KeymapTool {
  constructor(
    readonly exe: string | null,
    private readonly run: Runner = defaultRunner,
  ) {}

  private async exec(args: string[]): Promise<string> {
    if (!this.exe) throw new KeymapToolError("KeymapTool.exe が見つかりません。kasane をインストールするか、環境変数 KASANE_HOME を設定してください。");
    const r = await this.run(this.exe, args);
    // 引数が足りないときなどは、使い方を出して終わる。見た目で判定する。
    if (!r.ok) throw new KeymapToolError(`KeymapTool の実行に失敗しました: ${r.error || "終了コードが 0 ではありません"}`);
    if (r.stdout.startsWith("Usage:")) throw new KeymapToolError("KeymapTool が引数を受け付けませんでした（使い方が表示されました）。");
    return r.stdout;
  }

  async list(): Promise<DeviceList> {
    return parseList(await this.exec(["--list"]));
  }

  /** ドライバ全体の状態を読む。1.03 より古いドライバでは、KeymapToolError になる。 */
  async globalRead(cmd: GlobalReadCommand): Promise<string> {
    if (!(GLOBAL_READ_COMMANDS as readonly string[]).includes(cmd)) throw new KeymapToolError(`許可されていないコマンドです: ${cmd}`);
    return this.exec([cmd]);
  }

  async licenseStatus() {
    return parseLicenseStatus(await this.globalRead("--license-status"));
  }
  async priorityStatus() {
    return parsePriorityStatus(await this.globalRead("--priority-status"));
  }

  async deviceRead(cmd: DeviceReadCommand, uniqId: string): Promise<string> {
    if (!(DEVICE_READ_COMMANDS as readonly string[]).includes(cmd)) throw new KeymapToolError(`許可されていないコマンドです: ${cmd}`);
    if (!UNIQ_ID.test(uniqId)) throw new KeymapToolError("UniqId は 16進数の最大8桁です（例: 55F70000）");
    return this.exec([cmd, uniqId]);
  }

  async layerState(id: string) {
    return parseLayerState(await this.deviceRead("--get-layer-state", id));
  }
  async features(id: string) {
    return parseFeatures(await this.deviceRead("--get-features", id));
  }
  async scope(id: string) {
    return parseScope(await this.deviceRead("--get-scope", id));
  }
  async config(id: string) {
    return parseConfig(await this.deviceRead("--get-config", id));
  }
  /** チャタリング防止。1.04 より古いドライバでは、KeymapToolError になる。 */
  async debounce(id: string) {
    return parseDebounce(await this.deviceRead("--get-debounce", id));
  }
  async keymap(id: string) {
    return parseKeymap(await this.deviceRead("--get", id));
  }
}

// ---- パーサー（実機の出力を、そのまま test/fixtures に置いて試す） ----

export interface Device {
  uniqId: string;
  hasLayerMap: boolean;
  enabled: boolean;
  activeLayerMask: string;
  hardwareId: string;
  instanceKey?: string;
  modelKey?: string;
  binding?: string;
}
export interface DeviceList {
  deviceCount: number;
  devices: Device[];
  /** キーボードが 0 台のときの、考えられる原因。ライセンスが有効でないと、ドライバは何も一覧に出さない。 */
  emptyHint?: string;
}

function kv(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of line.matchAll(/(\w+)=(\S+)/g)) out[m[1]] = m[2];
  return out;
}

export function parseList(text: string): DeviceList {
  const lines = text.split(/\r?\n/);
  const countMatch = /DeviceCount=(\d+)/.exec(text);
  const devices: Device[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*UniqId=/.test(lines[i])) continue;
    const a = kv(lines[i]);
    const b = /^\s*InstanceKey=/.test(lines[i + 1] ?? "") ? kv(lines[i + 1]) : {};
    devices.push({
      uniqId: a.UniqId,
      hasLayerMap: a.HasLayerMap === "1",
      enabled: a.Enabled === "1",
      activeLayerMask: a.ActiveLayerMask ?? "",
      hardwareId: a.HardwareId ?? "",
      instanceKey: b.InstanceKey,
      modelKey: b.ModelKey,
      binding: b.Binding,
    });
  }
  const result: DeviceList = { deviceCount: countMatch ? Number(countMatch[1]) : devices.length, devices };
  if (result.deviceCount === 0) {
    result.emptyHint = "キーボードが 0 台です。ライセンスが有効でない（ドライバは、ライセンスが有効でないと何も一覧に出さない）、ドライバが読み込まれていない、起動した直後、のいずれかです。kasane_get_license_status で、ライセンスの状態を確かめてください。";
  }
  return result;
}

export type LicenseState = "valid" | "provisional" | "invalid";

export interface LicenseStatus {
  state: LicenseState | null;
  /** 「provisional」は、前回は有効で、起動してからまだ確かめていない状態。 */
  stateDetail: string | null;
  flags: string | null;
  /** フリー版（接続中の全キーボードに同じ設定が入る。キーボードごとの設定はできない）。 */
  globalOnly: boolean;
  /**
   * free: フリー版。unrestricted: サブスク・Pro・評価版のどれか（ドライバは区別しない）。
   * 状態が invalid のときは、版は分からない（null）。
   */
  edition: "free" | "unrestricted" | null;
  /** フリー版のときだけ。キーボードごとに、設定が効くか（保存先が global か）。 */
  keyboards: Array<{ uniqId: string; scope: string | null; remapped: boolean | null }>;
}

/** KeymapTool --license-status の出力（1.03 以上）。 */
export function parseLicenseStatus(text: string): LicenseStatus {
  const st = /^License:\s*(.+)$/m.exec(text)?.[1].trim() ?? null;
  const state: LicenseState | null = st === null ? null : st.startsWith("valid") ? "valid" : st.startsWith("provisional") ? "provisional" : st.startsWith("invalid") ? "invalid" : null;
  const flagsLine = /^Flags:\s*(0x[0-9A-Fa-f]+)(.*)$/m.exec(text);
  const edLine = /^Edition:\s*(.+)$/m.exec(text)?.[1].trim();
  const keyboards: LicenseStatus["keyboards"] = [];
  for (const m of text.matchAll(/^\s*UniqId=(\w+)\s+scope=(\S+)(?:\s+(remapped|pass-through))?/gm)) {
    keyboards.push({ uniqId: m[1], scope: m[2] === "?" ? null : m[2], remapped: m[3] === undefined ? null : m[3] === "remapped" });
  }
  return {
    state,
    stateDetail: st,
    flags: flagsLine?.[1] ?? null,
    globalOnly: /global-only/.test(flagsLine?.[2] ?? ""),
    edition: edLine === undefined ? null : edLine.startsWith("Free") ? "free" : "unrestricted",
    keyboards,
  };
}

export interface PriorityKeyboard {
  uniqId: string;
  /** 優先キーボードの設定のために、いま止められている（入力が届かない）。 */
  suppressed: boolean;
  internal: boolean;
  virtual: boolean;
  /** 今、入力に使われている。 */
  inUse: boolean;
  /** 許可リスト・優先順位の何番目か。 */
  entry: number | null;
  instanceId: string | null;
  modelId: string | null;
  containerId: string | null;
}

export interface PriorityStatus {
  policy: { enabled: boolean; mode: string | null; allowInternal: boolean; entryCount: number } | null;
  entries: Array<{ index: number; match: "model" | "instance"; id: string }>;
  keyboards: PriorityKeyboard[];
}

/** KeymapTool --priority-status の出力（1.03 以上）。 */
export function parsePriorityStatus(text: string): PriorityStatus {
  const p = /^Policy:\s*Enabled=(\d+)\s+Mode=(\w+)(\s+allow-internal)?\s+EntryCount=(\d+)/m.exec(text);
  const entries: PriorityStatus["entries"] = [];
  const keyboards: PriorityKeyboard[] = [];
  let cur: PriorityKeyboard | null = null;
  for (const line of text.split(/\r?\n/)) {
    const e = /^\s*\[(\d+)\]\s+(model|instance):(.*)$/.exec(line);
    if (e) {
      entries.push({ index: Number(e[1]), match: e[2] as "model" | "instance", id: e[3].trim() });
      continue;
    }
    const k = /^\s*UniqId=(\w+)\s+(SUPPRESSED|passing)(.*)$/.exec(line);
    if (k) {
      const rest = k[3];
      cur = {
        uniqId: k[1],
        suppressed: k[2] === "SUPPRESSED",
        internal: /\binternal\b/.test(rest),
        virtual: /\bvirtual\b/.test(rest),
        inUse: /\bin-use\b/.test(rest),
        entry: /\bentry=(\d+)/.exec(rest)?.[1] === undefined ? null : Number(/\bentry=(\d+)/.exec(rest)![1]),
        instanceId: null,
        modelId: null,
        containerId: null,
      };
      keyboards.push(cur);
      continue;
    }
    const f = /^\s+(instance|model|container):(.*)$/.exec(line);
    if (f && cur) {
      if (f[1] === "instance") cur.instanceId = f[2].trim();
      else if (f[1] === "model") cur.modelId = f[2].trim();
      else cur.containerId = f[2].trim();
    }
  }
  return {
    policy: p ? { enabled: p[1] === "1", mode: p[2], allowInternal: !!p[3], entryCount: Number(p[4]) } : null,
    entries,
    keyboards,
  };
}

export function parseLayerState(text: string) {
  const a = kv(text);
  return {
    uniqId: a.UniqId,
    seq: Number(a.Seq),
    effective: a.Effective,
    active: /Active=(0x[0-9A-Fa-f]+)/.exec(text)?.[1],
    app: /App=(0x[0-9A-Fa-f]+)/.exec(text)?.[1],
    layerMap: a.LayerMap === "ON",
    // KeymapTool の表記は NICOLA= のままだが、1.04 からは、NICOLA を含むかな配列全般の判定が有効か。
    kanaLayout: a.NICOLA === "ON",
  };
}

export function parseFeatures(text: string) {
  const a = kv(text);
  return { uniqId: a.UniqId, macro: a.Macro === "1", combo: a.Combo === "1", tapDance: a.TapDance === "1", keyOverride: a.KeyOverride === "1" };
}

export function parseScope(text: string) {
  const a = kv(text);
  return { uniqId: a.UniqId, instanceKey: a.InstanceKey, modelKey: a.ModelKey, binding: a.Binding };
}

export function parseConfig(text: string) {
  const a = kv(text);
  return {
    uniqId: a.UniqId,
    tapTermMs: Number(a.TapTermMs),
    comboTermMs: Number(a.ComboTermMs),
    tapDanceTermMs: Number(a.TapDanceTermMs),
    mode: a.mode,
    quicktap: a.quicktap,
    ttcount: a.ttcount === undefined ? undefined : Number(a.ttcount),
    /** 離した修飾キーを、押し直すまでの待ち（"600ms"、"off" など。1.04 以上）。 */
    repress: a.repress,
  };
}

export interface DebounceEntry {
  id: number;
  /** 対象の物理キーのスキャンコード（"0x001E"）。 */
  scanCode: string;
  timeMs: number;
  /** 捨てた押下の数。 */
  dropped: number;
  /** 捨てた押下の、いちばん短い間隔（ms）。まだ捨てていなければ null。 */
  shortestMs: number | null;
}

/** KeymapTool --get-debounce の出力（1.04 以上）。 */
export function parseDebounce(text: string): DebounceEntry[] {
  return text
    .split(/\r?\n/)
    .filter((l) => /^Id=\d+ ScanCode=/.test(l))
    .map((l) => {
      const a = kv(l);
      return { id: Number(a.Id), scanCode: a.ScanCode, timeMs: Number(a.TimeMs), dropped: Number(a.Dropped), shortestMs: a.ShortestMs === undefined ? null : Number(a.ShortestMs) };
    });
}

export const ACTION_TYPES: Record<number, string> = {
  0: "none", 1: "transparent", 2: "key", 3: "MO", 4: "TG", 5: "DF", 6: "OSL", 7: "OSM", 8: "MT", 9: "LT", 10: "MACRO",
  11: "HLP", 12: "TAPDANCE", 13: "modded-key", 14: "LM", 15: "TO", 16: "TT", 17: "MARK",
};

export interface KeymapEntry {
  /** 元のキー（物理スキャンコード）。 */
  source: string;
  layers: Array<{ layer: number; type: string; typeCode: number; param1: number; param2: string }>;
}

export function parseKeymap(text: string) {
  const head = /UniqId=(\w+) BlobLength=(\d+)/.exec(text);
  const dims = /Layers=(\d+) KeyCount=(\d+)/.exec(text);
  const entries: KeymapEntry[] = [];
  let cur: KeymapEntry | null = null;
  for (const line of text.split(/\r?\n/)) {
    const s = /^\s*\[\d+\]\s+SourceScanCode=(0x[0-9A-Fa-f]+)/.exec(line);
    if (s) {
      cur = { source: s[1], layers: [] };
      entries.push(cur);
      continue;
    }
    const l = /^\s*L(\d+):\s+Type=(\d+)\s+Param1=(\d+)\s+Param2=(0x[0-9A-Fa-f]+)/.exec(line);
    if (l && cur) {
      const typeCode = Number(l[2]);
      cur.layers.push({ layer: Number(l[1]), type: ACTION_TYPES[typeCode] ?? `unknown(${typeCode})`, typeCode, param1: Number(l[3]), param2: l[4] });
    }
  }
  return {
    uniqId: head?.[1],
    blobLength: head ? Number(head[2]) : undefined,
    layerCount: dims ? Number(dims[1]) : undefined,
    keyCount: dims ? Number(dims[2]) : entries.length,
    entries,
  };
}
