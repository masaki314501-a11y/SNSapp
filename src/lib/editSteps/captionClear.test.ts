import { describe, expect, it } from "vitest";
import type { ProjectSegment } from "@/lib/videoProject";
import { captionArea, keepCaptionsClear } from "./captionClear";
import type { StepState } from "./logic";

const segment = (over: Partial<ProjectSegment>): ProjectSegment =>
  ({ key: "a", caption: "こんにちは", startFromSeconds: 0, durationInSeconds: 2, captionAnimation: "none", volume: 1, ...over }) as ProjectSegment;

const look = { fontSize: "large" as const, captionStyle: "outline" as const };

describe("字幕を顔と物に重ねない(12/16 鈴木さん)", () => {
  it("下の端を固定した字幕が2行になって顔にかかる時は、顔の下へずらす", () => {
    const state: StepState = {
      segments: [
        segment({
          caption: "口が開いて前歯が噛んでないのに\nこうなるんですよ",
          // 顔: 縦30〜50%の真ん中あたり
          faceBox: { xPercent: 50, yPercent: 40, widthPercent: 30, heightPercent: 18 },
        }),
      ],
      framing: null,
      captionYPercent: 50,
      captionLayout: { bottomPercent: 56, maxWidthPercent: 74 },
      globalShapes: [],
      globalOverlays: [],
    };
    const before = captionArea(state.segments[0], { yPercent: 50, layout: state.captionLayout, ...look })!;
    expect(before.top).toBeLessThan(50);
    const next = keepCaptionsClear(state, look);
    const shift = next.segments[0].captionShiftPercent!;
    expect(shift).toBeGreaterThan(0);
    const after = captionArea(next.segments[0], { yPercent: 50, layout: { ...state.captionLayout, bottomPercent: 56 + shift }, ...look })!;
    expect(after.top).toBeGreaterThanOrEqual(49);
  });

  it("その時間に出ている枠と重なる字幕は、重ならない高さへずらす。出ていない時間の字幕は動かさない", () => {
    const state: StepState = {
      segments: [segment({ key: "a", durationInSeconds: 2 }), segment({ key: "b", durationInSeconds: 2 })],
      framing: null,
      captionYPercent: 60,
      globalShapes: [],
      globalOverlays: [],
      // 2〜4秒だけ、字幕の所に写真
      templateImages: [{ src: "x.png", xPercent: 50, yPercent: 63, widthPercent: 40, heightPercent: 12, startOffsetSeconds: 2, durationInSeconds: 2 } as never],
    };
    const next = keepCaptionsClear(state, look);
    expect(next.segments[0].captionShiftPercent).toBeUndefined();
    expect(next.segments[1].captionShiftPercent).toBeDefined();
  });

  it("何にも重ならない字幕は動かさない(前にずらした印も外す)", () => {
    const state: StepState = {
      segments: [segment({ captionShiftPercent: 5 })],
      framing: null,
      captionYPercent: 60,
      globalShapes: [],
      globalOverlays: [],
    };
    const next = keepCaptionsClear(state, look);
    expect(next.segments[0].captionShiftPercent).toBeUndefined();
  });
});
