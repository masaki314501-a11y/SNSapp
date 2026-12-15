import { describe, expect, it } from "vitest";
import { AUTO_STEPS, EDIT_STEPS, FIRST_SHOWN_STEP, isAutoStep, kindOfStep, stepOfKind } from "./steps";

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

describe("押すだけの工程は画面を出さずに自動で進める(2026-12-15 内藤さん)", () => {
  it("工程1〜7が自動、長さ・BGM・チェックの工程8〜10は画面を出す", () => {
    expect(AUTO_STEPS).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(FIRST_SHOWN_STEP).toBe(8);
    expect([8, 9, 10].map(isAutoStep)).toEqual([false, false, false]);
    expect(isAutoStep(stepOfKind(12))).toBe(false);
    expect(isAutoStep(stepOfKind(13))).toBe(false);
    expect(isAutoStep(stepOfKind(14))).toBe(false);
  });
});
