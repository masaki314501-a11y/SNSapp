import { describe, expect, it } from "vitest";
import { contrastRatio, fromPccs, hueDistance, suggestColors, toPccs } from "./pccs";

describe("toPccs(色をPCCSの色相・トーンに直す)", () => {
  it("鮮やかな赤・黄・緑・青は、心理四原色の色相(2:R・8:Y・12:G・18:B)の v トーンになる", () => {
    expect(toPccs("#FF0000")).toMatchObject({ hue: 2, tone: "v", isAchromatic: false });
    expect(toPccs("#FFE600")).toMatchObject({ hue: 8, tone: "v" });
    expect(toPccs("#00B050")).toMatchObject({ hue: 12 });
    expect(toPccs("#0070F0")).toMatchObject({ hue: 18 });
  });

  it("白・黒・灰は無彩色(W・Bk・Gy)になる", () => {
    expect(toPccs("#FFFFFF")).toMatchObject({ tone: "W", isAchromatic: true, notation: "W" });
    expect(toPccs("#000000")).toMatchObject({ tone: "Bk", isAchromatic: true });
    expect(toPccs("#808080").notation).toMatch(/^Gy-/);
  });

  it("手本の水色(字幕の色)は、明るく薄い青のトーン(b・lt)になる", () => {
    const color = toPccs("#5FD3F3");
    expect([16, 17]).toContain(color.hue);
    expect(["b", "lt"]).toContain(color.tone);
  });

  it("薄い色は p、暗い色は dk になる", () => {
    expect(toPccs("#FFD6DC").tone).toBe("p");
    expect(toPccs("#5A1010").tone).toBe("dk");
  });

  it("3桁のカラーコード(#F82)も読める", () => {
    expect(toPccs("#F82").hue).toBe(toPccs("#FF8822").hue);
  });
});

describe("suggestColors(配色の決まりで色を選ぶ)", () => {
  it("補色は、色相環の向かい側(差11〜12)の色を出す", () => {
    const [first] = suggestColors(["#FF0000"], "complementary");
    expect(hueDistance(toPccs(first).hue, 2)).toBeGreaterThanOrEqual(11);
  });

  it("同一トーンは、トーンが同じで色相が違う色を出す", () => {
    const out = suggestColors(["#FF0000"], "sameTone");
    expect(out.length).toBeGreaterThan(0);
    for (const hex of out) {
      expect(toPccs(hex).tone).toBe("v");
      expect(toPccs(hex).hue).not.toBe(2);
    }
  });

  it("類似色相は、色相の差が2〜3の色を出す", () => {
    for (const hex of suggestColors([fromPccs(18, "v")], "analogous")) {
      const d = hueDistance(toPccs(hex).hue, 18);
      expect(d).toBeGreaterThanOrEqual(2);
      expect(d).toBeLessThanOrEqual(3);
    }
  });

  it("基の色が白・黒だけの時も、強調の色の候補を出す", () => {
    expect(suggestColors(["#FFFFFF", "#000000"], "accent").length).toBeGreaterThan(0);
  });

  it("基の色そのものは候補に入れない", () => {
    const base = fromPccs(8, "v");
    expect(suggestColors([base], "similarTone")).not.toContain(base);
  });
});

describe("contrastRatio(読みやすさの目安)", () => {
  it("白と黒は21、同じ色は1", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 0);
    expect(contrastRatio("#123456", "#123456")).toBeCloseTo(1, 5);
  });
});
