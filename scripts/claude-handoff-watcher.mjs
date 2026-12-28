#!/usr/bin/env node
/**
 * 見張り役(2026-12-28 MASAKIさんの指示・ピース経由)。
 * CLAUDE_HANDOFF_DIR のフォルダーを見張り、src/lib/editSteps/claudeHandoff.ts が書いた頼む物
 * (<番号>_<label>_request.json)が出たら、Claude Code を画面なし(claude -p)で呼んで答えを作り、
 * <番号>_<label>_answer.json を書く。受け渡しの約束は claudeHandoff.ts に合わせている:
 *   - 答えの形が崩れていた時、アプリは答えを _bad<k>.json に移して理由を _error<k>.txt に書き、待ち直す(3回まで)。
 *     見張り役は _answer.json が無くなったのを見て、理由を添えてもう一度答える。
 *   - アプリの待つ上限は35分。それより古い頼む物には答えない。
 *
 * 使い方(窓やターミナルは出さない。裏で動く):
 *   CLAUDE_HANDOFF_DIR=<フォルダー> node scripts/claude-handoff-watcher.mjs start   … 裏で起動(<フォルダー>/watcher.pid・watcher.log)
 *   CLAUDE_HANDOFF_DIR=<フォルダー> node scripts/claude-handoff-watcher.mjs stop    … 止める
 *   CLAUDE_HANDOFF_DIR=<フォルダー> node scripts/claude-handoff-watcher.mjs status  … 動いているか
 *   CLAUDE_HANDOFF_DIR=<フォルダー> node scripts/claude-handoff-watcher.mjs run     … その場で動かす(start が中で使う)
 * 任意の環境変数:
 *   CLAUDE_BIN … claude の場所(無ければ PATH の claude、それも無ければ VS Code 拡張に入っている claude の一番新しい物)
 *   CLAUDE_HANDOFF_MODEL … claude -p に渡す --model(無ければ claude の既定)
 */
import { spawn } from "node:child_process";
import { existsSync, openSync, readdirSync, statSync } from "node:fs";
import { appendFile, readFile, rename, writeFile, readdir, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const POLL_MS = 2_000;
const APP_WAIT_MS = 35 * 60 * 1000; // claudeHandoff.ts の WAIT_MS と同じ
const MAX_BAD = 3; // claudeHandoff.ts の MAX_BAD と同じ
const CLAUDE_TIMEOUT_MS = 20 * 60 * 1000;
const RETRY_AFTER_FAIL_MS = 30_000;

const dir = process.env.CLAUDE_HANDOFF_DIR;
const command = process.argv[2] ?? "run";

const now = () => new Date().toISOString();
const log = (...args) => console.log(now(), ...args);

const findClaude = () => {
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

/** Gemini の答えの形(type が大文字・nullable・format:"enum")を、claude -p --json-schema が読む JSON Schema に直す。 */
export const toJsonSchema = (schema) => {
  if (Array.isArray(schema)) return schema.map(toJsonSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "nullable" || key === "propertyOrdering") continue;
    if (key === "format" && value === "enum") continue;
    if (key === "type" && typeof value === "string") out.type = value.toLowerCase();
    else if (key === "properties") out.properties = Object.fromEntries(Object.entries(value).map(([name, child]) => [name, toJsonSchema(child)]));
    else out[key] = toJsonSchema(value);
  }
  if (schema.nullable === true && typeof out.type === "string") {
    out.type = [out.type, "null"];
    if (Array.isArray(out.enum)) out.enum = [...out.enum, null];
  }
  return out;
};

const SYSTEM_PROMPT =
  "あなたは動画編集アプリの中の1つの AI 呼び出しの代わりに答えます。届いた指示文に、指示文の決まりどおりに答えてください。" +
  "道具は使えません。答えは、渡された答えの形(JSON Schema)に合う JSON だけにしてください。番号は指示文の決まり(1から数える等)に従ってください。";

const runClaude = (claudeBin, prompt, jsonSchema) =>
  new Promise((resolve) => {
    const args = ["-p", "--output-format", "json", "--tools", "", "--no-session-persistence", "--system-prompt", SYSTEM_PROMPT, "--json-schema", JSON.stringify(jsonSchema)];
    if (process.env.CLAUDE_HANDOFF_MODEL) args.push("--model", process.env.CLAUDE_HANDOFF_MODEL);
    // 作業場所は頼む物のフォルダー(SNSapp の CLAUDE.md などを読ませない)
    const child = spawn(claudeBin, args, { cwd: dir, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), CLAUDE_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(prompt);
  });

const working = new Set();
const gaveUp = new Set();

const handle = async (claudeBin, base) => {
  const request = JSON.parse(await readFile(`${base}_request.json`, "utf8"));
  const promptText = await readFile(`${base}_request.txt`, "utf8");
  const files = await readdir(dir);
  const name = path.basename(base);
  const bad = files.filter((file) => file.startsWith(`${name}_bad`) && file.endsWith(".json")).length;
  const errors = [];
  for (let k = 1; k <= bad; k++) errors.push(await readFile(`${base}_error${k}.txt`, "utf8").catch(() => "(理由のファイルなし)"));
  const notText = (request.parts ?? []).filter((part) => "notText" in part).map((part) => part.notText);
  const prompt =
    promptText +
    (notText.length ? `\n\n(注: 本来は文字ではない物 ${notText.length} 個も渡されていますが、ここでは見られません: ${notText.join(" / ")})\n` : "") +
    (errors.length ? `\n\n==== 前の答えは形が崩れていました。直して答え直してください ====\n${errors.map((reason, index) => `${index + 1}回目: ${reason.trim()}`).join("\n")}\n` : "");
  const started = Date.now();
  log(`[見張り役] 答えを作ります: ${name}(崩れた回数 ${bad})`);
  const result = await runClaude(claudeBin, prompt, toJsonSchema(request.schema));
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  let parsed = null;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    parsed = null;
  }
  const entry = { at: now(), request: name, label: request.label, attempt: bad + 1, seconds, exitCode: result.code, costUsd: parsed?.total_cost_usd ?? null, models: parsed?.modelUsage ? Object.keys(parsed.modelUsage) : null, notTextParts: notText.length };
  if (!parsed || parsed.is_error) {
    await appendFile(path.join(dir, "watcher-log.jsonl"), `${JSON.stringify({ ...entry, ok: false, error: (parsed?.result ?? result.stderr ?? "").slice(0, 500) })}\n`);
    log(`[見張り役] claude が答えを返しませんでした(${seconds}秒・終了 ${result.code})。${RETRY_AFTER_FAIL_MS / 1000}秒後にもう一度: ${(result.stderr || result.stdout).slice(0, 300)}`);
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_FAIL_MS));
    return;
  }
  // 決まった形の答え(structured_output)があればそれを、無ければ文の答えをそのまま渡す(崩れていればアプリが _error に書く)
  const answer = parsed.structured_output !== undefined ? JSON.stringify(parsed.structured_output, null, 1) : String(parsed.result ?? "");
  const temp = path.join(dir, `.${name}.writing`);
  await writeFile(temp, answer);
  await rename(temp, `${base}_answer.json`); // 書きかけをアプリに読ませない
  await appendFile(path.join(dir, "watcher-log.jsonl"), `${JSON.stringify({ ...entry, ok: true, structured: parsed.structured_output !== undefined })}\n`);
  log(`[見張り役] 答えを書きました: ${name}(${seconds}秒・$${entry.costUsd})`);
};

const scan = async (claudeBin) => {
  const files = await readdir(dir).catch(() => []);
  for (const file of files) {
    if (!file.endsWith("_request.json")) continue;
    const name = file.slice(0, -"_request.json".length);
    const base = path.join(dir, name);
    if (working.has(name) || gaveUp.has(name)) continue;
    if (files.includes(`${name}_answer.json`)) continue; // 答え済み(アプリが読んで受け取ったか、まだ確かめ中)
    if (!files.includes(`${name}_request.txt`)) continue; // 書きかけ
    if (Date.now() - statSync(path.join(dir, file)).mtimeMs > APP_WAIT_MS) {
      gaveUp.add(name); // アプリはもう待っていない
      continue;
    }
    const bad = files.filter((other) => other.startsWith(`${name}_bad`) && other.endsWith(".json")).length;
    if (bad >= MAX_BAD) {
      gaveUp.add(name); // アプリが諦めた
      continue;
    }
    if (bad > 0 && !files.includes(`${name}_error${bad}.txt`)) continue; // アプリが理由を書いている途中
    working.add(name);
    handle(claudeBin, base)
      .catch((error) => log(`[見張り役] ${name}: ${error instanceof Error ? error.stack : String(error)}`))
      .finally(() => working.delete(name));
  }
};

const pidFile = () => path.join(dir, "watcher.pid");
const readPid = async () => {
  const text = await readFile(pidFile(), "utf8").catch(() => null);
  const pid = text ? Number(text.trim()) : NaN;
  if (!Number.isFinite(pid)) return null;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
};

const main = async () => {
  if (!dir) throw new Error("CLAUDE_HANDOFF_DIR を付けて動かしてください(アプリと同じフォルダー)。");
  await import("node:fs/promises").then((fs) => fs.mkdir(dir, { recursive: true }));
  if (command === "start") {
    const running = await readPid();
    if (running) return console.log(`もう動いています(pid ${running})`);
    const out = openSync(path.join(dir, "watcher.log"), "a");
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "run"], { detached: true, stdio: ["ignore", out, out], env: process.env });
    child.unref();
    await writeFile(pidFile(), `${child.pid}\n`);
    return console.log(`見張り役を裏で起動しました(pid ${child.pid})。記録: ${path.join(dir, "watcher.log")}`);
  }
  if (command === "stop") {
    const running = await readPid();
    if (!running) return console.log("動いていません");
    process.kill(running, "SIGTERM");
    await unlink(pidFile()).catch(() => {});
    return console.log(`止めました(pid ${running})`);
  }
  if (command === "status") {
    const running = await readPid();
    return console.log(running ? `動いています(pid ${running})` : "動いていません");
  }
  if (command !== "run") throw new Error(`知らない命令です: ${command}(start / stop / status / run)`);
  const claudeBin = findClaude();
  log(`[見張り役] 見張りを始めます: ${dir}(claude: ${claudeBin})`);
  process.on("SIGTERM", () => {
    log("[見張り役] 止めます");
    process.exit(0);
  });
  for (;;) {
    await scan(claudeBin).catch((error) => log(`[見張り役] ${String(error)}`));
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
