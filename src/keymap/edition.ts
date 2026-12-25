import type { KeymapTool, LicenseStatus } from "../adapters/keymaptool.js";

/**
 * 設定が、どのキーボードに効くか。フリー版は、設定が全キーボードで 1 つだけで、キーボードごとに分けられない。
 * 版が分からないとき（KeymapTool が無い、読めない、ライセンスが無効）は unknown にし、分けられるとは言わない。
 */
export type Edition = "free" | "unrestricted" | "unknown";

export interface Sharing {
  edition: Edition;
  /** 接続中のキーボードの台数。読めなければ null。 */
  keyboards: number | null;
  /** 接続中のキーボードの型番の種類。読めなければ null。 */
  models: number | null;
}

export const UNKNOWN_SHARING: Sharing = { edition: "unknown", keyboards: null, models: null };

export const editionOf = (license: LicenseStatus | null): Edition => license?.edition ?? "unknown";

/** ライセンスの版だけを読む。読めなくても失敗しない。 */
export async function readEdition(tool: KeymapTool): Promise<Edition> {
  return editionOf(await tool.licenseStatus().catch(() => null));
}

export async function readSharing(tool: KeymapTool): Promise<Sharing> {
  if (tool.exe === null) return UNKNOWN_SHARING;
  const [edition, list] = await Promise.all([readEdition(tool), tool.list().catch(() => null)]);
  if (!list) return { edition, keyboards: null, models: null };
  return { edition, keyboards: list.devices.length, models: new Set(list.devices.map((d) => d.modelKey ?? d.hardwareId)).size };
}

/** 読み取りの結果に添える、フリー版の注意。 */
export const FREE_NOTE = "フリー版です。設定は、すべてのキーボードで共通です（キーボードごとの設定はできません）。";

/** 作った設定が、どのキーボードに効くか。ユーザーに、そのまま伝える文。 */
export function sharingNote(s: Sharing): string {
  switch (s.edition) {
    case "free":
      return `フリー版なので、適用すると、接続中のすべてのキーボード${s.keyboards !== null && s.keyboards > 1 ? `（${s.keyboards} 台）` : ""}に同じ設定が入ります。後から挿したキーボードも、同じ設定で動きます。1 台だけに効かせることはできません。`;
    case "unrestricted":
      return "エディタで選んでいるキーボードに入ります。設定の共有範囲が同じキーボード（既定では、同じ型番のキーボード）にも、同じ設定が入ります。";
    default:
      return "ライセンスの版を確かめられませんでした。フリー版の場合は、適用すると、接続中のすべてのキーボードに同じ設定が入り、1 台だけに効かせることはできません。";
  }
}

/** 設定ファイルの中身と、つないでいるキーボードから、共有についての注意を作る。 */
export function sharingWarnings(s: Sharing, keyboardsInFile: number): string[] {
  const out: string[] = [];
  if (keyboardsInFile > 1 && s.edition !== "unrestricted")
    out.push(`このファイルには、キーボードの設定が ${keyboardsInFile} 件入っています。${s.edition === "free" ? "フリー版では" : "フリー版の場合は"}、キーボードごとに使い分けられず、効くのはメインのキーボードに読み込んだ 1 件だけです。1 件にまとめてください。`);
  if (s.edition === "free" && s.models !== null && s.models > 1)
    out.push(`型番の違うキーボードが ${s.models} 種類つながっています。同じ割り当てがすべてに効くので、配列の違うキーボード（JIS と US、テンキーなど）では、意図しないキーが変わることがあります。このまま進めてよいか、ユーザーに確かめてください。`);
  return out;
}

/** 「キーボードに適用(ON)」の手順に添える文。 */
export function applyNote(edition: Edition): string {
  switch (edition) {
    case "free":
      return "フリー版なので、接続中のすべてのキーボードに、同じ設定が入る。";
    case "unrestricted":
      return "設定を共有しているキーボードがあれば、そのキーボードにも同じ設定が入る。";
    default:
      return "フリー版の場合は、接続中のすべてのキーボードに、同じ設定が入る。";
  }
}
