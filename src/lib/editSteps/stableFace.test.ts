import { describe, expect, it } from "vitest";
import { faceCacheKey, medianFace } from "./stableFace";

describe("顔の測りの真ん中の値", () => {
  it("3回の値のそれぞれの真ん中を使う", () => {
    const face = medianFace([
      { xPercent: 48, yPercent: 31, widthPercent: 19, heightPercent: 11.5 },
      { xPercent: 49, yPercent: 32, widthPercent: 21, heightPercent: 16 },
      { xPercent: 50, yPercent: 30, widthPercent: 20, heightPercent: 14 },
    ]);
    expect(face).toEqual({ xPercent: 49, yPercent: 31, widthPercent: 20, heightPercent: 14 });
    expect(medianFace([])).toBeNull();
  });
});

describe("顔の測りの保存の鍵", () => {
  it("中身から名前を付けた動画は、置き場所と更新時刻が変わっても同じ鍵", () => {
    const a = faceCacheKey("/app/public/videos/e386cce911f2c3b19f1641858fa10352.mp4", { size: 100, mtimeMs: 1 });
    expect(faceCacheKey("/other/videos/e386cce911f2c3b19f1641858fa10352.mp4", { size: 100, mtimeMs: 999 })).toBe(a);
    expect(faceCacheKey("/app/public/videos/e386cce911f2c3b19f1641858fa10352.mp4", { size: 101, mtimeMs: 1 })).not.toBe(a);
  });
  it("名前が中身から付いていないファイルは、更新時刻が変われば別の鍵", () => {
    expect(faceCacheKey("/x/カット動画.mp4", { size: 100, mtimeMs: 1 })).not.toBe(faceCacheKey("/x/カット動画.mp4", { size: 100, mtimeMs: 2 }));
  });
});
