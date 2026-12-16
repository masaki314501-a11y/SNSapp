import { describe, expect, it } from "vitest";
import { materialOf, type ReferenceTexts } from "./reproTest";
import type { ReferenceTemplate } from "@/lib/editSteps/template";

/** インプラントの手本のような、冒頭だけ出る縦書き3列のタイトルの型(要る所だけ)。 */
const columnsTemplate = {
  kind: "none",
  caption: { topPercent: 68, xPercent: 50, maxWidthPercent: 80, style: "outline", textColor: "#FFFFFF", accentColor: "#000000" },
  title: {
    lines: [{}, {}, {}],
    columns: [
      { xPercent: 83, topPercent: 16, fontSizePx: 86 },
      { xPercent: 48, topPercent: 28, fontSizePx: 86 },
      { xPercent: 21, topPercent: 47, fontSizePx: 106 },
    ],
    seconds: 4.25,
  },
} as unknown as ReferenceTemplate;

describe("materialOf", () => {
  it("縦書きの列のタイトルは、タイトルが出ている間の場面の文言を右の列から順につなぐ", () => {
    const texts: ReferenceTexts = [
      { seconds: 0.6, part: "title", text: "自由診療専門", xPercent: 84, yPercent: 34 },
      { seconds: 0.6, part: "title", text: "妥協しない歯科医\n鶴田剛士", xPercent: 25, yPercent: 57 },
      // 後で出る縦書きの言葉は字幕なので、タイトルに入れない
      { seconds: 7, part: "title", text: "審美×バイオミメティクス", xPercent: 78, yPercent: 47 },
      { seconds: 14.9, part: "title", text: "壊れない強い歯を実現", xPercent: 78, yPercent: 47 },
    ];
    expect(materialOf(texts, [0.6, 7, 14.9], 48, columnsTemplate).title).toBe("自由診療専門\n妥協しない歯科医\n鶴田剛士");
  });
});
