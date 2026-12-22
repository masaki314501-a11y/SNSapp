import { describe, expect, it } from "vitest";
import { nextEdit, segmentSpans, shortTime, timecode } from "./timecode";

describe("Premiere 風の時刻", () => {
  it("時:分:秒:コマ", () => {
    expect(timecode(0, 30)).toBe("00:00:00:00");
    expect(timecode(8.2, 30)).toBe("00:00:08:06");
    expect(timecode(61.5, 30)).toBe("00:01:01:15");
  });
  it("短い形", () => {
    expect(shortTime(65.27)).toBe("1:05.2");
  });
  it("前と次の切れ目", () => {
    const edges = [0, 6.2, 13.6, 21.7];
    expect(nextEdit(edges, 6.2, 1)).toBe(13.6);
    expect(nextEdit(edges, 6.2, -1)).toBe(0);
    expect(nextEdit(edges, 21.7, 1)).toBeNull();
  });
  it("場面の出る秒", () => {
    const spans = segmentSpans([
      { key: "a", durationInSeconds: 2 },
      { key: "b", durationInSeconds: 3 },
    ]);
    expect(spans.map((span) => [span.start, span.end])).toEqual([
      [0, 2],
      [2, 5],
    ]);
  });
});
