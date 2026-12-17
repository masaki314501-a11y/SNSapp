import { describe, expect, it } from "vitest";
import { compareCardEvenness, medianRectShift } from "./reproTest";

describe("並ぶカードのそろい", () => {
  it("場面ごとのずれは真ん中の値を取り、一部の場面だけの取り違えに引っぱられない", () => {
    const shots = [
      { left: 0, right: 0, top: 0.1, bottom: 0 },
      { left: 0, right: 0, top: -2.3, bottom: 0 }, // 話題の札の白を辺と取り違えた場面
      { left: 0, right: 0, top: 0.2, bottom: 0 },
    ];
    expect(medianRectShift(shots).top).toBeCloseTo(0.1);
  });
  it("手本でそろっているのに、描いたカードの高さが違えば違い(日韓: 日本だけ上に高い)", () => {
    const boxes = [
      { xPercent: 28, yPercent: 70.1, widthPercent: 40, heightPercent: 24.1 },
      { xPercent: 72, yPercent: 70.9, widthPercent: 40, heightPercent: 22.5 },
    ];
    // 手本は2枚とも上の辺が同じ所(描いた1枚目は0.8%上・2枚目は0.8%下にずれている)
    const shifts = [
      { left: 0, right: 0, top: 0.8, bottom: 0 },
      { left: 0, right: 0, top: -0.8, bottom: 0 },
    ];
    const height = compareCardEvenness(boxes, shifts).find((f) => f.what.includes("高さ"));
    expect(height?.result).toBe("different");
  });
});
