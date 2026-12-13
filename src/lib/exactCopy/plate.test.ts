import { describe, expect, it } from "vitest";
import { ctaLooksReal, measureCardColors, plateAround } from "./extract";

const W = 270;
const H = 480;
const paint = (draw: (x: number, y: number) => [number, number, number]) => {
  const frame = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) frame.set(draw(x, y), (y * W + x) * 3);
  return frame;
};

describe("plateAround", () => {
  it("白い板の範囲を、上に重なった赤い札や中の黒い字に引っぱられずに測る", () => {
    const frame = paint((x, y) => {
      if (x >= 27 && x < 110 && y >= 228 && y < 250) return [252, 75, 74];
      if (x >= 115 && x < 155 && y >= 268 && y < 290) return [65, 65, 65];
      if (x >= 38 && x < 232 && y >= 240 && y < 304) return [253, 253, 253];
      return [40, 45, 70];
    });
    const plate = plateAround(frame, W, H, { xPercent: 50, yPercent: 58, widthPercent: 20, heightPercent: 5 }, "#FFFFFF")!;
    expect(plate.leftPercent).toBeCloseTo(14.1, 0);
    expect(plate.rightPercent).toBeCloseTo(85.9, 0);
    expect(plate.topPercent + plate.heightPercent).toBeCloseTo(63.3, 0);
  });

  it("板が無ければ null", () => {
    expect(plateAround(paint(() => [40, 45, 70]), W, H, { xPercent: 50, yPercent: 58, widthPercent: 20, heightPercent: 5 }, "#FFFFFF")).toBeNull();
  });
});

describe("measureCardColors", () => {
  const compare = { yPercent: 72, heightPercent: 38, leftPercent: 8, rightPercent: 92, gapPercent: 4, name: { fromBottomPercent: 34.5, charHeightPercent: 3.3 } };
  const shot = (cards: [number, number, number][], opacity: number) =>
    paint((x, y) => {
      const base = 60 + ((y * 7) % 120);
      const xPercent = (x / W) * 100;
      const inside = y > H * 0.53 && y < H * 0.91 ? (xPercent >= 8 && xPercent <= 48 ? 0 : xPercent >= 52 && xPercent <= 92 ? 1 : -1) : -1;
      if (inside < 0) return [base, base, base];
      return cards[inside].map((v) => Math.round(v * opacity + base * (1 - opacity))) as [number, number, number];
    });
  it("左右で色の違う、透けた板の色と透けない度合いを測る", () => {
    const cards = measureCardColors([shot([[190, 30, 40], [60, 60, 220]], 0.5)], W, H, compare)!;
    expect(cards[0].fill!.opacity).toBeCloseTo(0.5, 1);
    expect(parseInt(cards[0].fill!.color.slice(1, 3), 16)).toBeGreaterThan(170);
    expect(parseInt(cards[1].fill!.color.slice(5, 7), 16)).toBeGreaterThan(200);
  });
  it("2枚が同じ色なら null(今までの測り方のまま)", () => {
    expect(measureCardColors([shot([[250, 250, 250], [250, 250, 250]], 1)], W, H, compare)).toBeNull();
  });
});

describe("ctaLooksReal", () => {
  it("動画の終わりの場面の物だけを、最後の一言とみなす", () => {
    expect(ctaLooksReal({ look: { seconds: 3 }, seconds: 3 }, 30.7)).toBe(false);
    expect(ctaLooksReal({ look: { seconds: 28 }, seconds: 4 }, 30.7)).toBe(true);
    expect(ctaLooksReal(null, 30.7)).toBe(false);
  });
});
