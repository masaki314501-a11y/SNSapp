import { describe, expect, it } from "vitest";
import type { EditableState, ReviseEditResult } from "@/lib/gemini/reviseEdit";
import { countRevision, describeRevision } from "./reviseDiff";

const before = {
  theme: { primaryColor: "#FF0000", fontFamily: "a", captionPosition: "bottom", captionStyle: "x", fontSize: "m" },
  hook: null,
  cta: null,
  globalOverlays: [{ text: "1位", xPercent: 17 }, { text: "タイトル", xPercent: 50 }],
  globalImages: [{ src: "a.jpg", xPercent: 28 }],
  globalShapes: [{ kind: "rect", xPercent: 28 }, { kind: "rect", xPercent: 50, decorative: true }],
  clips: [{ id: 0, startFromSeconds: 0, durationInSeconds: 1, caption: "こんにちは", captionAnimation: "cut" }],
  sfx: [],
} as unknown as EditableState;

describe("AIに頼むで実際に変わる物", () => {
  it("頼んだ物だけが変わった時は、その物だけを数える(省略時の値が足されても変わったと数えない)", () => {
    const after = {
      ...before,
      globalOverlays: [{ text: "1位", xPercent: 19, rotationDeg: undefined }, { text: "タイトル", xPercent: 50 }],
      globalImages: [{ src: "a.jpg", xPercent: 30 }],
      globalShapes: [{ kind: "rect", xPercent: 30 }, { kind: "rect", xPercent: 50, decorative: true }],
    } as unknown as ReviseEditResult["state"];
    expect(describeRevision(countRevision(before, after))).toEqual([
      "画面の文字: 1か所を変更",
      "画像・絵: 1か所を変更",
      "枠・カード・帯: 1か所を変更",
    ]);
  });

  it("頼んでいない字幕や帯が変わった・消えた時も出す", () => {
    const after = {
      ...before,
      globalShapes: [{ kind: "rect", xPercent: 28 }],
      clips: [{ ...before.clips[0], caption: "こんばんは" }],
    } as unknown as ReviseEditResult["state"];
    expect(describeRevision(countRevision(before, after))).toEqual(["枠・カード・帯: 1個を削除", "字幕: 1か所を変更"]);
  });
});
