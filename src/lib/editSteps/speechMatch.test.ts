import { describe, expect, it } from "vitest";
import { judgeHeard, normalizeSpoken, spokenSimilarity } from "./speechMatch";

describe("字幕と聞こえた言葉の比べ", () => {
  it("記号・空白・カタカナとひらがなの違いは同じとみる", () => {
    expect(normalizeSpoken("韓国の方が、安いです！")).toBe(normalizeSpoken("韓国の方が安いです"));
    expect(spokenSimilarity("マウスピース", "まうすぴーす")).toBe(1);
  });

  it("言い回しが少し違うだけなら合っている", () => {
    expect(spokenSimilarity("韓国の方が全然安いです", "韓国の方が全然安いっすね")).toBeGreaterThanOrEqual(0.5);
  });

  it("聞こえた言葉が次の字幕の方に近い時は、時刻のずれ", () => {
    // 2026-12-17 日韓: 字幕「価格」の間に、次の字幕「韓国の方が安いです」が聞こえた
    const result = judgeHeard([
      { at: 2.2, caption: "価格", heard: "韓国のが安いです" },
      { at: 3.2, caption: "韓国の方が安いです", heard: "大学の友達韓国の歯医者さんめっちゃ多くて" },
      { at: 5.2, caption: "大学の友達 韓国の歯医者さん多くて", heard: "大学の友達 韓国の歯医者さん多くて" },
    ]);
    expect(result.map((r) => r.result)).toEqual(["shift", "shift", "ok"]);
    expect(result[0].neighbor?.side).toBe("次");
  });

  it("どの字幕にも近くない時は、文の違い", () => {
    const [only] = judgeHeard([{ at: 0, caption: "仕上がり", heard: "技術はどうですか" }]);
    expect(only.result).toBe("different");
  });
});

describe("judgeHeard の短くする前の文と読み(2026-12-23)", () => {
  it("短くした字幕は、短くする前の文と比べる", () => {
    const [item] = judgeHeard([{ at: 0, caption: "歯が欠ける", spoken: "歯がどんどん欠けていっちゃう", heard: "歯がどんどん欠けていっちゃう" }]);
    expect(item.result).toBe("ok");
  });
  it("読みがあれば読みで比べる(75% と 75パーセント)", () => {
    const plain = judgeHeard([{ at: 0, caption: "75%", heard: "ななじゅうごパーセント" }]);
    expect(plain[0].result).toBe("different");
    const read = judgeHeard([{ at: 0, caption: "75%", heard: "ななじゅうごパーセント", reading: { caption: "ななじゅうごぱーせんと", heard: "ななじゅうごぱーせんと" } }]);
    expect(read[0].result).toBe("ok");
  });
});
