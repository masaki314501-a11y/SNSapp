import { describe, expect, it } from "vitest";
import { TEXT_STYLE_PRESETS } from "../../../remotion/shared/textStylePresets";
import {
  describeTextStyle,
  FREQUENT_TEXT_STYLE_IDS,
  REMOVED_TEXT_STYLE_NUMBERS,
  NEGATIVE_TEXT_STYLE_NUMBERS,
  textStyleTone,
  TEXT_STYLE_CHOICES,
  USABLE_TEXT_STYLE_PRESETS,
  textStyleNumber,
} from "./textStyleCatalog";

describe("強調で選ぶ文字スタイルの一覧", () => {
  it("番号は id の数字と同じ", () => {
    TEXT_STYLE_PRESETS.forEach((preset, index) => expect(textStyleNumber(preset.id)).toBe(index + 1));
  });

  it("2026-12-15: 内藤さんの指定した番号を消す(108は残す。追加の102〜104・166・168も消す)", () => {
    const usable = new Set(USABLE_TEXT_STYLE_PRESETS.map((preset) => textStyleNumber(preset.id)));
    for (const n of [31, 48, 62, 65, 73, 79, 81, 90, 91, 99, 100, 102, 103, 104, 105, 166, 168, 107, 109, 114, 131, 132, 145, 151, 153, 154, 156, 158, 163, 165, 167, 169, 170])
      expect(usable.has(n)).toBe(false);
    for (const n of [1, 30, 49, 61, 66, 72, 74, 78, 82, 108, 115, 101, 152, 155, 157, 164]) expect(usable.has(n)).toBe(true);
    expect(USABLE_TEXT_STYLE_PRESETS).toHaveLength(170 - REMOVED_TEXT_STYLE_NUMBERS.length);
    expect(USABLE_TEXT_STYLE_PRESETS).toHaveLength(104);
    expect(TEXT_STYLE_PRESETS).toHaveLength(170);
  });

  it("よく使う物は82〜89・92〜98・115〜140(131・132を除く)", () => {
    const numbers = FREQUENT_TEXT_STYLE_IDS.map(textStyleNumber);
    expect(numbers).toContain(82);
    expect(numbers).toContain(140);
    expect(numbers).not.toContain(90);
    expect(numbers).not.toContain(131);
    expect(numbers).not.toContain(132);
    expect(numbers).toHaveLength(8 + 7 + 13 + 11);
  });

  it("工程6の候補は、消した物を除き、よく使う物を先に印付きで並べる", () => {
    expect(TEXT_STYLE_CHOICES).toHaveLength(USABLE_TEXT_STYLE_PRESETS.length);
    const frequent = TEXT_STYLE_CHOICES.filter((choice) => choice.frequent);
    expect(frequent).toHaveLength(FREQUENT_TEXT_STYLE_IDS.length);
    expect(TEXT_STYLE_CHOICES.slice(0, frequent.length).every((choice) => choice.frequent && choice.label.startsWith("【よく使う】"))).toBe(true);
    expect(TEXT_STYLE_CHOICES[0].id).toBe("creative-082");
  });

  it("2026-12-15: 56〜61がネガティブ用(6個)、残りの98個がポジティブ用。工程6の候補では最後に印付きで並べる", () => {
    expect(NEGATIVE_TEXT_STYLE_NUMBERS).toEqual([56, 57, 58, 59, 60, 61]);
    const negative = TEXT_STYLE_CHOICES.filter((choice) => choice.tone === "negative");
    expect(negative.map((choice) => textStyleNumber(choice.id))).toEqual([56, 57, 58, 59, 60, 61]);
    expect(TEXT_STYLE_CHOICES.filter((choice) => choice.tone === "positive")).toHaveLength(98);
    expect(TEXT_STYLE_CHOICES.slice(-6).every((choice) => choice.label.startsWith("【ネガティブ用】"))).toBe(true);
    expect(textStyleTone("creative-058")).toBe("negative");
    expect(textStyleTone("creative-082")).toBe("positive");
    expect(textStyleTone(undefined)).toBe("positive");
  });

  it("見た目(文字の色・縁・光)が分かる説明にする", () => {
    const label = describeTextStyle(TEXT_STYLE_PRESETS[0]);
    expect(label).toMatch(/^creative-001 文字は#07A963→#ADF2BDのグラデーション・縁#FFFFFF/);
    expect(label).toContain("光");
  });
});
