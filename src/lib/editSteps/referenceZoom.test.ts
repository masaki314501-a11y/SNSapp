import { describe, expect, it } from "vitest";
import type { ProjectSegment } from "@/lib/videoProject";
import { zoomRunsOf } from "@/lib/exactCopy/zoomMeasure";
import { applyReferenceZooms } from "./referenceZoom";

const seg = (i: number, seconds = 2, zoomed = true): ProjectSegment =>
  ({
    key: `k${i}`,
    caption: `字幕${i}`,
    startFromSeconds: i * seconds,
    durationInSeconds: seconds,
    volume: 1,
    ...(zoomed ? { zoom: { scale: 1.1, style: "punch", focusXPercent: 50, focusYPercent: 40 } } : {}),
  }) as unknown as ProjectSegment;

describe("applyReferenceZooms(寄りを手本に合わせる)", () => {
  it("手本で寄っていなければ、強調で付けた寄りも全部外す", () => {
    const { segments, count } = applyReferenceZooms([seg(0), seg(1), seg(2)], { durationSeconds: 70, runs: [] });
    expect(count).toBe(0);
    expect(segments.every((segment) => !segment.zoom)).toBe(true);
  });

  it("手本の締めで寄っていれば、生成でも最後の同じ長さだけ、同じ倍率でゆっくり寄る", () => {
    const segments = Array.from({ length: 10 }, (_, i) => seg(i, 2, false));
    const out = applyReferenceZooms(segments, { durationSeconds: 80, runs: [{ from: 76, to: 80, scale: 1.18 }] });
    expect(out.count).toBe(2);
    expect(out.segments[9].zoom).toMatchObject({ scale: 1.18, style: "slow" });
    expect(out.segments[8].zoom?.scale).toBe(1.18);
    expect(out.segments[7].zoom).toBeUndefined();
  });

  it("途中の寄りは、手本と同じ時刻の割合の所に置く", () => {
    const segments = Array.from({ length: 10 }, (_, i) => seg(i, 2, false));
    // 手本100秒の50〜52秒 → 生成20秒の10〜12秒(6番目の場面)
    const out = applyReferenceZooms(segments, { durationSeconds: 100, runs: [{ from: 50, to: 52, scale: 1.22 }] });
    expect(out.count).toBe(1);
    expect(out.segments[5].zoom).toMatchObject({ scale: 1.22, style: "punch" });
  });

  it("測れなかった時(null)も、寄りを外す(手本はほとんど寄らないので)", () => {
    expect(applyReferenceZooms([seg(0)], null).segments[0].zoom).toBeUndefined();
  });
});

describe("zoomRunsOf(倍率の並びから寄りのまとまりを出す)", () => {
  it("1.04倍以上の所をまとめ、0.5秒の切れ目はつなぐ", () => {
    const scales = [1, 1, 1.08, 1.12, 1, 1.18, 1.16, 1, 1, 1];
    expect(zoomRunsOf(scales, 2)).toEqual([{ from: 1, to: 3.5, scale: 1.18 }]);
  });
});
