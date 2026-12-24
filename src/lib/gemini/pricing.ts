/**
 * Gemini の1回分の費用の見積もり(記録だけに使う。作る物は変えない)。
 * 2026-12-24 に読んだ公式の料金表(https://aistudio.google.com/docs/pricing、有料の段・1ドル=150円)。
 * - gemini-pro-latest は gemini-3.1-pro-preview、gemini-flash-latest は gemini-3.8-flash が答えた(12/24 に1回ずつ試した)。
 * - Flex(service_tier=flex)は標準の半額(https://aistudio.google.com/docs/flex-inference)。
 * 表に無いモデルは費用を出さない(null)。
 */
export const YEN_PER_USD = 150;

type Rate = {
  /** 100万トークンあたりのドル。 */
  input: number;
  output: number;
  cached: number;
  /** 入力が20万トークンを超えた時の値(無いモデルは同じ値)。 */
  inputLong?: number;
  outputLong?: number;
  cachedLong?: number;
  /** 絵を作るモデルの、絵の出力の値。 */
  imageOutput?: number;
  /** 声を作るモデルの、声の出力の値。 */
  audioOutput?: number;
};

const FLASH_2026: Rate = { input: 0.75, output: 3.75, cached: 0.075 };
// 2027-01-01 から(公式の表に書いてある値上げ)
const FLASH_2027: Rate = { input: 1.5, output: 7.5, cached: 0.15 };

const rateOf = (model: string, at: Date): Rate | null => {
  const name = model.replace(/^models\//, "");
  if (/^gemini-3\.1-pro-preview|^gemini-pro-latest/.test(name))
    return { input: 2, output: 12, cached: 0.2, inputLong: 4, outputLong: 18, cachedLong: 0.4 };
  if (/^gemini-3\.1-flash-image/.test(name)) return { input: 0.5, output: 3, cached: 0.05, imageOutput: 60 };
  if (/^gemini-3\.8-flash-tts/.test(name)) return { input: 0.5, output: 9, cached: 0.05, audioOutput: 9 };
  if (/^gemini-3\.8-flash|^gemini-flash-latest/.test(name)) return at < new Date("2027-01-01T00:00:00Z") ? FLASH_2026 : FLASH_2027;
  return null;
};

type Count = { modality?: string; tokenCount?: number };
export type UsageForCost = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
  toolUsePromptTokenCount?: number;
  candidatesTokensDetails?: Count[];
  serviceTier?: string;
};

/** 1回分の費用(円)。モデルが表に無い・量が分からない時は null。 */
export const costYenOf = (model: string, usage: UsageForCost, at = new Date()): number | null => {
  const rate = rateOf(model, at);
  if (!rate || usage.promptTokenCount == null) return null;
  const prompt = usage.promptTokenCount + (usage.toolUsePromptTokenCount ?? 0);
  const long = prompt > 200_000;
  const cached = usage.cachedContentTokenCount ?? 0;
  const inputRate = long ? (rate.inputLong ?? rate.input) : rate.input;
  const outputRate = long ? (rate.outputLong ?? rate.output) : rate.output;
  const cachedRate = long ? (rate.cachedLong ?? rate.cached) : rate.cached;
  const details = usage.candidatesTokensDetails ?? [];
  const special = rate.imageOutput ?? rate.audioOutput;
  const specialTokens = special
    ? details.length > 0
      ? details.filter((d) => /IMAGE|AUDIO/i.test(d.modality ?? "")).reduce((sum, d) => sum + (d.tokenCount ?? 0), 0)
      : (usage.candidatesTokenCount ?? 0)
    : 0;
  const textOut = (usage.candidatesTokenCount ?? 0) - specialTokens + (usage.thoughtsTokenCount ?? 0);
  const usd =
    ((prompt - cached) * inputRate + cached * cachedRate + textOut * outputRate + specialTokens * (special ?? 0)) / 1_000_000;
  const tier = usage.serviceTier === "flex" ? 0.5 : 1;
  return Math.round(usd * tier * YEN_PER_USD * 1000) / 1000;
};
