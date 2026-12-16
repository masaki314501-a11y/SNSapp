import { describe, expect, it } from "vitest";
import { stackedLayoutOf } from "./stackedCards";
import { topicLabel } from "@/lib/editSteps/template";
import type { ReferenceTexts } from "./reproTest";

/** 看護師の手本に似た文言の記録(札が2つ縦に並び、その下に場面ごとの言葉、左上に問題の番号)。 */
const nurseLike = (withNamesAtEnd = false): ReferenceTexts => {
  const shots = [3, 5.4, 8, 10.5, 13];
  const items: ReferenceTexts = shots.flatMap((seconds, i) => [
    { seconds, part: "cardName" as const, text: "一般用語", xPercent: 15, yPercent: 52 },
    { seconds, part: "cardName" as const, text: "医療用語", xPercent: 14, yPercent: 69 },
    { seconds, part: "topic" as const, text: `言葉${i}`, xPercent: 50, yPercent: 58 },
    { seconds, part: "topic" as const, text: `用語${i}`, xPercent: 50, yPercent: 75 },
    { seconds, part: "topic" as const, text: `${i + 1}/8問`, xPercent: 13, yPercent: 17 },
  ]);
  items.push({ seconds: 27, part: "closing", text: "気になる方は", xPercent: 50, yPercent: 47 });
  if (withNamesAtEnd) items.push({ seconds: 27, part: "cardName", text: "一般用語", xPercent: 15, yPercent: 52 }, { seconds: 27, part: "cardName", text: "医療用語", xPercent: 14, yPercent: 69 });
  return items;
};

describe("stackedLayoutOf", () => {
  it("札が縦に並び、下に言葉が出る手本を、縦に積んだ箱として見つける", () => {
    const layout = stackedLayoutOf(nurseLike());
    expect(layout?.names.map((n) => n.label)).toEqual(["一般用語", "医療用語"]);
    expect(layout?.contents.map((c) => c.yPercent)).toEqual([58, 75]);
    expect(layout?.counter?.format).toBe("{n}/{total}問");
    // 最後の場面(締め)に札が無いので、締めの前に箱が消える
    expect(layout?.leaveBeforeEnd).toBe(true);
    // 札が出ている場面に字幕が無いので、箱が出ている間は字幕を出さない
    expect(layout?.hideCaptions).toBe(true);
  });

  it("下の箱の言葉の所に3場面以上出る赤い丸は、下の箱に重ねる丸の印にする", () => {
    const texts = nurseLike();
    expect(stackedLayoutOf(texts)?.mark).toBeNull();
    for (const seconds of [3, 5.4, 10.5]) texts.push({ seconds, part: "other", text: "転倒と書かれた赤い丸の印", xPercent: 50, yPercent: 75 });
    expect(stackedLayoutOf(texts)?.mark).toEqual({ boxIndex: 1, seconds: [3, 5.4, 10.5] });
  });

  it("札が出ている場面に字幕があれば、字幕は出す", () => {
    const texts = nurseLike();
    texts.push({ seconds: 5.4, part: "caption", text: "むくみは浮腫", xPercent: 50, yPercent: 40 });
    expect(stackedLayoutOf(texts)?.hideCaptions).toBe(false);
  });

  it("最後の場面にも札があれば、締めの間も箱を残す", () => {
    expect(stackedLayoutOf(nurseLike(true))?.leaveBeforeEnd).toBe(false);
  });

  it("札が横に並ぶ手本(日韓のような左右のカード)は対象にしない", () => {
    const sideBySide: ReferenceTexts = [3, 5, 8].flatMap((seconds) => [
      { seconds, part: "cardName" as const, text: "日本", xPercent: 25, yPercent: 60 },
      { seconds, part: "cardName" as const, text: "韓国", xPercent: 75, yPercent: 60 },
    ]);
    expect(stackedLayoutOf(sideBySide)).toBeNull();
  });
});

describe("topicLabel", () => {
  it("番号の形があれば、何問目かと全部の数を入れる", () => {
    expect(topicLabel("{n}/{total}問", "DM", 1, 5)).toBe("2/5問");
  });
  it("形が無い時と、もう番号の形の言葉はそのまま", () => {
    expect(topicLabel(undefined, "DM", 1, 5)).toBe("DM");
    expect(topicLabel("{n}/{total}問", "3/8問", 2, 5)).toBe("3/8問");
  });
});
