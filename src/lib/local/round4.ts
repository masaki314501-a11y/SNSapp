import { z } from "zod";
import { stripPeriods, type NameMark, type Round1 } from "./round1";
import type { Round2 } from "./round2";

/**
 * 回4 仕上がり確認(ローカルだけの生成。2026-12-29)。回5・回6 も同じ形で、直した後の動画をもう一度見る。
 * 見せる物: 出来た動画と手本を2秒おきに並べた一覧の絵(Claude が Read で読む)・回1の正しい言葉・今の見せ方・工程10で満たしていない項目
 * 答え: プログラムが当てられる直し(タイトル・枠の言葉・枠の画像・強調を外す・字幕の文字)と、それ以外の人が見る所
 * 確認の印(自信の無い言葉・固有名)が付いた言葉は、ここでは直さない(人の確認待ち)
 */

export type Phrase = { start: number; end: number; text: string; line: number };

export type Round4Input = {
  round: number;
  round1: Round1;
  round2: Round2;
  phrases: Phrase[];
  marks: { line: number; word: string }[];
  nameMarks: NameMark[];
  checks: { label: string; status: string; detail: string }[];
  library: { name: string; description: string }[];
  sheets: { reference: string[]; generated: string[] };
  /** 前の回で直した物(同じ直しを繰り返さないため) */
  previous: string[];
};

const TARGETS = ["タイトル", "枠の言葉", "枠の画像", "強調を外す", "字幕の文字"] as const;

export const round4Schema = z.object({
  fixes: z.array(
    z.object({
      target: z.enum(TARGETS),
      frame: z.number().int().nullable(),
      caption: z.number().int().nullable(),
      newText: z.string().nullable(),
      image: z.number().int().nullable(),
      seconds: z.number().nullable(),
      reason: z.string(),
    })
  ),
  forHuman: z.array(z.object({ seconds: z.number().nullable(), what: z.string() })),
  summary: z.string(),
});
export type Round4 = z.infer<typeof round4Schema>;

export const round4Prompt = (input: Round4Input) => {
  const r1 = input.round1;
  const r2 = input.round2;
  return `ショート動画を、手本の動画に合わせて作りました。出来上がりを確かめて、直す所を答えてください(確かめの${input.round}回目)。

【見る絵】(Read で開いてください。どちらも2秒おきの場面を4列×2行に並べた物で、左上に秒が書いてあります)
- 手本: ${input.sheets.reference.join(" ")}
- 出来た動画: ${input.sheets.generated.join(" ")}

【話の正しい言葉】(前の回で整えた物。番号は話の番号)
${r1.lines.map((line) => `${line.index}. ${line.text}`).join("\n")}
【話の要約】${r1.summary}
【話の中の項目】${r1.items.map((item) => `${item.name}${item.rank !== null ? `(${item.rank}位)` : ""}`).join("・") || "(なし)"}

【今の見せ方】
- タイトル: ${r2.title.replace(/\n/g, " / ")}
- 枠: ${r2.frameItems.map((item) => `枠${item.frame}「${item.label}」画像${item.image === null ? "なし" : `${item.image}(${input.library[item.image - 1]?.name ?? "?"})`}`).join("、") || "(なし)"}
- 強調する字幕: ${r2.emphasis.map((pick) => `字幕${pick.caption}「${input.phrases[pick.caption - 1]?.text ?? "?"}」`).join("、") || "(なし)"}
- 字幕(番号・秒・文字):
${input.phrases.map((p, i) => `  ${i + 1}. ${p.start.toFixed(1)}〜${p.end.toFixed(1)}秒「${p.text}」`).join("\n")}

【工程10の確かめで満たしていない項目】
${input.checks.map((c) => `- ${c.label}(${c.status}): ${c.detail}`).join("\n") || "(なし)"}

【人の確認待ちの言葉】(ここでは直さない。直しにも使わない)
${[...input.marks.map((m) => `${m.word}(${m.line}番の話)`), ...input.nameMarks.map((m) => `${m.word}(${m.line}番の話・固有名)`)].join("、") || "(なし)"}
${input.previous.length ? `\n【前の回で直した物】(同じ直しは繰り返さない)\n${input.previous.map((p) => `- ${p}`).join("\n")}\n` : ""}
【してほしいこと】
手本と出来た動画を見比べ、話の正しい言葉と照らして、見て分かる誤りを探してください。
- fixes: プログラムが直せる物だけ。target ごとに:
  - タイトル: newText に新しいタイトル(行は \\n で分け、今の行数のまま)。話の内容に合っていない・手本の型の言い回しに引っ張られて意味が通らない時
  - 枠の言葉: frame と newText(話の中の言葉のまま)。枠に入る項目の順が手本の並びと違う時は、入れ替える枠ごとに書く
  - 枠の画像: frame と image(下の素材集の番号。合う物が無ければ null で画像なし)
  - 強調を外す: caption(字幕の番号)。強調に向かない字幕が強調されている時
  - 字幕の文字: caption と newText。話の正しい言葉と違う字・抜けがある時だけ(言い回しの好みでは直さない)
  - seconds は気づいた場面の秒(分かれば)、reason は理由
- forHuman: 上の5つでは直せない物(顔の寄り・字幕の位置・色・効果音・切り方など)。人が見る所として書く
- 直す所が無ければ fixes は空。細かい好みでは直さない
- summary: 確かめた結果の要約(2文以内)

【枠の画像の素材集】
${input.library.map((item, index) => `${index + 1}: ${item.name} — ${item.description}`).join("\n")}`;
};

/** プログラムの検査。 */
export const round4Check = (input: Round4Input, answer: Round4): string[] => {
  const problems: string[] = [];
  const spoken = stripPeriods(input.round1.lines.map((line) => line.text).join(""));
  const held = [...input.marks.map((m) => m.word), ...input.nameMarks.map((m) => m.word)];
  for (const fix of answer.fixes) {
    const where = `${fix.target}${fix.frame !== null ? ` 枠${fix.frame}` : ""}${fix.caption !== null ? ` 字幕${fix.caption}` : ""}`;
    if (fix.target === "タイトル") {
      if (!fix.newText?.trim()) problems.push(`${where}: newText がありません`);
      else if (fix.newText.split("\n").filter((l) => l.trim()).length !== input.round2.title.split("\n").filter((l) => l.trim()).length) problems.push(`${where}: 行の数が今のタイトルと違います`);
    }
    if (fix.target === "枠の言葉" || fix.target === "枠の画像") {
      if (fix.frame === null || !input.round2.frameItems.some((item) => item.frame === fix.frame)) problems.push(`${where}: その枠はありません`);
    }
    if (fix.target === "枠の言葉") {
      if (!fix.newText?.trim()) problems.push(`${where}: newText がありません`);
      else if (!spoken.includes(stripPeriods(fix.newText))) problems.push(`${where}: 「${fix.newText}」は話の中にありません(話していない言葉は入れない)`);
    }
    if (fix.target === "枠の画像" && fix.image !== null && (fix.image < 1 || fix.image > input.library.length)) problems.push(`${where}: 画像 ${fix.image} は素材集にありません`);
    if (fix.target === "強調を外す" && (fix.caption === null || !input.round2.emphasis.some((pick) => pick.caption === fix.caption))) problems.push(`${where}: その字幕は強調されていません`);
    if (fix.target === "字幕の文字") {
      const phrase = fix.caption === null ? undefined : input.phrases[fix.caption - 1];
      if (!phrase) problems.push(`${where}: その字幕はありません`);
      else if (!fix.newText?.trim()) problems.push(`${where}: newText がありません`);
      else {
        if ([...fix.newText].length > Math.max(...input.phrases.map((p) => [...p.text].length))) problems.push(`${where}: 「${fix.newText}」は今の字幕のいちばん長い物より長いです`);
        for (const word of held) if (phrase.text.includes(word) || fix.newText.includes(word)) problems.push(`${where}: 人の確認待ちの言葉「${word}」を含む字幕は直しません`);
      }
    }
    for (const word of held) if (fix.target !== "字幕の文字" && fix.newText?.includes(word)) problems.push(`${where}: 人の確認待ちの言葉「${word}」は使いません`);
  }
  return problems;
};

/** 直しを回の答えに当てる。当てた直しの文を返す。字幕の秒は変えない。 */
export const applyRound4 = (round2: Round2, phrases: Phrase[], answer: Round4) => {
  const next2: Round2 = structuredClone(round2);
  const nextPhrases = phrases.map((p) => ({ ...p }));
  const applied: string[] = [];
  for (const fix of answer.fixes) {
    if (fix.target === "タイトル" && fix.newText) {
      applied.push(`タイトル「${next2.title.replace(/\n/g, " / ")}」→「${fix.newText.replace(/\n/g, " / ")}」`);
      next2.title = fix.newText;
    }
    const item = next2.frameItems.find((i) => i.frame === fix.frame);
    if (fix.target === "枠の言葉" && item && fix.newText) {
      applied.push(`枠${item.frame}の言葉「${item.label}」→「${fix.newText}」`);
      item.label = fix.newText;
      // 別の枠の言葉と入れ替えた時は、その枠の画像も一緒に動かす(画像を直す答えが別にあれば、そちらが後で当たる)
      const swapped = round2.frameItems.find((other) => other.frame !== item.frame && other.label === fix.newText);
      if (swapped && !answer.fixes.some((f) => f.target === "枠の画像" && f.frame === item.frame)) item.image = swapped.image;
      // 枠に入れる字幕の番号も、その言葉がある字幕に合わせる
      const at = nextPhrases.findIndex((p) => stripPeriods(p.text).includes(stripPeriods(fix.newText!)));
      if (at >= 0) item.caption = at + 1;
    }
    if (fix.target === "枠の画像" && item) {
      applied.push(`枠${item.frame}の画像 ${item.image ?? "なし"}→${fix.image ?? "なし"}`);
      item.image = fix.image;
    }
    if (fix.target === "強調を外す" && fix.caption !== null) {
      applied.push(`強調を外す 字幕${fix.caption}「${nextPhrases[fix.caption - 1]?.text}」`);
      next2.emphasis = next2.emphasis.filter((pick) => pick.caption !== fix.caption);
    }
    if (fix.target === "字幕の文字" && fix.caption !== null && fix.newText && nextPhrases[fix.caption - 1]) {
      applied.push(`字幕${fix.caption}「${nextPhrases[fix.caption - 1].text}」→「${fix.newText}」`);
      nextPhrases[fix.caption - 1].text = fix.newText;
    }
  }
  return { round2: next2, phrases: nextPhrases, applied };
};
