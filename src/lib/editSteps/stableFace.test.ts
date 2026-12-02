import { describe, expect, it } from "vitest";
import { medianFace } from "./stableFace";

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
