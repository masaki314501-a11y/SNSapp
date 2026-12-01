import { describe, expect, it } from "vitest";
import { buildColorStandard, checkColorStandard, colorRolesOf, hueRelation } from "./colorStandard";

const reference = {
  caption: { textColor: "#35B3C6" },
  emphasisStyles: [
    { textColor: "#FDFDFC", strokeColor: "#D82426" },
    { textColor: "#FDFDFD", strokeColor: "#020202" },
  ],
  compare: { topic: { look: { color: "#010101", bandColor: "#FDFDFD" } } },
};

describe("色の選び方の基準(PCCS)", () => {
  it("手本の字と縁・帯の組を集め、色相・トーン・組み方・明るさの比の下限にまとめる", () => {
    const standard = buildColorStandard(colorRolesOf(reference));
    expect(standard.pairings).toHaveLength(4);
    expect(standard.tones.map((t) => t.tone)).toEqual(expect.arrayContaining(["W", "Bk"]));
    expect(standard.relationKinds.map((r) => r.kind)).toEqual(expect.arrayContaining(["無彩色の字×有彩色", "無彩色の字×無彩色"]));
    expect(standard.minContrast).toBeGreaterThan(4);
    expect(standard.rules[0]).toMatch(/^使う色相: /);
  });

  it("手本の色だけを使った生成は、基準に入る", () => {
    const standard = buildColorStandard(colorRolesOf(reference));
    expect(checkColorStandard(standard, colorRolesOf({ a: { color: "#FDFDFD", strokeColor: "#D82326" } }))).toEqual([]);
  });

  it("白い字に薄い黄の縁のような、手本より読みにくい組や、手本で使わない色相は外れる", () => {
    const standard = buildColorStandard(colorRolesOf(reference));
    const problems = checkColorStandard(standard, colorRolesOf({ a: { color: "#FDFDFD", strokeColor: "#FBFBDD" }, b: { color: "#02A027" } }));
    expect(problems.map((p) => p.problem)).toEqual(expect.arrayContaining([expect.stringMatching(/明るさの比/), "手本で使わない色相"]));
  });

  it("色相の差を、色彩検定の配色の種類に直す", () => {
    expect([0, 1, 3, 6, 9, 12].map(hueRelation)).toEqual(["同一色相", "隣接色相", "類似色相", "中差色相", "対照色相", "補色色相"]);
  });
});
