import { describe, expect, it } from "vitest";
import { EDIT_STEPS, kindOfStep, stepOfKind } from "./steps";

describe("工程の組み替え(2026-12-04)", () => {
  it("元の工程2〜5は無く、10個を1から順に振り直す", () => {
    expect(EDIT_STEPS.map((item) => item.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(EDIT_STEPS.map((item) => item.kind)).toEqual([1, 6, 8, 7, 9, 10, 11, 12, 13, 14]);
  });

  it("タイトル・枠(元の8)が、字幕の位置(元の7)より先", () => {
    expect(stepOfKind(8)).toBeLessThan(stepOfKind(7));
    expect(kindOfStep(3)).toBe(8);
    expect(kindOfStep(4)).toBe(7);
  });
});
