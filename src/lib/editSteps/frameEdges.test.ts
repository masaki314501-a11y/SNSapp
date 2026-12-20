import { describe, expect, it } from "vitest";
import { templateFrameBoxes, type ReferenceTemplate } from "./template";

const frames = {
  xPercent: 20,
  widthPercent: 28,
  topPercent: 17.5,
  bottomPercent: 90.5,
  gapPercent: 2,
  maxHeightPercent: 20,
  defaultCount: 5,
} as unknown as NonNullable<ReferenceTemplate["frames"]>;

describe("枠ごとの辺のずれ(2026-12-20)", () => {
  it("ずれが無ければ同じ高さで並べる", () => {
    const boxes = templateFrameBoxes(frames, 5);
    expect(boxes.map((b) => Math.round(b.heightPercent * 10) / 10)).toEqual([13, 13, 13, 13, 13]);
  });
  it("枠ごとのずれの分だけ、その枠の上下の辺を動かす", () => {
    const boxes = templateFrameBoxes({ ...frames, edges: [{ bottom: -2 }, { top: -2, bottom: -2 }] }, 5);
    const edge = (i: number) => [boxes[i].yPercent - boxes[i].heightPercent / 2, boxes[i].yPercent + boxes[i].heightPercent / 2].map((v) => Math.round(v * 10) / 10);
    expect(edge(0)).toEqual([17.5, 28.5]);
    expect(edge(1)).toEqual([30.5, 43.5]);
    expect(edge(2)).toEqual([47.5, 60.5]);
  });
});
