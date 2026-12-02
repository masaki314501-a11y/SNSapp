import { appendFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Models } from "@google/genai";

/**
 * Geminiに頼むたびに、使った量(トークン数)を記録だけする(12/2 内藤さん「生成費用を下げたい」の見積もりのため)。
 * 答えはそのまま返し、作る物は変えない。記録は os.tmpdir()/sns-gemini-usage.jsonl に1回1行。
 */
export const USAGE_LOG = path.join(os.tmpdir(), "sns-gemini-usage.jsonl");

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
    const response = await original.call(this, params);
    const usage = response?.usageMetadata ?? {};
    await appendFile(
      USAGE_LOG,
      `${JSON.stringify({
        at: new Date().toISOString(),
        model: params.model,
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
