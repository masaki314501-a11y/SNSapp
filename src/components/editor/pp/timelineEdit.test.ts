import { describe, expect, it } from "vitest";
import {
  moveSpan,
  objectLimitsOf,
  objectTimingPatch,
  snapSeconds,
  snapTargetsOf,
  trimSpan,
} from "./timelineEdit";

describe("タイムラインの吸着と移動", () => {
  it("近い吸着先にだけ寄せる", () => {
    expect(snapSeconds(2.04, [2, 5], 0.1)).toBe(2);
    expect(snapSeconds(2.3, [2, 5], 0.1)).toBe(2.3);
  });
  it("動かす時は始まりか終わりの近い方を寄せ、範囲の外へは出さない", () => {
    expect(
      moveSpan(
        { start: 1, end: 3 },
        0.97,
        { min: 0, max: 10 },
        { targets: [2], thresholdSeconds: 0.1 },
      ),
    ).toEqual({ start: 2, end: 4 });
    expect(
      moveSpan(
        { start: 1, end: 3 },
        3.95,
        { min: 0, max: 10 },
        { targets: [7], thresholdSeconds: 0.1 },
      ),
    ).toEqual({ start: 5, end: 7 });
    expect(
      moveSpan({ start: 1, end: 3 }, -5, { min: 0.5, max: 10 }, null),
    ).toEqual({ start: 0.5, end: 2.5 });
    expect(
      moveSpan({ start: 8, end: 9 }, 5, { min: 0, max: 10 }, null),
    ).toEqual({ start: 9, end: 10 });
  });
  it("端を動かしても、もう片方は動かず、短くなりすぎない", () => {
    expect(
      trimSpan({ start: 1, end: 3 }, "end", -5, { min: 0, max: 10 }, null),
    ).toEqual({ start: 1, end: 1.1 });
    expect(
      trimSpan(
        { start: 1, end: 3 },
        "start",
        -0.48,
        { min: 0, max: 10 },
        { targets: [0.5], thresholdSeconds: 0.1 },
      ),
    ).toEqual({ start: 0.5, end: 3 });
  });
  it("場面の物は、場面の始まりからの秒に直す", () => {
    const item = { startSeconds: 6, raw: { startOffsetSeconds: 1 } } as never;
    expect(objectTimingPatch(item, 7.5, 9)).toEqual({
      startOffsetSeconds: 2.5,
      durationInSeconds: 1.5,
    });
    expect(objectTimingPatch(item, 7.5, null)).toEqual({
      startOffsetSeconds: 2.5,
    });
    expect(objectLimitsOf(item, 20)).toEqual({ min: 5, max: 20 });
  });
  it("吸着先から自分自身の端は除く", () => {
    const targets = snapTargetsOf({
      playheadSeconds: 1,
      cutSeconds: [3],
      objects: [
        { id: "a", startSeconds: 4, endSeconds: 5 },
        { id: "b", startSeconds: 6, endSeconds: null },
      ],
      sfxStarts: [{ key: "s", startSeconds: 8 }],
      exceptId: "a",
    });
    expect(targets).toEqual([1, 3, 6, 8]);
  });
});
