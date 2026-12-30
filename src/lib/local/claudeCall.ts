import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

/**
 * ローカルだけの生成(2026-12-28〜 MASAKIさんの決め): Claude Code を画面なし(claude -p)で呼ぶ、ただ1つの入口。
 * - 答えの形は --json-schema で固定(zod の形から作る)
 * - 使える道具は読み取りだけ(Read・Glob・Grep。静止画を見るため)
 * - ANTHROPIC_API_KEY は環境から外す(ログインしている Claude Code のアカウントで動かす)。--bare は付けない
 * - 答えは回ごとにファイルに残し、済んだ回は飛ばす(途中から再開できる)
 * - プログラムの検査(check)に外れたら、外れた理由を足してその回をやり直す。maxTries 回で直らなければ「人の確認」の印を付ける
 */

export type ClaudeRun = { ok: boolean; structured: unknown; text: string; costUsd: number | null; models: string[]; seconds: number; error?: string };
export type ClaudeRunner = (args: { prompt: string; jsonSchema: object; cwd: string; systemPrompt: string; /** 時間切れ(ミリ秒)。省くと20分。 */ timeoutMs?: number }) => Promise<ClaudeRun>;

export type RoundSpec<T> = {
  /** 回の名前(ファイル名に使う。例 "round1_words") */
  name: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** プログラム側の検査。外れた所を文で返す(空なら合格) */
  check?: (answer: T) => string[];
  /** 答えを残すフォルダー */
  workDir: string;
  /** Claude が読み取ってよいフォルダー(静止画など)。既定は workDir */
  cwd?: string;
  /** 1回目を含めた試す回数(既定2) */
  maxTries?: number;
  runner?: ClaudeRunner;
  /** 答えの形(JSON Schema)を直接渡す時(zod の形から作れない時。型作りの問いなど) */
  jsonSchema?: object;
  /** 決まりの文を替える時(既定は回の決まり) */
  systemPrompt?: string;
  /** 1回の claude -p の時間切れ(ミリ秒)。省くと20分。 */
  timeoutMs?: number;
};

export type RoundResult<T> = { answer: T | null; problems: string[]; needsHuman: boolean; tries: number; seconds: number; costUsd: number; fromSaved: boolean };

const SYSTEM_PROMPT =
  "あなたはショート動画の編集チームの一員です。プログラムが測った「カルテ」と指示を読み、決められた答えの形(JSON)だけで答えてください。" +
  "秒や座標はカルテだけが持っています。答えには秒や座標を書かず、カルテの番号で指してください。" +
  "道具は読み取り(Read・Glob・Grep)だけ使えます。静止画は Read で見られます。";

export const findClaudeBin = (): string => {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  for (const folder of (process.env.PATH ?? "").split(path.delimiter)) {
    const candidate = path.join(folder, "claude");
    if (folder && existsSync(candidate)) return candidate;
  }
  const extensions = path.join(os.homedir(), ".vscode", "extensions");
  const found = existsSync(extensions)
    ? readdirSync(extensions)
        .filter((name) => name.startsWith("anthropic.claude-code-"))
        .map((name) => path.join(extensions, name, "resources", "native-binary", "claude"))
        .filter((file) => existsSync(file))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    : [];
  if (found[0]) return found[0];
  throw new Error("claude が見つかりません。CLAUDE_BIN で場所を教えてください。");
};

/** 本物の claude -p を呼ぶ */
export const claudeCli: ClaudeRunner = ({ prompt, jsonSchema, cwd, systemPrompt, timeoutMs }) =>
  new Promise((resolve) => {
    const started = Date.now();
    const args = [
      "-p", "--output-format", "json", "--no-session-persistence",
      "--tools", "Read,Glob,Grep", "--allowedTools", "Read,Glob,Grep",
      "--append-system-prompt", systemPrompt,
      "--json-schema", JSON.stringify(jsonSchema),
    ];
    if (process.env.LOCAL_CLAUDE_MODEL) args.push("--model", process.env.LOCAL_CLAUDE_MODEL);
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    const child = spawn(findClaudeBin(), args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs ?? 20 * 60 * 1000);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => {
      clearTimeout(timer);
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      if (timedOut) {
        resolve({ ok: false, structured: undefined, text: stdout, costUsd: null, models: [], seconds, error: `時間切れ(${Math.round((timeoutMs ?? 0) / 1000)}秒)` });
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        resolve({
          ok: !parsed.is_error,
          structured: parsed.structured_output,
          text: String(parsed.result ?? ""),
          costUsd: typeof parsed.total_cost_usd === "number" ? parsed.total_cost_usd : null,
          models: parsed.modelUsage ? Object.keys(parsed.modelUsage) : [],
          seconds,
          error: parsed.is_error ? String(parsed.result ?? "").slice(0, 500) : undefined,
        });
      } catch {
        resolve({ ok: false, structured: undefined, text: stdout, costUsd: null, models: [], seconds, error: `終わり方 ${code}: ${(stderr || stdout).slice(0, 500)}` });
      }
    });
    child.stdin.end(prompt);
  });

export const runRound = async <T>(spec: RoundSpec<T>): Promise<RoundResult<T>> => {
  await mkdir(spec.workDir, { recursive: true });
  const answerFile = path.join(spec.workDir, `${spec.name}.answer.json`);
  const saved = await readFile(answerFile, "utf8").catch(() => null);
  if (saved !== null) {
    const parsed = spec.schema.safeParse(JSON.parse(saved));
    if (parsed.success) return { answer: parsed.data, problems: [], needsHuman: false, tries: 0, seconds: 0, costUsd: 0, fromSaved: true };
  }
  const runner = spec.runner ?? claudeCli;
  const jsonSchema = spec.jsonSchema ?? z.toJSONSchema(spec.schema, { target: "draft-7" });
  const maxTries = spec.maxTries ?? 2;
  let problems: string[] = [];
  let seconds = 0;
  let costUsd = 0;
  let tries = 0;
  let last: unknown = null;
  for (; tries < maxTries; ) {
    tries++;
    const prompt = problems.length
      ? `${spec.prompt}\n\n==== 前の答えは、プログラムの検査に外れました。次の所を直して、全部を答え直してください ====\n${problems.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n`
      : spec.prompt;
    const run = await runner({ prompt, jsonSchema, cwd: spec.cwd ?? spec.workDir, systemPrompt: spec.systemPrompt ?? SYSTEM_PROMPT, timeoutMs: spec.timeoutMs });
    seconds += run.seconds;
    costUsd += run.costUsd ?? 0;
    last = run.structured ?? run.text;
    await writeFile(path.join(spec.workDir, `${spec.name}.try${tries}.json`), JSON.stringify(last, null, 1));
    if (!run.ok) problems = [`claude が答えを返しませんでした: ${run.error ?? ""}`];
    else {
      const parsed = spec.schema.safeParse(run.structured);
      if (!parsed.success) problems = parsed.error.issues.slice(0, 10).map((issue) => `答えの形: ${issue.path.join(".")}: ${issue.message}`);
      else {
        problems = spec.check ? spec.check(parsed.data) : [];
        if (problems.length === 0) {
          const temp = `${answerFile}.writing`;
          await writeFile(temp, JSON.stringify(parsed.data, null, 1));
          await rename(temp, answerFile);
          await appendFile(path.join(spec.workDir, "rounds-log.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), round: spec.name, tries, seconds, costUsd, models: run.models, ok: true })}\n`);
          return { answer: parsed.data, problems: [], needsHuman: false, tries, seconds, costUsd, fromSaved: false };
        }
      }
    }
    await appendFile(path.join(spec.workDir, "rounds-log.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), round: spec.name, try: tries, seconds: run.seconds, costUsd: run.costUsd, ok: false, problems })}\n`);
  }
  await writeFile(path.join(spec.workDir, `${spec.name}.needs-human.json`), JSON.stringify({ problems, last }, null, 1));
  return { answer: null, problems, needsHuman: true, tries, seconds, costUsd, fromSaved: false };
};
