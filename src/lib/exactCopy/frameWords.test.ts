import { describe, expect, it } from "vitest";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { applyFrameWords, frameWordsOf } from "./frameWords";
import type { ReferenceTexts } from "./reproTest";

const frames = (over: Partial<NonNullable<ReferenceTemplate["frames"]>> = {}): NonNullable<ReferenceTemplate["frames"]> => ({
  xPercent: 20,
  widthPercent: 26,
  topPercent: 18,
  bottomPercent: 80,
  gapPercent: 2,
  maxHeightPercent: 14,
  defaultCount: 4,
  shape: { borderWidthPx: 8, fillOpacity: 1, cornerRadiusPx: 0 },
  number: { format: "{n}位", fontSizePx: 24, looks: [{ fontFamily: "Noto Sans JP", color: "#000000" }] },
  content: "image",
  label: { fontSizePx: 60, look: { fontFamily: "Noto Sans JP", color: "#000000" } },
  ...over,
});

describe("ランキングの枠の出し方を手本の文言から見分ける", () => {
  it("項目を言うと消える枠ごとの言葉は、番号の代わりの言葉(このワードの手本)", () => {
    const words = ["ガチ危険", "危険", "プチ危険", "まぁ耐え"];
    const ys = [25, 41, 56, 72];
    const texts: ReferenceTexts = [
      ...words.map((text, i) => ({ seconds: 0.6, part: "cardName" as const, text, xPercent: 19, yPercent: ys[i] })),
      { seconds: 10, part: "other", text: "出っ歯の文字とイラストのカード", xPercent: 19, yPercent: 25 },
      ...words.slice(1).map((text, i) => ({ seconds: 10, part: "cardName" as const, text, xPercent: 19, yPercent: ys[i + 1] })),
      { seconds: 50, part: "other", text: "深い\n噛み合わせの文字とイラストのカード", xPercent: 19, yPercent: 41 },
    ];
    const found = frameWordsOf(texts, frames())!;
    expect(found.words).toEqual(words);
    expect(found.label).toEqual({ position: "top", fromStart: false, names: ["出っ歯", "深い噛み合わせ"] });
    const next = applyFrameWords(frames(), found);
    expect(next.number).toMatchObject({ texts: words, position: "center", untilFilled: true });
    expect(next.number.hidden).toBeUndefined();
    expect(next.label.position).toBe("top");
  });

  it("数字の無い言葉を「枠の番号」と読んだ時も、枠ごとの言葉にする(12/29 claude -p の文言)", () => {
    const words = ["ガチ危険", "危険", "プチ危険", "まぁ耐え"];
    const ys = [25, 41, 56, 72];
    const texts: ReferenceTexts = [
      ...words.map((text, i) => ({ seconds: 0.6, part: "frameNumber" as const, text, xPercent: 20, yPercent: ys[i] })),
      ...words.slice(1).map((text, i) => ({ seconds: 10, part: "frameNumber" as const, text, xPercent: 20, yPercent: ys[i + 1] })),
    ];
    expect(frameWordsOf(texts, frames())!.words).toEqual(words);
  });

  it("数字の入った「枠の番号」があれば、今までどおり番号", () => {
    const texts: ReferenceTexts = [
      { seconds: 0.6, part: "frameNumber", text: "1位", xPercent: 20, yPercent: 25 },
      { seconds: 0.6, part: "frameNumber", text: "2位", xPercent: 20, yPercent: 41 },
    ];
    expect(frameWordsOf(texts, frames())).toBeNull();
  });

  it("始めから終わりまで枠の下に出ている言葉は、項目の名前(NG習慣の手本)", () => {
    const names = ["A4", "A3", "A2", "A1", "BL1"];
    const f = frames({ xPercent: 22, widthPercent: 28, topPercent: 17.5, bottomPercent: 90.8, gapPercent: 1.5, defaultCount: 5 });
    const texts: ReferenceTexts = [0.6, 10, 30, 60].flatMap((seconds) =>
      names.map((text, i) => ({ seconds, part: "cardName" as const, text, xPercent: 22, yPercent: 29 + i * 15 }))
    );
    const found = frameWordsOf(texts, f)!;
    expect(found.words).toBeNull();
    expect(found.label).toEqual({ position: "bottom", fromStart: true, names });
    const next = applyFrameWords(f, found);
    expect(next.number.hidden).toBe(true);
    expect(next.label).toMatchObject({ position: "bottom", fromStart: true });
  });

  it("手本の文言に番号があれば今までどおり", () => {
    const texts: ReferenceTexts = [{ seconds: 1, part: "frameNumber", text: "1位", xPercent: 10, yPercent: 30 }];
    expect(frameWordsOf(texts, frames())).toBeNull();
  });
});
