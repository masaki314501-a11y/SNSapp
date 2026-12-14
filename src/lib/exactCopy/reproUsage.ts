import { readFile } from "node:fs/promises";
import { USAGE_LOG } from "@/lib/gemini/usageLog";

/** Geminiに頼んだ回数と、かかった金額(円)のおよそ。 */
export type Usage = { calls: number; yen: number };
/** 100万トークンあたりのドル(入力・出力)と、1ドルの円。data/generation-projects/logs/cost.py と同じ計算。 */
const PRICE = { pro: [2, 12], flash: [0.5, 3] } as const;
const YEN_PER_DOLLAR = 150;

/** from〜to の間に頼んだ分を、使用量の記録から数える。tag があれば、その印の付いた仕事の分だけ。 */
export const usageBetween = async (from: Date, to: Date, { tag, file = USAGE_LOG }: { tag?: string; file?: string } = {}): Promise<Usage> => {
  const text = await readFile(file, "utf8").catch(() => "");
  let calls = 0;
  let yen = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line) as { at: string; model?: string; input?: number | null; output?: number | null; thoughts?: number | null; tag?: string };
      if (tag !== undefined && item.tag !== tag) continue;
      if (item.at < from.toISOString() || item.at > to.toISOString()) continue;
      const [input, output] = item.model?.includes("pro") ? PRICE.pro : PRICE.flash;
      calls++;
      yen += (((item.input ?? 0) * input + ((item.output ?? 0) + (item.thoughts ?? 0)) * output) / 1e6) * YEN_PER_DOLLAR;
    } catch {
      // 書きかけの行は数えない
    }
  }
  return { calls, yen: Math.round(yen * 10) / 10 };
};
