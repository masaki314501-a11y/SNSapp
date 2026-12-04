import { describe, expect, it } from "vitest";
import { TEXT_STYLE_PRESETS } from "../../../remotion/shared/textStylePresets";
import { describeTextStyle, TEXT_STYLE_CHOICES } from "./textStyleCatalog";

describe("強調で選ぶ文字スタイルの一覧(2026-12-04)", () => {
  it("ツールの文字スタイルを全部、id の順に並べる", () => {
    expect(TEXT_STYLE_CHOICES).toHaveLength(TEXT_STYLE_PRESETS.length);
    expect(TEXT_STYLE_CHOICES[0].id).toBe("creative-001");
  });

  it("見た目(文字の色・縁・光)が分かる説明にする", () => {
    const label = describeTextStyle(TEXT_STYLE_PRESETS[0]);
    expect(label).toMatch(/^creative-001 文字は#07A963→#ADF2BDのグラデーション・縁#FFFFFF/);
    expect(label).toContain("光");
  });
});
