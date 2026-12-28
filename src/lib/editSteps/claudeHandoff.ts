import { mkdir, readFile, rename, appendFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Part, Schema } from "@google/genai";
import type { z } from "zod";

/**
 * 試し用の分岐(2026-12-28 MASAKIさんの指示・ピース経由): 決めた名前のAI呼び出しだけを、Gemini ではなく
 * ファイル経由で外(Claude Code)に答えてもらう。
 * - 環境変数 CLAUDE_HANDOFF_DIR が無い時は何もしない(今の通常の動きのまま)。
 * - CLAUDE_HANDOFF_LABELS(カンマ区切り。既定は「強調テロップ」= 工程6の強調の呼び出し)に入っている label だけを差し替える。
 * - 頼む物(Gemini に渡している parts と答えの形 schema)を <dir>/<番号>_<label>_request.json と .txt に書き、
 *   <dir>/<番号>_<label>_answer.json ができるのを待つ。答えは Gemini の時と同じ parse で確かめる。
 * - 形が崩れていた時は、答えを _bad<k>.json に移し、理由を _error<k>.txt に書いて、もう一度待つ(3回まで)。
 * - 1回ごとの待った秒・崩れた回数を <dir>/handoff-log.jsonl に1行残す。
 */
export const handoffDirFor = (label: string): string | null => {
  const dir = process.env.CLAUDE_HANDOFF_DIR;
  if (!dir) return null;
  const labels = (process.env.CLAUDE_HANDOFF_LABELS ?? "強調テロップ").split(",").map((value) => value.trim()).filter(Boolean);
  return labels.includes(label) ? dir : null;
};

const POLL_MS = 2_000;
const WAIT_MS = 35 * 60 * 1000;
const MAX_BAD = 3;
let counter = 0;

const describePart = (part: Part) =>
  part.text !== undefined
    ? { text: part.text }
    : { notText: part.inlineData ? `inlineData ${part.inlineData.mimeType}` : part.fileData ? `fileData ${part.fileData.mimeType} ${part.fileData.fileUri}` : "その他" };

export const askViaFile = async <T>(dir: string, params: { model: string; parts: Part[]; schema: Schema; parse: z.ZodType<T>; label: string }): Promise<T> => {
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = path.join(dir, `${stamp}_${++counter}_${params.label}`);
  const parts = params.parts.map(describePart);
  await writeFile(`${base}_request.json`, JSON.stringify({ label: params.label, model: params.model, parts, schema: params.schema }, null, 1));
  await writeFile(
    `${base}_request.txt`,
    `${parts.map((part) => ("text" in part ? part.text : `[文字ではない物: ${part.notText}]`)).join("\n\n----\n\n")}\n\n==== 答えの形(JSON Schema) ====\n${JSON.stringify(params.schema, null, 1)}\n`
  );
  console.info(`[claudeHandoff] ${params.label}: 頼む物を書きました。答えを待ちます: ${base}_answer.json`);
  const started = Date.now();
  let bad = 0;
  for (;;) {
    if (Date.now() - started > WAIT_MS) throw new Error(`${params.label}: ファイルの答えが${WAIT_MS / 60000}分で来ませんでした(試し用の分岐)`);
    const text = await readFile(`${base}_answer.json`, "utf8").catch(() => null);
    if (text === null) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      continue;
    }
    let reason: string | null = null;
    let data: T | null = null;
    try {
      const parsed = params.parse.safeParse(JSON.parse(text));
      if (parsed.success) data = parsed.data;
      else reason = parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" / ");
    } catch (error) {
      reason = `JSONとして読めません: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (data !== null) {
      await appendFile(path.join(dir, "handoff-log.jsonl"), `${JSON.stringify({ label: params.label, request: path.basename(base), seconds: Math.round((Date.now() - started) / 100) / 10, badAnswers: bad, notTextParts: parts.filter((part) => "notText" in part).length })}\n`);
      return data;
    }
    bad++;
    await rename(`${base}_answer.json`, `${base}_bad${bad}.json`);
    await writeFile(`${base}_error${bad}.txt`, `${reason}\n`);
    console.warn(`[claudeHandoff] ${params.label}: 答えの形が崩れていました(${bad}回目): ${reason}`);
    if (bad >= MAX_BAD) throw new Error(`${params.label}: ファイルの答えの形が${MAX_BAD}回崩れました(試し用の分岐): ${reason}`);
  }
};
