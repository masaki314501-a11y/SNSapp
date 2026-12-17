import { describe, expect, it } from "vitest";
import { faceFromBox2d } from "./faceTrack";

describe("クリップごとの顔", () => {
  it("AIの [上, 左, 下, 右](0〜1000)を、中心と幅・高さの%にする", () => {
    // 2026-12-17 有名人の6.7秒(うつむいた顔)
    expect(faceFromBox2d([366, 278, 567, 581])).toEqual({ xPercent: 43, yPercent: 46.7, widthPercent: 30.3, heightPercent: 20.1 });
  });
  it("小さすぎる・数が足りない答えは使わない", () => {
    expect(faceFromBox2d([100, 100, 110, 300])).toBeNull();
    expect(faceFromBox2d([1, 2, 3])).toBeNull();
  });
});
