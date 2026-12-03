import { describe, expect, it } from "vitest";
import { patternKeySuffix, usesDirectColors, usesTemplateEmphasisOnly } from "./suzukiPattern";

describe("鈴木さんの2パターンの切り替え", () => {
  it("①だけ・②だけ・両方で、入れる決めが分かれる", () => {
    expect([usesDirectColors("1"), usesTemplateEmphasisOnly("1")]).toEqual([true, false]);
    expect([usesDirectColors("2"), usesTemplateEmphasisOnly("2")]).toEqual([false, true]);
    expect([usesDirectColors("both"), usesTemplateEmphasisOnly("both")]).toEqual([true, true]);
  });

  it("型の保存の名前は、両方入りだけ今までのまま", () => {
    expect(patternKeySuffix("1")).toBe("_p1");
    expect(patternKeySuffix("2")).toBe("_p2");
    expect(patternKeySuffix("both")).toBe("");
  });
});
