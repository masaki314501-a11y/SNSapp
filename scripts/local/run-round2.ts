/**
 * 回2(見せ方)を、比べる元の素材で流す(2026-12-28 ローカルだけの生成 手順5)。
 * 使い方: npx vite-node --config vitest.config.ts scripts/local/run-round2.ts -- <id> [...]
 * 答え: data/local-gen/rounds/<id>/round2_look.answer.json と round2_marks.json(書き出しを止める印・確認の印)
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runRound } from "@/lib/local/claudeCall";
import { round2Check, round2Marks, round2Prompt, round2Schema, type Round2Input } from "@/lib/local/round2";

const root = process.cwd();
const read = async (file: string) => JSON.parse(await readFile(path.join(root, file), "utf8"));

for (const id of process.argv.slice(2).filter((a) => a !== "--")) {
  const item = (await read("data/local-gen/baseline.json")).items.find((i: { id: string }) => i.id === id);
  const project = await read(item.project);
  const referenceId = path.basename(project.styleReferences?.[0]?.path ?? "", ".mp4");
  const dir = "data/reference-templates/sns-exact-copy-templates";
  const files = (await readdir(path.join(root, dir))).filter((f) => f.includes(referenceId)).sort();
  const template = await read(path.join(dir, files[files.length - 1]));
  const round1 = await read(`data/local-gen/rounds/${id}/round1_words.answer.json`);
  const phrases = (await read(`data/local-gen/rounds/${id}/round1_phrases.json`)) as { text: string; line: number }[];
  const catalog = (await read("data/image-library/catalog.json")) as { id: string; name: string; description: string }[];
  const input: Round2Input = {
    captions: phrases.map((p) => ({ text: p.text, line: p.line })),
    round1,
    template: {
      kind: template.kind,
      titleLines: template.title.lineCount,
      wording: template.title.wording ?? "",
      hasCta: Boolean(template.cta),
      titleParts: (template.title.lines ?? []).map((line: { parts?: { role: string }[] }) => (line.parts ?? []).map((part) => part.role)),
      openingTitle: Boolean(template.title.intro),
      frameCount: template.frames?.defaultCount ?? 0,
      frameContent: template.frames?.content ?? null,
      plateCaptions: template.caption?.style === "pill" && Boolean(template.caption?.box),
    },
    library: catalog.map((c) => ({ id: c.id, name: c.name, description: c.description })),
  };
  const workDir = path.join(root, "data/local-gen/rounds", id);
  const result = await runRound({ name: "round2_look", prompt: round2Prompt(input), schema: round2Schema, check: (a) => round2Check(input, a), workDir });
  const marks = result.answer ? round2Marks(input, result.answer) : null;
  if (marks) await writeFile(path.join(workDir, "round2_marks.json"), JSON.stringify(marks, null, 1));
  console.log(JSON.stringify({ id, tries: result.tries, seconds: result.seconds, costUsd: result.costUsd, needsHuman: result.needsHuman, problems: result.problems.slice(0, 4), marks, fromSaved: result.fromSaved }));
}
