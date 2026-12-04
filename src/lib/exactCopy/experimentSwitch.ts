import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * 2026-12-04 MASAKIさんとの打ち合わせの実験の切り替え(一時ファイルの印。アプリを止めずに切り替える。環境変数が先)。
 * - sns-template-prompt(TEMPLATE_PROMPT): 型の本体を読み取る最初の指示文の形
 *   normal=通常版 / no1=①場面の絵を渡さず、指示文の場面の絵・目盛りの説明も外す / no2=②「手本から読み取るもの」の
 *   「人物の顔の位置と大きさ。字幕・タイトル…光。」の行を外す / both=①と②の両方を外す
 * - sns-no-template(NO_TEMPLATE): 1 なら型を作らない(手本があっても型を使わず、今まで通りAIが手本を見て決める)
 */
const read = (file: string, env: string): string => {
  const value = process.env[env]?.trim();
  if (value) return value;
  try {
    return readFileSync(path.join(os.tmpdir(), file), "utf8").trim();
  } catch {
    return "";
  }
};

export type TemplatePromptVariant = "normal" | "no1" | "no2" | "both";

export const templatePromptVariant = (): TemplatePromptVariant => {
  const value = read("sns-template-prompt", "TEMPLATE_PROMPT");
  return value === "no1" || value === "no2" || value === "both" ? value : "normal";
};

export const withoutStills = (variant: TemplatePromptVariant = templatePromptVariant()) => variant === "no1" || variant === "both";
export const withoutLookLine = (variant: TemplatePromptVariant = templatePromptVariant()) => variant === "no2" || variant === "both";

/** 型の保存の名前に付ける印(通常版は今までの名前のまま)。 */
export const promptKeySuffix = (variant: TemplatePromptVariant = templatePromptVariant()) => (variant === "normal" ? "" : `_tp${variant}`);

export const noTemplate = () => read("sns-no-template", "NO_TEMPLATE") === "1";

/** 指示文から、①場面の絵・目盛りの説明、②見た目の行を外す。 */
export const applyPromptVariant = (prompt: string, variant: TemplatePromptVariant = templatePromptVariant()): string => {
  let text = prompt;
  if (withoutLookLine(variant)) text = text.replace("- 人物の顔の位置と大きさ。字幕・タイトル・枠・カード・見出し・最後の一言の位置・大きさ・書体・色・縁取り・帯・光。\n", "");
  if (withoutStills(variant))
    text = text
      .replace(/^場面の絵には、位置を読むための目盛りを描いてあります.*\n/m, "")
      .replace("、目盛りで測る(縁取りは含めない)", "(縁取りは含めない)")
      .replace("(場面の絵を全部見比べて決める)", "");
  return text;
};

/**
 * 2026-12-04 月曜送信用の切り替え(印 sns-1204-pattern・環境変数 CHANGE_PATTERN)。A=変更点1だけ(ふつうの字幕の色を手本からRGBで指定)・
 * B=変更点2だけ(強調は文字スタイルをそのまま全部反映)・C または無し=両方。
 */
export const changePattern = (): "A" | "B" | "C" => {
  const value = read("sns-1204-pattern", "CHANGE_PATTERN").toUpperCase();
  return value === "A" || value === "B" ? value : "C";
};
export const usesCaptionRgb = () => changePattern() !== "B";
export const usesFullTextStyle = () => changePattern() !== "A";
