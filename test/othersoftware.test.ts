import { describe, expect, it } from "vitest";
import { renderFormat } from "../src/keymap/format.js";
import { EDITOR_IMPORTS, OTHER_SOFTWARE_HINT } from "../src/keymap/othersoftware.js";

describe("他のソフトの設定を移す案内", () => {
  it("書式の説明に、エディタで取り込める形式が、画面の項目名つきで全部載っている", () => {
    const text = renderFormat();
    expect(text).toContain("## 他のソフトの設定をもとにするとき");
    expect(EDITOR_IMPORTS).toHaveLength(5);
    for (const i of EDITOR_IMPORTS) {
      expect(text).toContain(i.software);
      expect(text).toContain(`「${i.format}」`);
    }
  });

  it("短い案内にも、同じソフトが全部入っている", () => {
    for (const w of ["のどか", "DvorakJ", "Kanata", "Karabiner-Elements", "QMK"]) expect(OTHER_SOFTWARE_HINT).toContain(w);
    expect(OTHER_SOFTWARE_HINT).toContain("移せなかった項目を必ず伝える");
  });

  it("AI が書き直すときの決まりが載っている（実行しない、推測しない、フリー版）", () => {
    const text = renderFormat();
    for (const w of ["実行しない", "推測して書かない", "移せなかった項目とその理由", "keymap.c は取り込めない", "フリー版では分けられない", "最後に「キーボードに適用(ON)」を押すまで"]) expect(text).toContain(w);
  });
});
