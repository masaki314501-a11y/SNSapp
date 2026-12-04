import { describe, expect, it } from "vitest";
import { TEMPLATE_EXTRACT_PROMPT } from "./extract";
import { applyPromptVariant, promptKeySuffix } from "./experimentSwitch";

describe("型の本体を読み取る指示文の実験(2026-12-04)", () => {
  const prompt = TEMPLATE_EXTRACT_PROMPT([]);
  const line = "人物の顔の位置と大きさ。字幕・タイトル・枠・カード・見出し・最後の一言の位置・大きさ・書体・色・縁取り・帯・光。";
  it("通常版は何も変えない", () => {
    expect(applyPromptVariant(prompt, "normal")).toBe(prompt);
    expect(promptKeySuffix("normal")).toBe("");
  });
  it("①を外すと、場面の絵・目盛りの説明が消える(見た目の行は残る)", () => {
    const text = applyPromptVariant(prompt, "no1");
    expect(text).not.toMatch(/目盛り|場面の絵/);
    expect(text).toContain(line);
  });
  it("②を外すと、見た目の行だけが消える", () => {
    const text = applyPromptVariant(prompt, "no2");
    expect(text).not.toContain(line);
    expect(text).toContain("目盛り");
  });
  it("両方外す", () => {
    const text = applyPromptVariant(prompt, "both");
    expect(text).not.toContain(line);
    expect(text).not.toMatch(/目盛り|場面の絵/);
    expect(promptKeySuffix("both")).toBe("_tpboth");
  });
});

describe("月曜送信用の切り替え(2026-12-04)", () => {
  it("A=変更点1だけ・B=変更点2だけ・C=両方", async () => {
    const { usesCaptionRgb, usesFullTextStyle } = await import("./experimentSwitch");
    const run = (value: string) => {
      process.env.CHANGE_PATTERN = value;
      const result = [usesCaptionRgb(), usesFullTextStyle()];
      delete process.env.CHANGE_PATTERN;
      return result;
    };
    expect(run("A")).toEqual([true, false]);
    expect(run("B")).toEqual([false, true]);
    expect(run("C")).toEqual([true, true]);
  });
});
