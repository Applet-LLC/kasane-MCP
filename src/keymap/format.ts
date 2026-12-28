/**
 * 設定ファイル（*.kasane.json）の書式の説明と、動く例。
 * エージェントが、検証のエラーに頼らず、最初から正しい形で書けるようにするためのもの。
 * 書式は kasane の PortableFormat（Format="kasane-export"、Version 1 か 2）。
 * 例の中身は docs/examples/*.kasane.json と同じ（test/examples.test.ts が一致を確かめる）。
 */

import { OTHER_SOFTWARE_GUIDE } from "./othersoftware.js";

export interface FormatExample {
  name: string;
  description: string;
  file: string;
  keymap: Record<string, unknown>;
}

export const EXAMPLES: FormatExample[] = [
  {
    name: "キーの入れ替え",
    description: "Caps Lock と左 Ctrl を入れ替える。レイヤー 0 のキーを書き換えるだけの、いちばん単純な形。",
    file: "capslock-ctrl-swap.kasane.json",
    keymap: {
      Format: "kasane-export",
      Version: 1,
      Scope: "Keyboard",
      Keyboards: [
        {
          Name: "Caps Lock と左 Ctrl を入れ替える",
          Layers: [{ Index: 0, Keys: { SC_003A: "KC_LCTL", SC_001D: "KC_CAPSLOCK" } }],
        },
      ],
    },
  },
  {
    name: "キーの列の出力（マクロ）とキー置換",
    description: "Ctrl+1 を押すと、マクロ 0（ローマ字で ありがとうございます）を打つ。Macros と KeyOverrides を使う形。レイヤーは書かない。",
    file: "ctrl1-macro.kasane.json",
    keymap: {
      Format: "kasane-export",
      Version: 1,
      Scope: "Keyboard",
      Keyboards: [
        {
          Name: "Ctrl+1 で「ありがとうございます」と打つ",
          Macros: [{ Id: 0, Keys: ["KC_A", "KC_R", "KC_I", "KC_G", "KC_A", "KC_T", "KC_O", "KC_U", "KC_G", "KC_O", "KC_Z", "KC_A", "KC_I", "KC_M", "KC_A", "KC_S", "KC_U"] }],
          MacroNames: { "0": "ありがとうございます" },
          KeyOverrides: [{ Id: 0, Mods: "MOD_LCTL", Key: "KC_1", Replacement: "MACRO(0)" }],
        },
      ],
    },
  },
  {
    name: "複数のレイヤー",
    description: "Space を押している間だけレイヤー 1 に切り替わり、H J K L が矢印キーになる。LT(1, KC_SPC) と、レイヤー 1 の Keys を使う形。",
    file: "space-arrows.kasane.json",
    keymap: {
      Format: "kasane-export",
      Version: 1,
      Scope: "Keyboard",
      Keyboards: [
        {
          Name: "Space を押しながら H J K L で矢印キー",
          Layers: [
            { Index: 0, Keys: { SC_0039: "LT(1, KC_SPC)" } },
            { Index: 1, Keys: { SC_0023: "KC_LEFT", SC_0024: "KC_DOWN", SC_0025: "KC_UP", SC_0026: "KC_RIGHT" } },
          ],
        },
      ],
    },
  },
  {
    name: "効くレイヤーを限ったキー置換",
    description:
      "Space を押している間（レイヤー 1）だけ、Ctrl+L を Ctrl+PageUp にする。キー置換の Layers に [1] を書くと、レイヤー 1 が立っているあいだだけ効く。Layers を書かないキー置換は、全レイヤーで効く。",
    file: "layer-override.kasane.json",
    keymap: {
      Format: "kasane-export",
      Version: 1,
      Scope: "Keyboard",
      Keyboards: [
        {
          Name: "Space を押している間だけ、Ctrl+L を Ctrl+PageUp にする",
          Layers: [
            { Index: 0, Keys: { SC_0039: "LT(1, KC_SPC)" } },
            { Index: 1, Keys: {} },
          ],
          KeyOverrides: [{ Id: 0, Mods: "MOD_LCTL", Key: "KC_L", Replacement: "LCTL(KC_PGUP)", Layers: [1] }],
        },
      ],
    },
  },
  {
    name: "決まった文字列を打つ（テキストマクロ。kasane 1.04 以上）",
    description: "Ctrl+2 を押すと、user@example.com と打って Enter を押す。Macros の Text に、打ちたい文字をそのまま書く。キーは {KC_ENTER} のように混ぜる。",
    file: "text-macro.kasane.json",
    keymap: {
      "Format": "kasane-export",
      "Version": 1,
      "Scope": "Keyboard",
      "Keyboards": [
        {
          "Name": "Ctrl+2 でメールアドレスを打つ",
          "Macros": [
            {
              "Id": 0,
              "Text": "user@example.com{KC_ENTER}"
            }
          ],
          "MacroNames": {
            "0": "メールアドレス"
          },
          "KeyOverrides": [
            {
              "Id": 0,
              "Mods": "MOD_LCTL",
              "Key": "KC_2",
              "Replacement": "MACRO(0)"
            }
          ]
        }
      ]
    },
  },
  {
    name: "押した物理キーで判定するキー置換（kasane 1.04 以上）",
    description: "JIS キーボードを、キーボード配列が US の Windows で使うとき、^ のキーを刻印どおりにする。そのままだと = が出るので LSFT(KC_6) を割り当て、Shift を押したときは ~ にする。Physical を true にすると、出るキーが同じ数字の 6 のキーには効かない。Physical を使うファイルは、Version を 2 にする。",
    file: "physical-override.kasane.json",
    keymap: {
      "Format": "kasane-export",
      "Version": 2,
      "Scope": "Keyboard",
      "Keyboards": [
        {
          "Name": "^ のキーを刻印どおりにする（JIS キーボード、US 配列の Windows）",
          "Layers": [
            {
              "Index": 0,
              "Keys": {
                "SC_000D": "LSFT(KC_6)"
              }
            }
          ],
          "KeyOverrides": [
            {
              "Id": 0,
              "Mods": "MOD_LSFT",
              "Key": "KC_EQUAL",
              "Physical": true,
              "Replacement": "LSFT(KC_GRAVE)"
            }
          ]
        }
      ]
    },
  },
  {
    name: "チャタリング防止（kasane 1.04 以上）",
    description: "A のキーを離してから 30ms より短い間隔で来た押下を捨てる。1 回押しただけで 2 回入力されるキーに使う。",
    file: "debounce.kasane.json",
    keymap: {
      "Format": "kasane-export",
      "Version": 1,
      "Scope": "Keyboard",
      "Keyboards": [
        {
          "Name": "A のキーのチャタリング防止",
          "Debounces": [
            {
              "Id": 0,
              "Key": "SC_001E",
              "TimeMs": 30
            }
          ]
        }
      ]
    },
  },
];

export const FORMAT_REFERENCE = `# kasane の設定ファイル（*.kasane.json）の書式

kasane_create_keymap_file と kasane_validate_keymap に渡す設定の形です。読み込むのは、kasane のエディタの「エクスポート／インポート...」です。kasane 1.04 以上に対応しています。

**設定が効くキーボード**: ファイルの設定は、エディタで選んでいるキーボードに入る。フリー版では、適用すると、接続中のすべてのキーボードに同じ設定が入り、キーボードごとに分けられない。レイヤー、マクロ、チャタリング防止、かな配列など、ここに書いた項目はすべて同じ扱い。

## 最上位（4 項目すべて必須）

- Format: 文字列 "kasane-export" に固定。
- Version: 数値 1。Physical のキー置換を含むときだけ 2。
- Scope: "Keyboard"（設定 1 組）、"Layer"、"All" のいずれか。通常は "Keyboard"。「1 台だけに効かせる」という意味ではない。
- Keyboards: 設定の配列。**通常は 1 つだけ書く**。フリー版では、2 つ以上書いても使い分けられない。

## Keyboards の各要素（書く項目だけ書く。書かない項目は、読み込んでも変わらない）

- Name: 画面に出す名前（任意）。UniqId と HardwareId は書かなくてよい（エディタで選んでいるキーボードに入る）。
- Layers: レイヤーの配列。{ "Index": 0〜15, "Keys": { "SC_003A": "KC_LCTL", ... } }。
  - Keys のキー（左側）は、押す物理キーの位置を表すスキャンコード SC_XXXX（16 進 4 桁）。右側は割り当てる動作。
  - レイヤー 0 が基本のレイヤー。変えたいキーだけを書く（書かないキーは、そのまま）。透過（KC_TRNS）は書かない。
  - Index が重複してはいけない。MO(1) などで使うレイヤーは、Layers に含める。
- Macros: [{ "Id": 0〜127, "Keys": ["KC_H", "KC_I", "LCTL(KC_C)"] }]。キーを順に打つ。1 つにつき 64 ステップまで（キー 1 つで 2 ステップ、修飾 1 つにつきさらに 2）。日本語の文字は入れられない（ローマ字のキーで書く）。中身に置けるのは、キー（KC_*）と修飾付きキー（LCTL(KC_C) など）だけ。
  - テキストマクロ（kasane 1.04 以上）: Keys の代わりに "Text": "user@example.com{KC_ENTER}" と、打ちたい文字をそのまま書く。決まった英数字や記号を打つときは、これを使う。{KC_ENTER}、{LCTL(KC_V)} のように、{} でキーを混ぜられる。改行は Enter、タブは Tab になる。かなや漢字は打てない。長さは 64 ステップまでで、1 文字が 2、Shift が要る文字（大文字や多くの記号）は 4 を使う。IME が ON のときは、入力が IME に渡る。
  - TextLayout（Keyboards の要素に書く。任意）: 文字をどのキーで打つかを決める、Windows のキーボード配列。"jis"、"us"、"auto"（既定。エディタのレイアウトから決まる）。「追加」で読み込むと、ファイルの TextLayout は使われず、今の設定のものが使われる。
- Combos: [{ "Id": 0〜15, "Key1": "SC_0024", "Key2": "SC_0025", "Output": "KC_ESC" }]。2 つのキーの同時押し。Key1 と Key2 は、KC_ ではなく SC_XXXX で書く。Output に置けるのは、キー（KC_*）、修飾付きキー、MACRO(n) だけ。
- TapDances: [{ "Id": 0〜15, "SingleTap": "KC_A", "SingleHold": "", "DoubleTap": "KC_B", "TripleTap": "" }]。使わない欄は "" にする。置ける動作は欄ごとに違う。SingleTap・DoubleTap・TripleTap は、キー（KC_*）、修飾付きキー、MACRO(n)、TO/TG/DF/OSL(n)、空欄だけ。SingleHold（長押し）は、それらに加えて MT(mod,kc)、LT(layer,kc)、LM(layer,mod) も置ける。**MO(n)、TT(n)、OSM などは、どの欄にも置けない**（エディタが適用のときに断る）。長押しに置いた TO/TG/DF/OSL は、長押しが決まったときに 1 回だけ働き、離しても戻らない。押している間だけレイヤーを切り替えたいときは、LT(n,KC_NO) を使う。
- KeyOverrides: [{ "Id": 0〜127, "Mods": "MOD_LCTL", "Key": "KC_1", "Replacement": "MACRO(0)" }]。Mods は MOD_LSFT、MOD_LCTL|MOD_LSFT のように書く。Key は、レイヤーで解決した後の出力キー（単純な KC_* だけ）。Replacement に置けるのは、キー、修飾付きキー、MACRO(n)、OSL/TG/TO/DF(n)、HLP(n)、MARK(...) だけ。MO(n)、LM、OSM、MT、LT は置けない。
  - "Layers": [1]（任意）: 列挙したレイヤーのどれかが立っているあいだだけ、このキー置換が効く。書かない（または省く）と、全レイヤーで効く。番号は 0〜15 で、同じファイルの Layers に、そのレイヤーを含める（無いレイヤーは、エディタが外し、全部外れたキー置換は読み込まない）。条件つきのキー置換が、条件なしより優先され、条件つき同士は、上のレイヤーが勝つ。
  - "Physical": true（任意。kasane 1.04 以上）: Key を、出力キーではなく、押したキー自身と比べる。同じキーを出す物理キーが 2 つあり、片方だけを置き換えたいときに使う。Physical でないキー置換より優先される。使うときは、最上位の Version を 2 にする。
- Debounces（チャタリング防止。kasane 1.04 以上）: [{ "Id": 0〜15, "Key": "SC_001E", "TimeMs": 30 }]。離してから TimeMs（5〜200）より短い間隔で来た、同じキーの押下を捨てる。Key は SC_XXXX で書く。1 つのキーに 1 件だけ。Pause には使えない。リマップが OFF の間も働く。
- KanaLayout: NICOLA 以外のかな配列（kasane 1.04 以上）。同時打鍵や前置キーで、かなを打つ配列。**置けるかな配列は、NICOLA を含めて 1 つだけ**。「追加」で読み込むと、今の設定にかな配列も NICOLA も無いときだけ入る。DvorakJ の配列ファイルがあるときは、項目を書き起こさず、エディタのインポートを勧める（「他のソフトの設定をもとにするとき」）。
  - 例（抜粋）: { "Name": "例", "Mode": "release", "Layer": 1, "Keys": [{ "Key": "KC_F" }, { "Key": "KC_J" }], "Entries": [{ "Keys": ["KC_F"], "Output": "か" }, { "Keys": ["KC_F", "KC_J"], "Output": "が" }] }
  - Mode: "press"（押下式。NICOLA と同じ判定。既定）か "release"（離鍵式。DvorakJ と同じ判定）。Output: "romaji"（既定）か "jis-kana"。ユーザーの IME の入力方式に合わせる。Layer（既定 1）が有効な間だけ働く。レイヤーは、エディタの「設定...」の「かな配列」タブの「IME 連動」で切り替えるのが普通。
  - Keys: 配列が使うキー（128 個まで）。"Key": "KC_F"。押下式の親指キーは "Thumb": "left" か "right"（左右 1 つずつ）と、単独で打ったときの "Tap"。離鍵式の離鍵キーは "Release": true。
  - Entries: 8192 個まで。Keys は同時に打つキー（1〜3 個。Keys にあるもの）。押下式では、文字キー 1 つか、文字キーと親指キーの 2 つ。Output は出す「かな」で、キーは {KC_ENTER} のように書く。英数字や空白は、そのままでは打てない（空白は {KC_SPACE}）。前置キーは、State（この項目が働く状態。0 が最初の状態）と NextState（打った後の状態）で表す。状態は 0〜254。
  - 時間: TermMs（0〜1000）、RatioPercent（押下式 0〜1000、離鍵式 0〜100）、MinOverlapMs（0〜1000）、RepeatDelayMs（0〜10000）。0 か省略で既定値。ContinuousShift は押下式だけ、AllReleaseKeys は離鍵式だけ。
- MacroNames / ComboNames / TapDanceNames / KeyOverrideNames / DebounceNames: { "0": "名前" }（任意）。
- Timing、EnabledFeatures、Nicola、Helper（プログラムの起動、文字列の入力、アプリ別レイヤー、優先キーボードの切り替えなど）、Tray、Recovery など、ほかの項目もあるが、この MCP は検証しない。書かない（起動や入力を伴う動作は、ユーザーがエディタで作って確かめる）。

## 動作の書き方（右側の値）

- 1 つのキー: KC_A、KC_LCTL、KC_CAPSLOCK、KC_ENTER など。名前は kasane_search_keycodes で探す（推測しない）。SC_XXXX で直接書くこともできる。
- 修飾付きのキー: LCTL(KC_C)、LCTL(LSFT(KC_T))。C() S() A() G() は LCTL LSFT LALT LGUI の短い別名。
- レイヤー: MO(n)（押している間）、TG(n)（切り替え）、DF(n)、OSL(n)（次の 1 キーだけ）、TO(n)、TT(n)。n は 0〜15。LM(n, MOD_LCTL|MOD_LSFT)。
- 短く押す・長押し: MT(MOD_LCTL, KC_ESC)（短く押すと Esc、長押しで Ctrl）、LT(n, KC_SPC)（短く押すと Space、長押しでレイヤー n）。
- マクロ・タップダンス・ヘルパー: MACRO(n)、TAPDANCE(n)、HLP(n)。使う番号は、同じキーボードに定義を書く。
- Emacs のマークモード: MARK(on|off|toggle)。MARK(toggle, 2) のように書くと、マークが有効な間だけ、レイヤー 2 も有効になる（kasane 1.04 以上）。
- 何もしない: KC_NO。

## キーの位置（スキャンコード）の例

SC_003A = Caps Lock（JIS では英数キー）、SC_001D = 左 Ctrl、SC_0039 = Space、SC_0023〜SC_0026 = H J K L。キー名から位置を知るには kasane_search_keycodes を使う（結果の scanCode）。

${OTHER_SOFTWARE_GUIDE}

## 注意

- 変更を 1 つ足すだけなら、書くのはその変更だけでよい。ユーザーがエディタで「追加」で読み込めば、ほかの設定は残る。「置き換え」で読み込むと、ファイルに無いキーが初期状態に戻る。
- 電源・スリープのキー（KC_PWR、KC_SLEP、KC_WAKE）は、警告になる。
`;

/** 書式の説明と、動く例を、ひとつの文章にする。 */
export function renderFormat(): string {
  const parts = [FORMAT_REFERENCE, "## 動く例"];
  for (const ex of EXAMPLES) {
    parts.push(`### ${ex.name}\n\n${ex.description}\n\n\`\`\`json\n${JSON.stringify(ex.keymap, null, 2)}\n\`\`\``);
  }
  return parts.join("\n\n");
}

/** 最上位の項目が足りないときに、エラーに添えるひな形。 */
export const SKELETON = { Format: "kasane-export", Version: 1, Scope: "Keyboard", Keyboards: [{ Layers: [{ Index: 0, Keys: { SC_003A: "KC_LCTL" } }] }] };
export const FORMAT_HINT = "書式は kasane_get_file_format で確かめられます。最小の形: " + JSON.stringify(SKELETON);
