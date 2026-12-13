import { describe, expect, it } from "vitest";
import { findTitleLayers, sameTint, stableImageOf } from "./stableTitle";

const W = 540;
const H = 960;

/** 背景が毎回変わる場面に、同じ所に同じタイトル(白い字の棒・縁・外の線)を描く */
const frameWith = (background: [number, number, number], draw: (x: number, y: number) => [number, number, number] | null) => {
  const frame = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const color = draw(x, y) ?? background;
      frame.set(color, (y * W + x) * 3);
    }
  return frame;
};

/** 1行の「字」: 横に並んだ縦長の棒。字の色 fill、縁 stroke(太さ4)、外の線 outer(太さ2) */
const titleLine = (top: number, fill: [number, number, number], stroke: [number, number, number], outer: [number, number, number] | null) => {
  const bars = Array.from({ length: 8 }, (_, i) => ({ x0: 120 + i * 32, x1: 120 + i * 32 + 14, y0: top, y1: top + 30 }));
  return (x: number, y: number): [number, number, number] | null => {
    let best: [number, number, number] | null = null;
    for (const bar of bars) {
      const dx = Math.max(bar.x0 - x, 0, x - bar.x1);
      const dy = Math.max(bar.y0 - y, 0, y - bar.y1);
      const d = Math.max(dx, dy);
      if (d === 0) return fill;
      if (d <= 4) best = stroke;
      else if (outer && d <= 6 && !best) best = outer;
    }
    return best;
  };
};

describe("findTitleLayers", () => {
  it("背景が変わってもタイトルの字の色と縁の色を取り違えない", () => {
    const draw = titleLine(100, [250, 250, 250], [200, 10, 10], [245, 245, 245]);
    const frames = Array.from({ length: 12 }, (_, i) => frameWith([60 + i * 10, 70, 80 + i * 5], draw));
    const image = stableImageOf(frames, W, H);
    const lines = findTitleLayers(image, { top: 5, bottom: 20 }, 1);
    expect(lines).not.toBeNull();
    expect(lines!.length).toBe(1);
    const segment = lines![0].segments[0];
    const near = (hex: string | null, rgb: number[]) =>
      !!hex && Math.abs(parseInt(hex.slice(1, 3), 16) - rgb[0]) + Math.abs(parseInt(hex.slice(3, 5), 16) - rgb[1]) + Math.abs(parseInt(hex.slice(5, 7), 16) - rgb[2]) < 20;
    expect(near(segment.fill, [250, 250, 250])).toBe(true);
    expect(near(segment.stroke, [200, 10, 10])).toBe(true);
    expect(lines![0].top).toBeGreaterThan(9);
    expect(lines![0].bottom).toBeLessThan(15);
  });

  it("タイトルの後ろの板を字の縁と間違えず、板の範囲と色を別に返す(マウスピースの手本)", () => {
    const text = titleLine(100, [253, 253, 253], [7, 7, 7], null);
    const draw = (x: number, y: number) => text(x, y) ?? (x >= 60 && x <= 480 && y >= 80 && y <= 150 ? ([216, 216, 216] as [number, number, number]) : null);
    const frames = Array.from({ length: 12 }, (_, i) => frameWith([60 + i * 5, 70, 80], draw));
    const lines = findTitleLayers(stableImageOf(frames, W, H), { top: 5, bottom: 20 }, 1)!;
    expect(lines.box?.color).toBe("#D8D8D8");
    expect(lines.box!.left).toBeCloseTo(11.1, 0);
    expect(lines.box!.right).toBeCloseTo(89, 0);
    expect(lines[0].segments).toHaveLength(1);
    expect(lines[0].segments[0].fill).toBe("#FDFDFD");
    expect(lines[0].segments[0].stroke).toBe("#070707");
  });

  it("同じ字の濃淡は1つの色とみなし、違う色・白と黒は分ける", () => {
    expect(sameTint([209, 193, 114], [187, 169, 85])).toBe(true);
    expect(sameTint([216, 45, 47], [41, 41, 41])).toBe(false);
    expect(sameTint([253, 253, 253], [7, 7, 7])).toBe(false);
    expect(sameTint([60, 120, 200], [60, 200, 120])).toBe(false);
  });
});
