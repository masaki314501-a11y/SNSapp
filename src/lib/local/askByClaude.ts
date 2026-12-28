import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Part, Schema } from "@google/genai";
import type { z } from "zod";
import { runRound } from "./claudeCall";

/**
 * ローカルだけの生成 手順8(2026-12-29): 型作りの AI の問いを、Gemini の代わりに claude -p に聞く口。
 * - 問いの文はそのまま渡す。絵(inlineData)はファイルに書き出し、Read で開いてもらう
 * - 動画(ファイルの参照)は渡せないので、その所に「動画は渡せない」と書く(型作りの問いには、もともと場面の絵が添えてある)
 * - 答えの形は、Gemini 向けの形(Schema)を JSON Schema に直して --json-schema に渡し、受け取った答えは呼んだ側の検査(zod)で確かめる
 * - 同じ問い(文と絵が同じ)の答えは保存から使う(data/local-gen/asks/。同じ問いを同時に何回か聞く時は、別々の答えにする)
 */

/** claude -p で答える問いの名前(型作りと再現テストの文言)。 */
export const CLAUDE_ASK_LABELS = new Set([
  "見た目の手本の型",
  "見た目の手本の冒頭のタイトル",
  "見た目の手本の最後の一言",
  "見た目の手本の字幕",
  "見た目の手本の文字の見た目",
  "再現テストの文言",
  // 工程の中の、文字か絵だけで答えられる問い(2026-12-29 ピース 指示4: 答えが無い検査を合格にしない。前はローカルで空の答えを返していた)
  "誤字・脱字の確認",
  "枠の絵と項目の言葉",
  "字幕を短くする",
  "効果音を鳴らす強調",
]);

const ASK_DIR = path.join(process.cwd(), "data", "local-gen", "asks");

const SYSTEM_PROMPT =
  "あなたはショート動画の編集チームの一員です。指示に出てくる絵は、同じフォルダーの画像ファイルです。Read で開いて見てください。" +
  "動画そのものは渡せないので、絵から判断してください。決められた答えの形(JSON)だけで答えてください。";

/** Gemini の Schema(Type.OBJECT など)を JSON Schema(draft-7)に直す。 */
export const geminiToJsonSchema = (schema: Schema): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  const type = String(schema.type ?? "").toLowerCase();
  if (type && type !== "type_unspecified") out.type = schema.nullable ? [type, "null"] : type;
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = schema.nullable ? [...schema.enum, null] : schema.enum;
  if (schema.properties) {
    out.properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, geminiToJsonSchema(value)]));
    out.additionalProperties = false;
  }
  if (schema.required) out.required = schema.required;
  if (schema.items) out.items = geminiToJsonSchema(schema.items);
  if (schema.minItems !== undefined) out.minItems = Number(schema.minItems);
  if (schema.maxItems !== undefined) out.maxItems = Number(schema.maxItems);
  if (schema.minimum !== undefined) out.minimum = schema.minimum;
  if (schema.maximum !== undefined) out.maximum = schema.maximum;
  if (schema.anyOf) out.anyOf = schema.anyOf.map(geminiToJsonSchema);
  return out;
};

const sameAsk = new Map<string, number>();

/** 渡された動画が、準備を済ませた素材(data/local-gen/index.json にある物)か。 */
export const preparedMaterialOf = (parts: Part[]): string | null => {
  const uri = parts.find((part) => part.fileData?.fileUri?.startsWith("local://"))?.fileData?.fileUri;
  if (!uri) return null;
  const index = JSON.parse(readFileSync(path.join(process.cwd(), "data", "local-gen", "index.json"), "utf8")) as Record<string, string>;
  return index[path.parse(uri.slice("local://".length)).name] ?? null;
};

/**
 * 手本の音声の把握(型作りの前に一度だけ。手順8): 手本を Whisper(設定A)で書き起こし、動画の代わりにその文を渡して claude -p に答えてもらう。
 * 書き起こしは data/local-gen/transcripts/ref_<手本の名前>_A.json に残し、2回目からは使い回す。
 */
export const askSpeechOfReference = async <T>(params: { label: string; parts: Part[]; schema: Schema; parse: z.ZodType<T> }): Promise<T> => {
  const uri = params.parts.find((part) => part.fileData?.fileUri?.startsWith("local://"))?.fileData?.fileUri;
  if (!uri) throw new Error("ローカルだけの生成: 手本の音声の把握に、動画がありません");
  const video = uri.slice("local://".length);
  const out = path.join(process.cwd(), "data", "local-gen", "transcripts", `ref_${path.parse(video).name}_A.json`);
  if (!existsSync(out)) {
    const python = path.join(process.cwd(), ".local-tools", "venv", "bin", "python");
    const run = spawnSync(python, [path.join(process.cwd(), "scripts", "local", "transcribe.py"), video, out, "A"], { encoding: "utf8", maxBuffer: 1 << 26 });
    if (run.status !== 0) throw new Error(`ローカルだけの生成: 手本の書き起こしに失敗しました: ${run.stderr.slice(-300)}`);
  }
  const segments = (JSON.parse(readFileSync(out, "utf8")) as { segments: { start: number; end: number; text: string }[] }).segments;
  const transcript = segments.map((seg) => `${seg.start.toFixed(1)}〜${seg.end.toFixed(1)}秒 ${seg.text}`).join("\n");
  const parts = params.parts.map((part) =>
    part.fileData ? { text: `【動画の代わりに、音声を機械(Whisper)で書き起こした物。聞き違いがあることがあります】\n${transcript}` } : part
  );
  return askByClaude({ ...params, label: `手本の${params.label}`, parts });
};

export const askByClaude = async <T>(params: { label: string; parts: Part[]; schema: Schema; parse: z.ZodType<T> }): Promise<T> => {
  const hash = createHash("sha1");
  for (const part of params.parts) hash.update(part.text ?? part.inlineData?.data ?? part.fileData?.fileUri ?? "");
  const key = hash.digest("hex").slice(0, 12);
  const k = (sameAsk.get(key) ?? 0) + 1;
  sameAsk.set(key, k);
  const workDir = path.join(ASK_DIR, `${params.label.replace(/[^\p{L}\p{N}_-]/gu, "_")}_${key}_${k}`);
  mkdirSync(workDir, { recursive: true });
  let image = 0;
  const prompt = params.parts
    .map((part) => {
      if (part.text) return part.text;
      if (part.inlineData?.data) {
        image++;
        const ext = part.inlineData.mimeType?.includes("jpeg") ? "jpg" : "png";
        const file = `絵${image}.${ext}`;
        writeFileSync(path.join(workDir, file), Buffer.from(part.inlineData.data, "base64"));
        return `[絵: ${file}]`;
      }
      if (part.fileData) return "(ここに動画がありました。動画は渡せないので、添えた場面の絵で判断してください)";
      return "";
    })
    .filter(Boolean)
    .join("\n");
  const result = await runRound({
    name: "answer",
    prompt,
    schema: params.parse,
    jsonSchema: geminiToJsonSchema(params.schema),
    systemPrompt: SYSTEM_PROMPT,
    workDir,
  });
  if (!result.answer) throw new Error(`ローカルだけの生成: 「${params.label}」を claude -p で答えられませんでした(${result.problems.slice(0, 2).join(" / ")})`);
  console.info(`[ローカル] ${params.label}: claude -p ${result.fromSaved ? "保存から" : `${result.tries}回・${result.seconds}秒`}`);
  return result.answer;
};
