import { describe, expect, it } from "vitest";
import { clearOfFrameColumn, framingToMatch } from "./logic";

describe("枠の列から顔を離す", () => {
  // 12/17 ランキング: 顔 横48%・幅22%、手本の顔 横70%。左の枠の列は 7.2〜41.8%
  const face = { xPercent: 48, yPercent: 32, widthPercent: 22, heightPercent: 16 };
  const target = { xPercent: 70, yPercent: 35, heightPercent: 18 };
  const column = { left: 7.2, right: 41.8 };
  it("大きさの比だけでは重なる時、重ならない所まで拡大を足す", () => {
    const sized = framingToMatch(face, target, { sizeFirst: true });
    expect(sized?.scale).toBeCloseTo(1.13);
    const cleared = clearOfFrameColumn(face, sized, target, column)!;
    expect(cleared.scale).toBeGreaterThan(1.13);
    expect(cleared.scale).toBeLessThanOrEqual(1.25);
    const center = cleared.focusXPercent + (face.xPercent - cleared.focusXPercent) * cleared.scale;
    expect(center - (face.widthPercent * cleared.scale * 1.1) / 2).toBeGreaterThanOrEqual(column.right + 1 - 0.01);
  });
  it("もう重なっていなければ、そのまま", () => {
    const far = { ...face, xPercent: 70 };
    const framing = { scale: 1.1, focusXPercent: 70, focusYPercent: 30 };
    expect(clearOfFrameColumn(far, framing, target, column)).toBe(framing);
  });
});
