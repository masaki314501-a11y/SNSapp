import { describe, expect, it } from "vitest";
import type { ShapeOverlay, TextOverlay } from "@video/shared/schema";
import { MIN_FIT_FONT_PX, fitTextsInFrames } from "./fitInFrames";

const rect = (x: number, y: number, w: number, h: number, extra: Partial<ShapeOverlay> = {}): ShapeOverlay =>
  ({ kind: "rect", xPercent: x, yPercent: y, widthPercent: w, heightPercent: h, borderWidthPx: 4, startOffsetSeconds: 0, ...extra }) as ShapeOverlay;
const text = (value: string, x: number, y: number, size: number, extra: Partial<TextOverlay> = {}): TextOverlay =>
  ({ text: value, xPercent: x, yPercent: y, fontSizePx: size, startOffsetSeconds: 0, color: "#000000", rotationDeg: 0, animation: "none", ...extra }) as TextOverlay;

describe("オブジェクトの説明の文字を枠に収める(2026-12-24 鈴木さん)", () => {
  it("枠より長い文字だけ、枠の内側に入る大きさまで小さくする", () => {
    // 枠の幅 20% = 216px。8文字 × 60px は入らない
    const state = { globalShapes: [rect(30, 50, 20, 10)], globalOverlays: [text("ながいながいことば", 30, 50, 60), text("短い", 30, 50, 40)] };
    const { state: next, shrunk } = fitTextsInFrames(state);
    expect(shrunk).toBe(1);
    expect(next.globalOverlays[0].fontSizePx).toBeLessThan(60);
    expect(next.globalOverlays[0].fontSizePx * (9 + 0.3)).toBeLessThanOrEqual(216 - 2 * 10);
    expect(next.globalOverlays[1].fontSizePx).toBe(40);
  });
  it("タイトル・枠の外の文字・時間の重ならない枠では変えない", () => {
    const state = {
      globalShapes: [rect(30, 50, 20, 10, { durationInSeconds: 2 })],
      globalOverlays: [text("ながいながいことば", 30, 50, 60), text("ながいながいことば", 80, 50, 60), text("ながいながいことば", 30, 50, 60, { startOffsetSeconds: 5 })],
    };
    const { shrunk } = fitTextsInFrames(state, "ながいながい\nことば");
    expect(shrunk).toBe(0);
    expect(fitTextsInFrames(state).shrunk).toBe(1);
  });
  it("小さくしても入らない時は、決めた一番小さい大きさにして記録に出す", () => {
    const state = { globalShapes: [rect(30, 50, 4, 2)], globalOverlays: [text("とてもとてもながいことば", 30, 50, 60)] };
    const { state: next, stillOver } = fitTextsInFrames(state);
    expect(next.globalOverlays[0].fontSizePx).toBe(MIN_FIT_FONT_PX);
    expect(stillOver).toEqual(["とてもとてもながいことば"]);
  });
});
