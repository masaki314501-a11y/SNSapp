/**
 * 回4〜6 仕上がり確認と直し(ローカルだけの生成 2026-12-29)。
 * 使い方: npx vite-node --config vitest.config.ts scripts/local/run-round4.ts -- <id> <出来た動画> <プロジェクト.json> <回の番号 4|5|6>
 * - 出来た動画と手本を2秒おきの一覧の絵にし(rounds/<id>/check/)、claude -p に見せる
 * - 直しがあれば、回2の答え(round2_final.json)と回1の字幕(round1_phrases.json)に当てる。当てる前の物は *.before_round<n>.json に残す
 * - 直しの記録: rounds/<id>/round<n>_applied.json。標準出力の最後の行に、直した数を出す(0なら作り直さない)
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { runRound } from "@/lib/local/claudeCall";
import { sourceOf } from "@/lib/local/sources";
import { applyRound4, styleDiffs, type LookGroup, round4Check, round4Prompt, round4Schema, type Round4Input } from "@/lib/local/round4";

const root = process.cwd();
const read = async (file: string) => JSON.parse(await readFile(path.isAbsolute(file) ? file : path.join(root, file), "utf8"));
const [id, video, projectFile, roundText] = process.argv.slice(2).filter((a) => a !== "--");
const round = Number(roundText);
const item = sourceOf(id);
const workDir = path.join(root, "data/local-gen/rounds", id);
const checkDir = path.join(workDir, "check");
const python = path.join(root, ".local-tools/venv/bin/python");
const sheet = (file: string, prefix: string) =>
  execFileSync(python, [path.join(root, "scripts/local/sheets.py"), file, checkDir, prefix], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((f) => path.relative(workDir, f));
const reference = existsSync(path.join(checkDir, "reference_01.png"))
  ? (await import("node:fs")).readdirSync(checkDir).filter((f) => f.startsWith("reference_")).sort().map((f) => path.join("check", f))
  : sheet(item.reference, "reference");
const generated = sheet(video, `round${round}`);
const project = await read(projectFile);
// 字幕の見た目を測る(手本は data/local-gen/look/<id>/reference.json があればそれ。無ければ型の字幕の帯で測る)
const lookDir = path.join(root, "data/local-gen/look", id);
const lookOf = (file: string, args: string[]): LookGroup | null => {
  if (!existsSync(file)) execFileSync(python, [path.join(root, "scripts/local/caption_look.py"), ...args, file], { encoding: "utf8", maxBuffer: 1 << 26 });
  const groups = JSON.parse(readFileSync(file, "utf8")).groups as LookGroup[];
  return groups.length && groups[0].count >= 10 ? groups[0] : null;
};
const templateCaption = (item.template as { caption?: { topPercent?: number; bottomPercent?: number; textColor?: string; accentColor?: string; style?: string } } | null)?.caption ?? null;
const top = Math.max(0, (templateCaption?.topPercent ?? 40) - 8);
const bottom = Math.min(100, (templateCaption?.bottomPercent ?? (templateCaption?.topPercent ?? 40) + 10) + 12);
const referenceLook = lookOf(path.join(lookDir, "reference.json"), [item.reference, String(top), String(bottom), "50", "100"]);
// 出来た動画の字幕は、プロジェクトの字幕の位置のまわりを測る(顔を避けて動くので上下は広めに。横は字幕の幅だけにして、枠の言葉を拾わない)
// 12/29: はじめは画面の 25〜85%・全幅で測っていて、要注意で枠の言葉(左の列)まで拾った
const captionY = Number(project.captionYPercent ?? 50);
const layout = (project.captionLayout ?? {}) as { xPercent?: number; maxWidthPercent?: number };
const generatedLook = lookOf(path.join(lookDir, `round${round}.json`), [
  video,
  String(Math.max(0, captionY - 10)),
  String(Math.min(100, captionY + 16)),
  String(layout.xPercent ?? 50),
  String(Math.min(100, (layout.maxWidthPercent ?? 80) + 6)),
]);
const style = referenceLook && generatedLook ? styleDiffs(referenceLook, generatedLook, templateCaption) : null;
const steps = Object.keys(project.editSteps?.results ?? {}).map(Number).sort((a, b) => a - b);
const last = project.editSteps?.results?.[steps[steps.length - 1]];
const marks = await read(`data/local-gen/rounds/${id}/round1_marks.json`);
const previous: string[] = [];
for (let n = 4; n < round; n++) {
  const file = path.join(workDir, `round${n}_applied.json`);
  if (existsSync(file)) previous.push(...(await read(file)).applied);
}
const input: Round4Input = {
  round,
  round1: await read(`data/local-gen/rounds/${id}/round1_words.answer.json`),
  round2: await read(`data/local-gen/rounds/${id}/round2_final.json`),
  phrases: await read(`data/local-gen/rounds/${id}/round1_phrases.json`),
  marks: marks.unsure,
  nameMarks: marks.names,
  checks: ((last?.checks ?? []) as { label: string; status: string; detail: string }[]).filter((c) => c.status !== "ok"),
  library: (await read("data/image-library/catalog.json")).map((c: { name: string; description: string }) => ({ name: c.name, description: c.description })),
  sheets: { reference, generated },
  previous,
  style,
};
const result = await runRound({ name: `round${round}_check`, prompt: round4Prompt(input), schema: round4Schema, check: (a) => round4Check(input, a), workDir });
let applied: string[] = [];
if (result.answer && round < 6 && result.answer.fixes.length > 0) {
  const next = applyRound4(input.round2, input.phrases, result.answer);
  applied = next.applied;
  await copyFile(path.join(workDir, "round2_final.json"), path.join(workDir, `round2_final.before_round${round}.json`));
  await copyFile(path.join(workDir, "round1_phrases.json"), path.join(workDir, `round1_phrases.before_round${round}.json`));
  await writeFile(path.join(workDir, "round2_final.json"), JSON.stringify(next.round2, null, 1));
  await writeFile(path.join(workDir, "round1_phrases.json"), JSON.stringify(next.phrases, null, 1));
}
await writeFile(path.join(workDir, `round${round}_applied.json`), JSON.stringify({ applied, style, referenceLook, generatedLook, forHuman: result.answer?.forHuman ?? [], summary: result.answer?.summary ?? "", notApplied: round >= 6 ? result.answer?.fixes ?? [] : [] }, null, 1));
console.log(JSON.stringify({ id, round, tries: result.tries, seconds: result.seconds, costUsd: result.costUsd, needsHuman: result.needsHuman, problems: result.problems.slice(0, 4), applied, forHuman: result.answer?.forHuman, summary: result.answer?.summary }));
console.log(`APPLIED ${applied.length}`);
