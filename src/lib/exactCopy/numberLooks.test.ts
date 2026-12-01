import { describe, expect, it } from "vitest";
import { commonStrokeOf, measureEnclosedFill } from "./extract";

describe("commonStrokeOf(順位の数字の共通の縁の色)", () => {
  it("字と縁が逆に読まれた順位があっても、多くの順位に出てくる白を共通の縁にする", () => {
    // ランキングいつもの手本の型(12/1 7:36): 1位は金と白が逆、4位以下は黒い字・白い縁が逆
    const looks = [
      { color: "#FEFDFA", strokeColor: "#C1BF7E" },
      { color: "#808082", strokeColor: "#FDFDFE" },
      { color: "#484646", strokeColor: "#FFFEFB" },
      { color: "#FDFDFD", strokeColor: "#020203" },
    ];
    expect(commonStrokeOf(looks)).toBe("#FEFDFA");
  });

  it("AIが2つしか答えなくても、両方に出てくる白を共通の縁にする", () => {
    // ランキングの正解の型(12/1 11:40): 1位は白い字・金の縁と逆、2位は銀の字・白い縁
    expect(commonStrokeOf([{ color: "#FEFEFB", strokeColor: "#C0BD62" }, { color: "#82807F", strokeColor: "#FEFDFD" }])).toBe("#FEFEFB");
  });

  it("2つの色が同じ数ずつ出てくる時は決めない", () => {
    expect(commonStrokeOf([{ color: "#FFFFFF", strokeColor: "#000000" }, { color: "#000000", strokeColor: "#FFFFFF" }])).toBeNull();
  });

  it("共通の色が半分以下の順位にしか無ければ null", () => {
    const looks = [
      { color: "#FF0000", strokeColor: "#000000" },
      { color: "#00FF00", strokeColor: "#FFFFFF" },
      { color: "#0000FF", strokeColor: "#888888" },
    ];
    expect(commonStrokeOf(looks)).toBeNull();
  });
});

describe("measureEnclosedFill(縁に囲まれた字の中の色)", () => {
  it("茶色が少しずつ違う色に割れていても、背景の灰ではなく字の中の銅を取る", () => {
    const W = 120;
    const H = 60;
    const pixels = new Uint8Array(W * H * 3);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 3;
        // 背景は灰。字(横20〜60・縦20〜40)の外側4pxが白い縁、中は銅(画素ごとに少し違う)
        const inStroke = x >= 16 && x < 64 && y >= 16 && y < 44;
        const inFill = x >= 20 && x < 60 && y >= 20 && y < 40;
        const rgb = inFill ? [100 + ((x * 7) % 24), 75 + ((y * 5) % 24), 40 + ((x + y) % 20)] : inStroke ? [253, 253, 251] : [86, 84, 84];
        pixels.set(rgb, i);
      }
    const fill = measureEnclosedFill(pixels, W, H, { xPercent: 50, yPercent: 50, widthPercent: 100, heightPercent: 100 }, "#FDFDFB");
    expect(fill).not.toBeNull();
    const [r, g, b] = [1, 3, 5].map((k) => parseInt(fill!.color.slice(k, k + 2), 16));
    expect(r - b).toBeGreaterThan(40);
    expect(Math.abs(r - 86) + Math.abs(g - 84) + Math.abs(b - 84)).toBeGreaterThan(40);
  });
});
