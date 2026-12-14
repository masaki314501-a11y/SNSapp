import { describe, expect, it } from "vitest";
import { alignGlyphs, colorGapRgb, edgeProfile, edgeShift, glyphsOf, lookAt, rgbOf, type Raster, type Rgb } from "./reproMeasure";

const W = 1080;
const H = 1920;
/** 背景: noisy=実写のように場所で色が変わる。 */
const canvas = (noisy: boolean): Raster => {
  const pixels = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const v = noisy ? 90 + 60 * Math.sin(x / 70) * Math.cos(y / 90) + ((x * 7 + y * 13) % 11) : 40;
      pixels[i] = v;
      pixels[i + 1] = noisy ? v * 0.8 : 45;
      pixels[i + 2] = noisy ? v * 0.7 : 55;
    }
  return { pixels, width: W, height: H };
};
const fillRect = (raster: Raster, x0: number, y0: number, x1: number, y1: number, rgb: Rgb) => {
  for (let y = Math.max(0, Math.round(y0)); y < Math.min(H, Math.round(y1)); y++)
    for (let x = Math.max(0, Math.round(x0)); x < Math.min(W, Math.round(x1)); x++) raster.pixels.set(rgb, (y * W + x) * 3);
};
/** 字のような形(長さの違う棒の組)。縁を先に、字を後に描く。 */
const BARS = [[0, 0, 14, 70], [0, 0, 60, 14], [80, 20, 94, 70], [80, 20, 140, 34], [160, 0, 174, 40], [190, 30, 250, 44], [220, 0, 234, 70], [270, 10, 284, 70], [300, 50, 350, 64], [335, 0, 349, 70]];
const word = (raster: Raster, cx: number, cy: number, scale: number, ink: Rgb, edge: Rgb, edgeWidth: number) => {
  const put = (grow: number, rgb: Rgb) => {
    for (const [x0, y0, x1, y1] of BARS) fillRect(raster, cx + (x0 - 175) * scale - grow, cy + (y0 - 35) * scale - grow, cx + (x1 - 175) * scale + grow, cy + (y1 - 35) * scale + grow, rgb);
  };
  put(edgeWidth, edge);
  put(0, ink);
};
const area = { x0: 200, y0: 400, x1: 900, y1: 620 };

describe("手本の再現テストの測り方", () => {
  it("描いた字と手本の字の、ずれ・大きさ・色・縁の太さを当てる", () => {
    const blank = canvas(false);
    const drawn = canvas(false);
    word(drawn, 540, 500, 1, rgbOf("#FFFFFF"), rgbOf("#D01020"), 8);
    const reference = canvas(true);
    word(reference, 565, 548, 1.2, rgbOf("#FFFFFF"), rgbOf("#104090"), 12);
    const glyphs = glyphsOf(drawn, blank, area, "#FFFFFF")!;
    const place = alignGlyphs(reference, glyphs);
    expect(place.score).toBeGreaterThan(0.85);
    expect(Math.abs(place.dx - 25)).toBeLessThan(3);
    expect(Math.abs(place.dy - 48)).toBeLessThan(3);
    expect(Math.abs(place.sx - 1.2)).toBeLessThan(0.02);
    const look = lookAt(reference, glyphs, place);
    expect(colorGapRgb(look.ink, rgbOf("#FFFFFF"))).toBeLessThan(15);
    expect(colorGapRgb(look.edge!, rgbOf("#104090"))).toBeLessThan(15);
    expect(Math.abs(look.edgeWidth! - 12)).toBeLessThan(2.5);
    expect(Math.abs(glyphs.edgeWidth - 8)).toBeLessThan(2);
  });

  it("手本に同じ字が無ければ、重なりの良さが低い", () => {
    const drawn = canvas(false);
    word(drawn, 540, 500, 1, rgbOf("#FFFFFF"), rgbOf("#D01020"), 8);
    expect(alignGlyphs(canvas(true), glyphsOf(drawn, canvas(false), area, "#FFFFFF")!).score).toBeLessThan(0.5);
  });

  it("板の辺のずれを当てる。辺が無ければ null", () => {
    const drawn = canvas(false);
    fillRect(drawn, 100, 300, 980, 420, rgbOf("#FFFFFF"));
    const reference = canvas(true);
    fillRect(reference, 100, 323, 980, 443, rgbOf("#FFFFFF"));
    const side = { along: "x" as const, at: 300, from: 200, to: 880 };
    expect(Math.abs(edgeShift(edgeProfile([reference], side, 60), edgeProfile([drawn], side, 60), 60)! - 23)).toBeLessThanOrEqual(1);
    expect(edgeShift(edgeProfile([canvas(true)], side, 60), edgeProfile([drawn], side, 60), 60)).toBeNull();
  });
});
