import { AsyncLocalStorage } from "node:async_hooks";
import { noteGeminiCall } from "@/lib/exactCopy/templateTiming";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { Models } from "@google/genai";
import { REFERENCE_STORE_DIR } from "@/lib/referenceStore";
import { costYenOf, type UsageForCost } from "@/lib/gemini/pricing";

/**
 * Geminiに頼むたびに、使った量(トークン数)を記録だけする(12/2 内藤さん「生成費用を下げたい」の見積もりのため)。
 * 答えはそのまま返し、作る物は変えない。記録は data/reference-templates/sns-gemini-usage.jsonl(本番は一時フォルダー) に1回1行。
 */
export const USAGE_LOG = path.join(REFERENCE_STORE_DIR, "sns-gemini-usage.jsonl");

/**
 * どの仕事が頼んだかの印。tag: 再現テストの回数と金額を分けて数えるため。
 * step・video・label: 12/24 MASAKIさん「1回約300円のうち、どこにいくらかかっているか」を工程ごと・呼び出しごとに分けるため。
 */
type UsageContext = { tag?: string; step?: string; video?: string; label?: string };
const contexts = new AsyncLocalStorage<UsageContext>();
const withContext = <T>(add: UsageContext, work: () => Promise<T>): Promise<T> =>
  contexts.run({ ...contexts.getStore(), ...add }, work);
export const withUsageTag = <T>(tag: string, work: () => Promise<T>): Promise<T> => withContext({ tag }, work);
/** 呼び出しの名前(askJson の label など)を付けて頼む。 */
export const withUsageLabel = <T>(label: string, work: () => Promise<T>): Promise<T> => withContext({ label }, work);
/** APIの入り口で、この後の呼び出しに工程と動画の印を付ける(処理の中身は包まない。この依頼の流れの中だけに効く)。 */
export const markUsage = (add: UsageContext): void => contexts.enterWith({ ...contexts.getStore(), ...add });

type Internal = (this: unknown, params: { model?: string; contents?: unknown }) => Promise<{ usageMetadata?: Record<string, unknown> }>;
const proto = Models.prototype as unknown as { generateContentInternal: Internal; __usageLogged?: boolean };

const hintOf = (contents: unknown): string => {
  const text = JSON.stringify(contents ?? "").match(/"text":"((?:[^"\\]|\\.){0,400})/g)?.pop() ?? "";
  return text.replace(/^"text":"/, "").slice(0, 60);
};
const mediaOf = (contents: unknown) => {
  const json = JSON.stringify(contents ?? "");
  return { files: (json.match(/"fileUri"/g) ?? []).length, inline: (json.match(/"inlineData"/g) ?? []).length };
};

if (!proto.__usageLogged) {
  proto.__usageLogged = true;
  const original = proto.generateContentInternal;
  proto.generateContentInternal = async function (params) {
    const started = Date.now();
    const context = contexts.getStore() ?? {};
    const common = () => ({
      at: new Date().toISOString(),
      model: params.model,
      ...(context.tag ? { tag: context.tag } : {}),
      ...(context.step ? { step: context.step } : {}),
      ...(context.label ? { label: context.label } : {}),
      ...(context.video ? { video: context.video } : {}),
    });
    const write = (row: Record<string, unknown>) =>
      mkdir(REFERENCE_STORE_DIR, { recursive: true })
        .catch(() => undefined)
        .then(() => appendFile(USAGE_LOG, `${JSON.stringify(row)}\n`))
        .catch(() => undefined);
    let response: Awaited<ReturnType<Internal>>;
    try {
      response = await original.call(this, params);
    } catch (error) {
      // 失敗した呼び出しも1行残す(費用は出さない)。誤りはそのまま投げ直す
      await write({
        ...common(),
        ok: false,
        error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
        ...mediaOf(params.contents),
        seconds: Math.round((Date.now() - started) / 100) / 10,
        hint: hintOf(params.contents),
      });
      throw error;
    }
    noteGeminiCall(Math.round((Date.now() - started) / 100) / 10, String(params.model ?? ""), hintOf(params.contents));
    const usage = (response?.usageMetadata ?? {}) as Record<string, unknown> & UsageForCost;
    const version = (response as { modelVersion?: string })?.modelVersion;
    await write({
      ...common(),
      ...(version ? { version } : {}),
      ...(usage.serviceTier ? { tier: usage.serviceTier } : {}),
      input: usage.promptTokenCount ?? null,
      output: usage.candidatesTokenCount ?? null,
      thoughts: usage.thoughtsTokenCount ?? null,
      ...(usage.cachedContentTokenCount ? { cached: usage.cachedContentTokenCount } : {}),
      ...(usage.toolUsePromptTokenCount ? { toolUse: usage.toolUsePromptTokenCount } : {}),
      details: usage.promptTokensDetails ?? null,
      ...(usage.candidatesTokensDetails ? { outputDetails: usage.candidatesTokensDetails } : {}),
      yen: costYenOf(version ?? String(params.model ?? ""), usage),
      ...mediaOf(params.contents),
      seconds: Math.round((Date.now() - started) / 100) / 10,
      hint: hintOf(params.contents),
    });
    return response;
  };
}
