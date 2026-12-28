/**
 * 回1(言葉を整える)を、比べる元の素材で流す(2026-12-28 ローカルだけの生成 手順5)。
 * 使い方: npx vite-node --config vitest.config.ts scripts/local/run-round1.ts -- <id> [<id> ...]
 * 答え: data/local-gen/rounds/<id>/round1_words.answer.json(済んでいれば呼ばない)
 * 字幕1つの文字数の上限は、今のアプリ(route.ts 工程9)と同じ計算。型は、今は保存してある型(手順8でローカルの型に替える)
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { CAPTION_FONT_SIZE_SCALE } from "@video/shared/schema";
import { runRound } from "@/lib/local/claudeCall";
import { captionPhrases, nameMarks, round1Check, round1Prompt, round1Schema, type Round1Karte } from "@/lib/local/round1";

const root = process.cwd();
const read = async (file: string) => JSON.parse(await readFile(path.join(root, file), "utf8"));
const PLAIN_CAPTION_WIDTH_PX = 1080 - 140 * 2;
const CLIP_CAPTION_MAX_CHARS = 18;

const templateFor = async (referenceId: string) => {
  const dir = "data/reference-templates/sns-exact-copy-templates";
  const files = (await readdir(path.join(root, dir))).filter((f) => f.includes(referenceId)).sort();
  return files.length ? await read(path.join(dir, files[files.length - 1])) : null;
};

for (const id of process.argv.slice(2).filter((a) => a !== "--")) {
  const item = (await read("data/local-gen/baseline.json")).items.find((i: { id: string }) => i.id === id);
  const project = await read(item.project);
  const referenceId = path.basename(project.styleReferences?.[0]?.path ?? "", ".mp4");
  const template = await templateFor(referenceId);
  const scale = (CAPTION_FONT_SIZE_SCALE as Record<string, number>)[template?.caption?.fontSize ?? "medium"] ?? 1;
  const width = template?.caption?.maxWidthPercent ? (template.caption.maxWidthPercent / 100) * 1080 : PLAIN_CAPTION_WIDTH_PX;
  const maxChars = Math.max(6, Math.min(CLIP_CAPTION_MAX_CHARS, Math.floor(width / (48 * scale))));
  const media = await read(`data/local-gen/karte/${id}/media.json`);
  const glossary = await read(`data/local-gen/glossary/${id}.json`);
  const karte: Round1Karte = {
    A: (await read(`data/local-gen/transcripts/${id}_A.json`)).segments,
    B: (await read(`data/local-gen/transcripts/${id}_B.json`)).segments,
    D: (await read(`data/local-gen/transcripts/${id}_D.json`)).targets,
    glossary: { title: glossary.title, fromReference: glossary.fromReference, dental: glossary.dental },
    names: (await read(`data/local-gen/proper-nouns/${id}.json`)).names.map((n: { official: string; source: string }) => ({ official: n.official, source: n.source })),
    faces: media.faces.length,
    maxChars,
  };
  const workDir = path.join(root, "data/local-gen/rounds", id);
  const result = await runRound({ name: "round1_words", prompt: round1Prompt(karte), schema: round1Schema, check: (a) => round1Check(karte, a), workDir });
  let marks = null;
  if (result.answer) {
    await writeFile(path.join(workDir, "round1_phrases.json"), JSON.stringify(captionPhrases(karte, result.answer), null, 1));
    // 確認の印(ふつうの字幕の印では書き出しを止めない。題・項目名・強調に使う物は回2で止める印にする)
    marks = {
      unsure: result.answer.lines.flatMap((line) => line.unsure.map((word) => ({ line: line.index, word, note: line.note }))),
      names: nameMarks(karte, result.answer),
    };
    await writeFile(path.join(workDir, "round1_marks.json"), JSON.stringify(marks, null, 1));
  }
  console.log(JSON.stringify({ id, properNouns: result.answer?.properNouns.map((n) => `${n.word}${n.listed ? "(一覧)" : ""}`), nameMarks: marks?.names.map((m) => `${m.line}:${m.word}→${m.candidate}(${m.reason})`), template: Boolean(template), maxChars, tries: result.tries, seconds: result.seconds, costUsd: result.costUsd, needsHuman: result.needsHuman, problems: result.problems.slice(0, 5), fromSaved: result.fromSaved }));
}
