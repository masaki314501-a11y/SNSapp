import { describe, expect, it } from "vitest";
import type { StepState } from "./logic";
import { hideCaptionsUnderBoxes, TEMPLATE_FILL_TAG, type ReferenceTemplate } from "./template";

/** 看護師の手本のような、上下に積んだ2つの箱の型(要る所だけ)。 */
const template = (flags: { leaveBeforeEnd?: boolean; hideCaptions?: boolean }) =>
  ({
    kind: "compare",
    compare: {
      boxes: [
        { xPercent: 50, yPercent: 57.85, widthPercent: 72, heightPercent: 11.3 },
        { xPercent: 50, yPercent: 75.05, widthPercent: 72, heightPercent: 11.3 },
      ],
      topic: { xPercent: 13, yPercent: 16.5, fontSizePx: 72, look: { fontFamily: "Noto Sans JP", color: "#FDF927" } },
      ...flags,
    },
  }) as unknown as ReferenceTemplate;

const fill = (text: string, yPercent: number, start: number, duration?: number) => ({
  text,
  xPercent: 50,
  yPercent,
  fontSizePx: 90,
  color: "#000000",
  tag: TEMPLATE_FILL_TAG,
  startOffsetSeconds: start,
  ...(duration !== undefined ? { durationInSeconds: duration } : {}),
});

/** 字幕: 0〜3 前置き、3〜6・6〜9・9〜12 の3問、12〜15「全問正解」、15〜18 締め。 */
const state = () =>
  ({
    segments: ["前置き", "DM 糖尿病", "IV 静脈注射", "CKD 慢性腎臓病", "全問正解", "コメント欄へ"].map((caption, i) => ({ key: `k${i}`, caption, startFromSeconds: i * 3, durationInSeconds: 3, captionAnimation: "none", volume: 1 })),
    globalOverlays: [
      fill("略語", 52, 0),
      fill("意味", 69, 0),
      ...[3, 6, 9].flatMap((start, i) => [fill(`${i + 1}/3問`, 16.5, start, 3), fill(`上${i}`, 57.85, start, 3), fill(`下${i}`, 75.05, start, i === 2 ? 6 : 3)]),
    ],
    globalShapes: [
      { kind: "rect", xPercent: 50, yPercent: 57.85, widthPercent: 72, heightPercent: 11.3, startOffsetSeconds: 0 },
      { kind: "rect", xPercent: 50, yPercent: 75.05, widthPercent: 72, heightPercent: 11.3, startOffsetSeconds: 0 },
    ],
    templateShapes: [],
    templateImages: [],
  }) as unknown as StepState;

describe("hideCaptionsUnderBoxes", () => {
  it("最後の問題の後に箱と札を消し、箱が出ている間の字幕だけ描かない(文言は残す)", () => {
    const out = hideCaptionsUnderBoxes(state(), template({ leaveBeforeEnd: true, hideCaptions: true }), 15);
    expect(out.segments.map((segment) => Boolean(segment.captionHidden))).toEqual([true, true, true, true, false, false]);
    expect(out.segments[1].caption).toBe("DM 糖尿病");
    // 箱は最後の問題(9秒から3秒)の後の切れ目=12秒で消える
    expect(out.globalShapes.map((shape) => shape.durationInSeconds)).toEqual([12, 12]);
    const label = (text: string) => out.globalOverlays.find((overlay) => overlay.text === text)!;
    expect(label("略語").durationInSeconds).toBe(12);
    expect(label("下2").durationInSeconds).toBe(3);
    // 番号は箱と一緒には消さない
    expect(label("3/3問").durationInSeconds).toBe(3);
  });

  it("縦の箱でない型・印の無い型は、何も変えない", () => {
    const before = state();
    expect(hideCaptionsUnderBoxes(before, template({}), 15)).toBe(before);
  });

  it("締めが最後の問題より前に来る時は、締めで箱を消す", () => {
    const out = hideCaptionsUnderBoxes(state(), template({ leaveBeforeEnd: true, hideCaptions: true }), 10.5);
    expect(out.globalShapes.map((shape) => shape.durationInSeconds)).toEqual([10.5, 10.5]);
  });
});
