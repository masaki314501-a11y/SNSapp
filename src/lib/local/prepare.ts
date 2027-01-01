import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { localReady } from "./localMode";

/**
 * ローカルだけの生成 手順9(2026-12-29): アプリに素材と手本を入れて工程を始めた時に、ローカルの準備が無ければ先に作る。
 *   書き起こし(Whisper 設定A・B)→ カルテ(音量・無音・顔・静止画)→ 言葉の一覧(手本の画面の文字)→ 固有名の一覧 → 聞き直し → 回1 → 回2
 * - 素材の名前(アップロードした動画のファイル名 = 中身のハッシュ)を、そのまま準備の名前にする
 * - 素材・手本・アプリが使う型を data/local-gen/sources/<名前>.json に書く(準備の道具はここから引く)
 * - 同じ素材の準備は同時に1つだけ(2つ目は1つ目の終わりを待つ)
 * - 全部、無料の道具と claude -p だけ。Gemini は使わない
 */
const ROOT = process.cwd();
const LOCAL_DIR = path.join(ROOT, "data", "local-gen");
const PYTHON = path.join(ROOT, ".local-tools", "venv", "bin", "python");

const run = (command: string, args: string[], label: string) =>
  new Promise<void>((resolve, reject) => {
    const started = Date.now();
    const child = spawn(command, args, { cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let tail = "";
    child.stdout.on("data", (chunk) => (tail = (tail + chunk).slice(-2000)));
    child.stderr.on("data", (chunk) => (tail = (tail + chunk).slice(-2000)));
    child.on("error", reject);
    child.on("close", (code) => {
      console.info(`[ローカルの準備] ${label}: ${((Date.now() - started) / 1000).toFixed(1)}秒${code === 0 ? "" : ` 失敗(${code})`}`);
      if (code === 0) resolve();
      else reject(new Error(`ローカルの準備「${label}」に失敗しました: ${tail.slice(-400)}`));
    });
  });

const preparing = new Map<string, Promise<void>>();

export const ensureLocalPrepared = (input: { material: string; reference: string; template: unknown }): Promise<void> => {
  const missing = localReady(input.material);
  if (missing.length === 0) return Promise.resolve();
  const id = path.parse(input.material).name;
  const running = preparing.get(id);
  if (running) return running;
  const task = (async () => {
    const indexFile = path.join(LOCAL_DIR, "index.json");
    const index = JSON.parse(readFileSync(indexFile, "utf8")) as Record<string, string>;
    // 比べる元の素材(index.json にある物)は、準備の名前をそのまま使う
    const name = index[id] ?? id;
    if (!index[id]) writeFileSync(indexFile, JSON.stringify({ ...index, [id]: id }, null, 1));
    mkdirSync(path.join(LOCAL_DIR, "sources"), { recursive: true });
    const sourceFile = path.join(LOCAL_DIR, "sources", `${name}.json`);
    // 比べる元の素材は baseline.json から引くので書かない
    // 2027-01-01: 手本(型)が前の準備と変わった時は、回2(見せ方)を作り直す(前の型の出し方のまま枠が作られていた)。前の答えは消さずによける
    if (existsSync(sourceFile)) {
      const before = JSON.parse(readFileSync(sourceFile, "utf8")) as { reference?: string };
      const roundsDir = path.join(LOCAL_DIR, "rounds", name);
      if (before.reference && before.reference !== input.reference && existsSync(roundsDir)) {
        const aside = path.join(roundsDir, `_前の手本_${path.basename(before.reference, path.extname(before.reference))}`);
        mkdirSync(aside, { recursive: true });
        for (const file of readdirSync(roundsDir)) if (file.startsWith("round2_")) renameSync(path.join(roundsDir, file), path.join(aside, file));
      }
    }
    if (!index[id] || index[id] === id)
      writeFileSync(sourceFile, JSON.stringify({ id: name, material: input.material, reference: input.reference, template: input.template, note: "アプリから入れた素材(ローカルだけの生成の準備)" }, null, 1));
    const transcript = (setting: string) => path.join(LOCAL_DIR, "transcripts", `${name}_${setting}.json`);
    const steps: [string, string, string[]][] = [
      ["書き起こし(設定A)", PYTHON, ["scripts/local/transcribe.py", input.material, transcript("A"), "A"]],
      ["書き起こし(設定B)", PYTHON, ["scripts/local/transcribe.py", input.material, transcript("B"), "B"]],
      ["カルテ", PYTHON, ["scripts/local/karte_media.py", input.material, path.join(LOCAL_DIR, "karte", name)]],
      ["言葉の一覧", PYTHON, ["scripts/local/glossary.py", name]],
      ["固有名の一覧", PYTHON, ["scripts/local/proper_nouns.py", "build", name]],
      ["聞き直し", PYTHON, ["scripts/local/relisten.py", name]],
    ];
    const outputs = [transcript("A"), transcript("B"), path.join(LOCAL_DIR, "karte", name, "media.json"), path.join(LOCAL_DIR, "glossary", `${name}.json`), path.join(LOCAL_DIR, "proper-nouns", `${name}.json`), transcript("D")];
    for (const [k, [label, command, args]] of steps.entries()) if (!existsSync(outputs[k])) await run(command, args, label);
    const viteNode = path.join(ROOT, "node_modules", ".bin", "vite-node");
    if (!existsSync(path.join(LOCAL_DIR, "rounds", name, "round1_words.answer.json")) || !existsSync(path.join(LOCAL_DIR, "rounds", name, "round1_phrases.json")))
      await run(viteNode, ["--config", "vitest.config.ts", "scripts/local/run-round1.ts", "--", name], "回1(claude -p)");
    if (!existsSync(path.join(LOCAL_DIR, "rounds", name, "round2_final.json")))
      await run(viteNode, ["--config", "vitest.config.ts", "scripts/local/run-round2.ts", "--", name], "回2(claude -p)");
    const left = localReady(input.material);
    if (left.length > 0) throw new Error(`ローカルの準備が終わりませんでした(足りない物: ${left.join("・")})。回の答えが検査に通らなかった時は data/local-gen/rounds/${name}/ の needs-human を見てください`);
  })();
  preparing.set(id, task);
  void task.catch(() => undefined).then(() => preparing.delete(id));
  return task;
};
