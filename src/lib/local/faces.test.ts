import { describe, expect, it } from "vitest";
import { twoFaceSpans } from "./faces";

describe("twoFaceSpans", () => {
  it("2つの顔が同じ時に映る所だけをまとめる", () => {
    const tracks = [
      { id: 1, points: [[0], [0.2], [0.4], [0.6], [1.0]] },
      { id: 2, points: [[0.2], [0.4], [1.0]] },
    ];
    expect(twoFaceSpans(tracks, 0.2)).toEqual([
      { from: 0.2, to: 0.4, faces: [1, 2] },
      { from: 1, to: 1, faces: [1, 2] },
    ]);
  });
  it("1つだけなら無し", () => {
    expect(twoFaceSpans([{ id: 1, points: [[0], [0.2]] }], 0.2)).toEqual([]);
  });
});
