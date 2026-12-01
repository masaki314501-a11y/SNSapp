import { describe, expect, it } from "vitest";
import { colorsNotInPalette, missedLooks, ReferencePalette, snapToReference } from "./palette";

const palette = () => {
  const p = new ReferencePalette();
  p.add([[10, 92, 198], [249, 188, 4], [253, 253, 253], [3, 2, 3]], "手本");
  return p;
};

describe("手本の色の一覧から選ぶ(内藤さん12/1)", () => {
  it("AIの答えの色は、その所で測った近い色に置き換える", () => {
    expect(snapToReference("#FFD700", [[250, 190, 4]], palette())).toEqual({ hex: "#FABE04", from: "その所" });
  });

  it("その所に近い色が無くても、AIの答えのまま残さず、手本の色の一覧でいちばん近い色にする(#0000CD は手本の青に)", () => {
    expect(snapToReference("#0000CD", [[120, 120, 120]], palette())).toEqual({ hex: "#0A5CC6", from: "一覧" });
  });

  it("その所で測れない時も、一覧から選ぶ。字と同じ色は縁に使わない", () => {
    expect(snapToReference("#FFFFFF", [], palette(), [[253, 253, 253]]).hex).not.toBe("#FDFDFD");
  });

  it("同じような色(差12以内)は一覧で1つにまとめる", () => {
    const p = palette();
    p.add([[11, 93, 199]], "別の所");
    expect(p.size).toBe(4);
  });

  it("取りこぼしの確かめ: 2回以上出た見た目で、型に入らなかった物を返す", () => {
    const surveyed = [
      { text: "歯磨きがしづらい", fill: "#FFFFFF", edge: "#6A0DAD", count: 3 },
      { text: "綺麗に治る", fill: "#FFFFFF", edge: "#0A5CC6", count: 4 },
      { text: "一度だけ", fill: "#00FF00", edge: null, count: 1 },
    ];
    const missed = missedLooks(surveyed, [{ color: "#FDFDFD", edge: "#0A5CC6" }]);
    expect(missed.map((look) => look.text)).toEqual(["歯磨きがしづらい"]);
  });

  it("取りこぼしの確かめ: 画面の鮮やかな色のうち、一覧から離れている色を返す(灰色は数えない)", () => {
    expect(colorsNotInPalette([[106, 13, 173], [128, 128, 128], [12, 90, 200]], palette())).toEqual([[106, 13, 173]]);
  });
});
