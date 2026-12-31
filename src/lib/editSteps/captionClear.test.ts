import { describe, expect, it } from "vitest";
import type { ProjectSegment } from "@/lib/videoProject";
import { captionArea, keepCaptionsClear } from "./captionClear";
import { topAnchoredLayout, type StepState } from "./logic";

const segment = (over: Partial<ProjectSegment>): ProjectSegment =>
  ({ key: "a", caption: "こんにちは", startFromSeconds: 0, durationInSeconds: 2, captionAnimation: "none", volume: 1, ...over }) as ProjectSegment;

const look = { fontSize: "large" as const, captionStyle: "outline" as const };

describe("字幕を顔と物に重ねない(12/16 鈴木さん)", () => {
  it("2026-12-21〜 顔にかかっても、字幕の位置は動かさない(手本どおり固定)", () => {
    const state: StepState = {
      segments: [
        segment({
          caption: "口が開いて前歯が噛んでないのに\nこうなるんですよ",
          faceBox: { xPercent: 50, yPercent: 40, widthPercent: 30, heightPercent: 18 },
          captionShiftPercent: 6,
        }),
      ],
      framing: null,
      captionYPercent: 50,
      captionLayout: { bottomPercent: 56, maxWidthPercent: 74 },
      globalShapes: [],
      globalOverlays: [],
    };
    const next = keepCaptionsClear(state, look);
    expect(next.segments[0].captionShiftPercent).toBeUndefined();
    expect(next.segments[0].captionFitScale).toBeUndefined();
  });

  it("2026-12-21〜 その時間に出ている物と重なる字幕は、位置を変えずに縮める。出ていない時間の字幕はそのまま", () => {
    const state: StepState = {
      segments: [segment({ key: "a", durationInSeconds: 2 }), segment({ key: "b", durationInSeconds: 2 })],
      framing: null,
      captionYPercent: 60,
      globalShapes: [],
      globalOverlays: [],
      // 2秒から、字幕のすぐ下にずっと出ている写真(短い間だけ出る物ではないので動かさない)
      templateImages: [{ src: "x.png", xPercent: 50, yPercent: 66, widthPercent: 40, heightPercent: 8, startOffsetSeconds: 2, durationInSeconds: 10 } as never],
    };
    const before = captionArea(state.segments[1], { yPercent: 60, layout: undefined, ...look })!;
    expect(before.bottom).toBeGreaterThan(62);
    const next = keepCaptionsClear(state, look);
    expect(next.segments[0].captionFitScale).toBeUndefined();
    expect(next.segments[1].captionShiftPercent).toBeUndefined();
    const scale = next.segments[1].captionFitScale!;
    expect(scale).toBeLessThan(1);
    const after = captionArea(next.segments[1], { yPercent: 60, layout: { sizeScale: scale }, ...look })!;
    expect(after.top).toBe(before.top);
    expect(after.bottom).toBeLessThan(before.bottom);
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

  it("2026-12-21〜 下の端を固定した字幕に、短い間だけ出る大きな絵が重なる時は、字幕でなく絵(と名前・枠へ入る絵の出発点)を下へ動かす", () => {
    const state: StepState = {
      segments: [segment({ key: "a", durationInSeconds: 2 })],
      framing: null,
      captionYPercent: 42,
      captionLayout: { bottomPercent: 49, maxWidthPercent: 53 },
      globalShapes: [],
      globalOverlays: [{ text: "お口ゆすいで", startOffsetSeconds: 0.5, durationInSeconds: 1.5, xPercent: 65, yPercent: 53, fontSizePx: 69 } as never],
      templateImages: [
        { src: "x.png", xPercent: 65, yPercent: 61, widthPercent: 40, heightPercent: 25, startOffsetSeconds: 0.5, durationInSeconds: 1.5 } as never,
        { src: "x.png", xPercent: 20, yPercent: 27, widthPercent: 25, heightPercent: 10, startOffsetSeconds: 2, moveFrom: { xPercent: 65, yPercent: 61, widthPercent: 40, heightPercent: 25 } } as never,
      ],
    };
    const next = keepCaptionsClear(state, look);
    expect(next.segments[0].captionShiftPercent).toBeUndefined();
    const move = next.templateImages![0].yPercent - 61;
    expect(move).toBeGreaterThan(0);
    expect(move).toBeLessThanOrEqual(8);
    expect(next.globalOverlays[0].yPercent).toBeCloseTo(53 + move, 5);
    expect(next.templateImages![1].moveFrom!.yPercent).toBeCloseTo(61 + move, 5);
    expect(next.templateImages![1].yPercent).toBe(27);
  });
});

describe("顎の決めの字幕は1行目の上の端で置く(2026-12-31 MASAKIさん)", () => {
  const templateLayout = { xPercent: 59.1, maxWidthPercent: 64, bottomPercent: 55.9, sizeScale: 1.15 };
  it("型の下の端・真ん中の固定を外す(横・幅・大きさは型のまま)", () => {
    expect(topAnchoredLayout({ ...templateLayout, centerPercent: 50 })).toEqual({ xPercent: 59.1, maxWidthPercent: 64, sizeScale: 1.15 });
  });
  it("1行・2行・縮めた字幕でも、上の端は同じ高さ", () => {
    const layout = topAnchoredLayout(templateLayout);
    const top = (caption: string, sizeScale = 1) => captionArea({ caption }, { yPercent: 46.7, layout: { ...layout, sizeScale: 1.15 * sizeScale }, fontSize: "large", captionStyle: "outline" })!.top;
    expect(top("1位です")).toBeCloseTo(46.7, 5);
    expect(top("八重歯は2位\n出っ歯")).toBeCloseTo(46.7, 5);
    expect(top("1位です", 0.7)).toBeCloseTo(46.7, 5);
    // 前の置き方(下の端で固定)では、1行と2行で上の端が1行分ちがった
    const old = (caption: string) => captionArea({ caption }, { yPercent: 46.7, layout: templateLayout, fontSize: "large", captionStyle: "outline" })!.top;
    expect(old("1位です") - old("八重歯は2位\n出っ歯")).toBeGreaterThan(3);
  });
});
