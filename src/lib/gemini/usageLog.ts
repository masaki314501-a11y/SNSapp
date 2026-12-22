import { AsyncLocalStorage } from "node:async_hooks";
import { noteGeminiCall } from "@/lib/exactCopy/templateTiming";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { Models } from "@google/genai";
import { REFERENCE_STORE_DIR } from "@/lib/referenceStore";

/**
 * Geminiに頼むたびに、使った量(トークン数)を記録だけする(12/2 内藤さん「生成費用を下げたい」の見積もりのため)。
 * 答えはそのまま返し、作る物は変えない。記録は data/reference-templates/sns-gemini-usage.jsonl(本番は一時フォルダー) に1回1行。
 */
export const USAGE_LOG = path.join(REFERENCE_STORE_DIR, "sns-gemini-usage.jsonl");

/** どの仕事が頼んだかの印(再現テストの回数と金額を分けて数えるため)。 */
const tags = new AsyncLocalStorage<string>();
export const withUsageTag = <T>(tag: string, work: () => Promise<T>): Promise<T> => tags.run(tag, work);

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
    const tag = tags.getStore();
    const response = await original.call(this, params);
    noteGeminiCall(Math.round((Date.now() - started) / 100) / 10, String(params.model ?? ""), hintOf(params.contents));
    const usage = response?.usageMetadata ?? {};
    await mkdir(REFERENCE_STORE_DIR, { recursive: true }).catch(() => undefined);
    await appendFile(
      USAGE_LOG,
      `${JSON.stringify({
        at: new Date().toISOString(),
        model: params.model,
        ...(tag ? { tag } : {}),
        input: usage.promptTokenCount ?? null,
        output: usage.candidatesTokenCount ?? null,
        thoughts: usage.thoughtsTokenCount ?? null,
        details: usage.promptTokensDetails ?? null,
        ...mediaOf(params.contents),
        seconds: Math.round((Date.now() - started) / 100) / 10,
        hint: hintOf(params.contents),
      })}\n`
    ).catch(() => undefined);
    return response;
  };
}
