/**
 * 回2(見せ方)を、比べる元の素材で流す(2026-12-28 ローカルだけの生成 手順5)。
 * 使い方: npx vite-node --config vitest.config.ts scripts/local/run-round2.ts -- <id> [...]
 * 答え: data/local-gen/rounds/<id>/round2_look.answer.json と round2_marks.json(書き出しを止める印・確認の印)
 * 題と項目名の枠だけ、読みが固有名の一覧の名前と同じで表記が違う所を、一覧の表記に直す(2026-12-29 決め3)。
 *   直した物は round2_final.json(工程にはこちらを渡す)、直した記録は round2_names.json。ふつうの字幕・強調の字幕は変えない
 */
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { runRound } from "@/lib/local/claudeCall";
import { sourceOf } from "@/lib/local/sources";
import { pilesPictures } from "@/lib/editSteps/template";
import { round2Check, round2Marks, round2Prompt, round2Schema, type Round2Input } from "@/lib/local/round2";

const root = process.cwd();
const read = async (file: string) => JSON.parse(await readFile(path.join(root, file), "utf8"));

for (const id of process.argv.slice(2).filter((a) => a !== "--")) {
  // 型: 比べる元はその時の保存の型、アプリから入れた素材はアプリが使った型(sources.ts)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const template = sourceOf(id).template as any;
  if (!template) throw new Error(`型がありません(${id})`);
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
      // 比べるカードの型(2027-01-01): カードの数は積んだ箱ならその数、左右のカードなら手本の枚数(無ければ2)
      ...(template.kind === "compare" && template.compare
        ? {
            frameCount: template.compare.boxes?.length || template.compare.cards?.length || 2,
            compare: {
              topicHeading: Boolean(template.compare.topic),
              cardContent: template.compare.content ?? "text",
              pile: pilesPictures(template.compare),
              marker: Boolean(template.compare.marker),
              ...(template.compare.boxes?.length ? { stacked: { tags: template.compare.tagWords ?? [] } } : {}),
            },
          }
        : {}),
    },
    nameMarks: (await read(`data/local-gen/rounds/${id}/round1_marks.json`)).names,
    referenceFrameTexts: template.frames
      ? ((await read(`data/local-gen/glossary/${id}.json`)).screenTexts as { text: string; count: number; y: number }[])
          .filter((t) => t.count >= 3 && t.y >= template.frames.topPercent - 3 && t.y <= template.frames.bottomPercent && /[ぁ-んァ-ヶ一-龠]/.test(t.text))
          .sort((a, b) => a.y - b.y)
          .map((t) => t.text)
      : [],
    library: catalog.map((c) => ({ id: c.id, name: c.name, description: c.description })),
  };
  const workDir = path.join(root, "data/local-gen/rounds", id);
  const result = await runRound({ name: "round2_look", prompt: round2Prompt(input), schema: round2Schema, check: (a) => round2Check(input, a), workDir });
  let marks = null;
  let fixes: unknown[] = [];
  if (result.answer) {
    const answer = result.answer;
    const names = (await read(`data/local-gen/proper-nouns/${id}.json`)).names;
    const titleLines = answer.title.split("\n");
    const texts = [...titleLines, ...answer.frameItems.map((item) => item.label)];
    const python = path.join(root, ".local-tools/venv/bin/python");
    const run = spawnSync(python, [path.join(root, "scripts/local/proper_nouns.py"), "fix"], { input: JSON.stringify({ texts, names }), encoding: "utf8" });
    if (run.status !== 0) throw new Error(run.stderr);
    const fixed = JSON.parse(run.stdout) as { texts: string[]; fixes: { index: number; from: string; to: string; source: string }[] };
    fixes = fixed.fixes.map((f) => ({ where: f.index < titleLines.length ? "タイトル" : `枠${answer.frameItems[f.index - titleLines.length].frame}`, from: f.from, to: f.to, source: f.source }));
    const final = {
      ...answer,
      title: fixed.texts.slice(0, titleLines.length).join("\n"),
      frameItems: answer.frameItems.map((item, i) => ({ ...item, label: fixed.texts[titleLines.length + i] })),
    };
    await writeFile(path.join(workDir, "round2_final.json"), JSON.stringify(final, null, 1));
    await writeFile(path.join(workDir, "round2_names.json"), JSON.stringify({ 直した: fixes }, null, 1));
    marks = round2Marks(input, final);
    await writeFile(path.join(workDir, "round2_marks.json"), JSON.stringify(marks, null, 1));
  }
  console.log(JSON.stringify({ id, fixes, referenceFrameTexts: input.referenceFrameTexts, tries: result.tries, seconds: result.seconds, costUsd: result.costUsd, needsHuman: result.needsHuman, problems: result.problems.slice(0, 4), marks, fromSaved: result.fromSaved }));
}
