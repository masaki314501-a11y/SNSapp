import { z } from "zod";
import { stripPeriods, type NameMark, type Round1 } from "./round1";
import { realNewlines, type Round2 } from "./round2";
import { SPEAKER_CAPTION_COLORS, SPEAKER_CAPTION_EDGE, STAFF_CAPTION_COLOR } from "@/lib/editSteps/captionPalette";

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
  /** 字幕の見た目の、手本との違い(プログラムが測った数字。測れなかった時は null) */
  style: StyleDiff[] | null;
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
  // 人が見る所(2026-12-29 ピース 指示7: 必ず直す/気になれば直す に分ける。見た目の違いは kind を style にし、測った数字を what に入れる)
  forHuman: z.array(z.object({ seconds: z.number().nullable(), what: z.string(), level: z.enum(["必ず直す", "気になれば直す"]), kind: z.enum(["style", "そのほか"]) })),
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

【字幕の見た目の、手本との違い(プログラムが画面を測った数字)】
${input.style === null ? "(測れなかった)" : input.style.length === 0 ? "(違いなし)" : input.style.map((d) => `- ${d.item}: 手本 ${d.reference} / 出来た動画 ${d.generated}${d.template ? ` / 型の値 ${d.template}` : ""}`).join("\n")}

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
  - level: 必ず直す(見る人が読めない・意味を取り違える・手本と見てすぐ分かるほど違う・出してはいけない物)/ 気になれば直す(それ以外)
  - kind: 字幕・タイトル・枠の色や形(字の色・縁・影・板・行の数・大きさ)の違いは style。上の「字幕の見た目の違い」は1つずつ style で書き、what に測った数字(手本と出来た動画の値)をそのまま入れる
  - ふつうの字幕(板の上の字でない字幕)の字の色・縁の色は、話す人ごとに決まる(水色・緑・ピンク・オレンジ・黒の字、縁は白。2026-12-29 の決め)。手本と色が違うことは書かない。決まりの色でない・同じ人で色が変わる時だけ書く(強調した字幕・タイトル・枠の色は今までどおり手本と比べる)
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
      else if ((fix.newText = realNewlines(fix.newText)).split("\n").filter((l) => l.trim()).length !== input.round2.title.split("\n").filter((l) => l.trim()).length) problems.push(`${where}: 行の数が今のタイトルと違います`);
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

/** 話す人ごとの字幕の色(12/15 の決め・2026-12-29 MASAKIさんの決めで字幕の色はこれに固定)。 */
const SPEAKER_FILLS = [...SPEAKER_CAPTION_COLORS.female, ...SPEAKER_CAPTION_COLORS.male, STAFF_CAPTION_COLOR];

/** 字幕の見た目の測り(scripts/local/caption_look.py の groups の先頭 = 一番多い字幕の組)。 */
export type LookGroup = { fill: string; count: number; stroke: string | null; strokePercentOfHeight: number; shadowShare: number; plateShare: number; heightPercent: number; linesAtOnce: number };
export type StyleDiff = { item: string; reference: string; generated: string; template: string | null };

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const colorGap = (a: string, b: string) => Math.max(...rgbOf(a).map((v, i) => Math.abs(v - rgbOf(b)[i])));

/**
 * 手本と出来た動画の字幕の見た目を、測った数字で比べる(2026-12-29 ピース 指示1・3)。違う物だけを返す。
 * 色は RGB のどれかが 40 より離れたら違う(再現テストの色の幅と同じ)。縁の太さは字の高さの 2% 以上、影はあり/なし(行の 2割で分ける)、
 * 行の数は真ん中の値、字の高さは 15% 以上の違い。
 */
export const styleDiffs = (reference: LookGroup, generated: LookGroup, template: { textColor?: string; accentColor?: string; style?: string } | null): StyleDiff[] => {
  const diffs: StyleDiff[] = [];
  const t = (v: string | undefined) => v ?? null;
  const plate = generated.plateShare >= 0.5;
  if (plate) {
    // 板の上の字幕は、板ごと手本のまま(12/15 の決め)なので、手本と比べる
    if (colorGap(reference.fill, generated.fill) > 40) diffs.push({ item: "字の色", reference: reference.fill, generated: generated.fill, template: t(template?.textColor) });
    if (!reference.stroke !== !generated.stroke) diffs.push({ item: "縁の有無", reference: reference.stroke ? "あり" : "なし", generated: generated.stroke ? "あり" : "なし", template: t(template?.style) });
    else if (reference.stroke && generated.stroke && colorGap(reference.stroke, generated.stroke) > 40)
      diffs.push({ item: "縁の色", reference: reference.stroke, generated: generated.stroke, template: t(template?.accentColor) });
  } else {
    // 2026-12-29 MASAKIさんの決め: 字幕の色は話す人ごとの色固定(縁は白)。手本の色とは比べず、決まった色かを確かめる
    if (!SPEAKER_FILLS.some((color) => colorGap(color, generated.fill) <= 40))
      diffs.push({ item: "字の色(話す人ごとの色でない)", reference: "水色・緑・ピンク・オレンジ・黒のどれか", generated: generated.fill, template: null });
    if (!generated.stroke || colorGap(generated.stroke, SPEAKER_CAPTION_EDGE) > 40)
      diffs.push({ item: "縁の色(白でない)", reference: "白", generated: generated.stroke ?? "縁なし", template: null });
  }
  if (reference.stroke && generated.stroke && Math.abs(reference.strokePercentOfHeight - generated.strokePercentOfHeight) >= 2)
    diffs.push({ item: "縁の太さ(字の高さ比)", reference: `${reference.strokePercentOfHeight}%`, generated: `${generated.strokePercentOfHeight}%`, template: null });
  if (reference.shadowShare >= 0.2 !== generated.shadowShare >= 0.2)
    diffs.push({ item: "影", reference: `${reference.shadowShare >= 0.2 ? "あり" : "なし"}(行の${Math.round(reference.shadowShare * 100)}%)`, generated: `${generated.shadowShare >= 0.2 ? "あり" : "なし"}(行の${Math.round(generated.shadowShare * 100)}%)`, template: null });
  if (reference.plateShare >= 0.5 !== generated.plateShare >= 0.5)
    diffs.push({ item: "板", reference: reference.plateShare >= 0.5 ? "あり" : "なし", generated: generated.plateShare >= 0.5 ? "あり" : "なし", template: t(template?.style) });
  if (Math.round(reference.linesAtOnce) !== Math.round(generated.linesAtOnce))
    diffs.push({ item: "同時に出る行の数", reference: `${reference.linesAtOnce}`, generated: `${generated.linesAtOnce}`, template: null });
  if (Math.abs(reference.heightPercent - generated.heightPercent) / reference.heightPercent >= 0.15)
    diffs.push({ item: "字の高さ(画面の高さ比)", reference: `${reference.heightPercent}%`, generated: `${generated.heightPercent}%`, template: null });
  return diffs;
};
