import { z } from "zod";
import { EMPHASIS_PROMPT, ITEM_TONE_NOTE, TEMPLATE_OBJECTS_NOTE, TITLE_DEFINITION_NOTE, type PlacedObjects } from "@/lib/editSteps/ai";
import { TEXT_STYLE_CHOICES } from "@/lib/editSteps/textStyleCatalog";
import { stripPeriods, type NameMark, type Round1 } from "./round1";

/**
 * 回2 見せ方(ローカルだけの生成。2026-12-28)。タイトル・枠の言葉と画像・強調と文字スタイルを1回で決める。
 * 指示文は、今の工程の指示文の部品(EMPHASIS_PROMPT・TEMPLATE_OBJECTS_NOTE・TITLE_DEFINITION_NOTE・ITEM_TONE_NOTE)をそのまま使う。
 * 効果音は今は回2で選ばない(工程の決まった選び方を使う)。番号は回1の表示用の字幕の番号(1から)。
 */

export type Round2Input = {
  /** 回1の表示用の字幕(番号順) */
  captions: { text: string; line: number }[];
  round1: Round1;
  template: {
    kind: string;
    titleLines: number;
    wording: string;
    hasCta: boolean;
    titleParts: string[][];
    openingTitle: boolean;
    frameCount: number;
    frameContent: string | null;
    plateCaptions: boolean;
    /** 比べるカードの型(kind=compare の時)。2027-01-01: 前はローカルの回2がランキングにしか答えず、比べる手本でカードが出なかった */
    compare?: { topicHeading: boolean; cardContent: "image" | "text" | "none"; pile: boolean; marker: boolean; stacked?: { tags: string[] } };
  };
  /** 固有名の確認の印(回1の後にプログラムが付けた物。2026-12-29 決め2) */
  nameMarks: NameMark[];
  /** 手本の枠の高さに出ていた画面の文字(上から。Apple Vision で読んだ物。枠の札の並びを合わせるため) */
  referenceFrameTexts: string[];
  /** 画像の素材集(名前と説明) */
  library: { id: string; name: string; description: string }[];
};

export const round2Schema = z.object({
  title: z.string(),
  cta: z.string(),
  frameCount: z.number().int(),
  emphasis: z.array(z.object({ caption: z.number().int(), style: z.number().int(), tone: z.enum(["positive", "negative"]), reason: z.string() })),
  baseLook: z.object({ fontFamily: z.string(), style: z.enum(["outline", "pill"]), accentColor: z.string() }),
  emphasisLook: z.object({ fontFamily: z.string(), textColor: z.string(), bandColor: z.string().nullable() }),
  lookReason: z.string(),
  frameItems: z.array(z.object({ frame: z.number().int(), caption: z.number().int(), label: z.string(), image: z.number().int().nullable() })),
  reason: z.string(),
});
export type Round2 = z.infer<typeof round2Schema>;

export const placedObjectsOf = (input: Round2Input): PlacedObjects =>
  input.template.kind === "ranking"
    ? { kind: "frames", layout: "ranking", frameCount: input.template.frameCount }
    : input.template.kind === "compare" && input.template.compare
      ? { kind: "frames", layout: "compare", frameCount: input.template.frameCount, ...input.template.compare }
      : { kind: "none" };

/** 比べるカードで、今の話題の見出しを入れる番号(template.ts の TOPIC_FRAME と同じ)。 */
const COMPARE_TOPIC_FRAME = 9;

export const round2Prompt = (input: Round2Input) => {
  const r1 = input.round1;
  const unsure = r1.lines.flatMap((line) => line.unsure.map((word) => `${word}(${line.index}番の話)`));
  const staff = new Set(r1.lines.filter((line) => r1.speakers.find((s) => s.id === line.speaker)?.who.match(/聞き手|カメラ|司会/)).map((line) => line.index));
  const staffCaptions = input.captions.flatMap((c, i) => (staff.has(c.line) ? [i + 1] : []));
  const objects = placedObjectsOf(input);
  const styles = TEXT_STYLE_CHOICES.map((style, index) => `${index + 1}: ${style.label}`).join("\n");
  return `ショート動画の見せ方(タイトル・枠・強調)を、1回でまとめて決めてください。話の言葉は、前の回で整えた物です(秒はプログラムが持っているので、番号で答えてください)。

【話の要約】${r1.summary}
【話の中の項目】${r1.items.map((item) => `${item.name}${item.rank !== null ? `(${item.rank}位)` : ""}`).join("・") || "(なし)"} / 発表の順: ${r1.order}
【自信の無い言葉】${unsure.join("、") || "(なし)"}  ※タイトル・枠の言葉・強調に使ってもよいが、使った所は人の確認が済むまで書き出しを止めます
【確認の印が付いた固有名】${input.nameMarks.map((m) => `${m.word}(${m.line}番の話・${m.reason}・候補「${m.candidate}」)`).join("、") || "(なし)"}  ※使った所は、上と同じく書き出しを止めます

==== 1. タイトルと最後の一言 ====
${TEMPLATE_OBJECTS_NOTE({ titleLines: input.template.titleLines, kind: input.template.kind as never, wording: input.template.wording, hasCta: input.template.hasCta, titleParts: input.template.titleParts as never })}
${TITLE_DEFINITION_NOTE(input.template.openingTitle)}
- title: 手本の行数(${input.template.titleLines}行)に合わせ、行は改行(\\n)で分ける。cta: 最後の一言(手本に無ければ空)
${input.template.kind === "compare" ? `- frameCount: 比べるカードの数(手本は${input.template.frameCount}枚。比べている物・組の数。2〜4)` : `- frameCount: 枠の数(手本の枠は${input.template.frameCount}個。話の項目の数に合わせる)`}

==== 2. 強調と枠 ====
${EMPHASIS_PROMPT(input.captions.map((c) => c.text), "", objects, false, input.template.plateCaptions)}
${objects.kind === "frames" && objects.layout === "ranking" ? ITEM_TONE_NOTE : ""}
${staffCaptions.length ? `【聞き手の字幕】次の番号の字幕は画面の演者ではない人が話した字幕です。強調には選ばない: ${staffCaptions.join("・")}` : ""}

【強調テロップの見た目は、ツールの文字スタイル${TEXT_STYLE_CHOICES.length}個から選びます】emphasis の style に番号で答えてください。tone はネガティブ(悪い結果・痛み・症状の悪化・不安)か、ポジティブ(それ以外)。ネガティブは【ネガティブ用】の印の付いた物から、ポジティブは印の無い物から選ぶ。【よく使う】の印の物を先に。
${styles}

${input.referenceFrameTexts.length ? `【手本の枠のあたりに出ていた画面の文字(上から順。機械で読んだので字が崩れていることがあります)】${input.referenceFrameTexts.join(" / ")}
- 手本の枠に札(順位・段階・危なさの度合いの言葉など)が並んでいる時は、その並びに合わせて、項目を入れる枠を決める(frame 1 が一番上の枠)` : ""}

==== 3. 枠に入れる画像 ====
frameItems の image に、次の素材集の番号を入れる(項目に合う物が無ければ null。同じ画像を2回使わない)。
${input.library.map((item, index) => `${index + 1}: ${item.name} — ${item.description}`).join("\n")}

答えの番号は、字幕も文字スタイルも画像も1から数えます。`;
};

export type Round2Marks = { blocked: string[]; confirm: string[] };

/** プログラムの検査。外れた所を返す。 */
/** 「\\n」の2文字を本当の改行にする。 */
export const realNewlines = (text: string): string => text.replace(/\\n/g, "\n");

export const round2Check = (input: Round2Input, answer: Round2): string[] => {
  const problems: string[] = [];
  const n = input.captions.length;
  const seen = new Set<number>();
  for (const pick of answer.emphasis) {
    if (pick.caption < 1 || pick.caption > n) problems.push(`強調の字幕番号 ${pick.caption} はありません(1〜${n})`);
    if (seen.has(pick.caption)) problems.push(`強調の字幕番号 ${pick.caption} が重なっています`);
    seen.add(pick.caption);
    if (pick.style < 1 || pick.style > TEXT_STYLE_CHOICES.length) problems.push(`文字スタイル ${pick.style} はありません(1〜${TEXT_STYLE_CHOICES.length})`);
    else {
      const negative = TEXT_STYLE_CHOICES[pick.style - 1].tone === "negative";
      if (negative !== (pick.tone === "negative")) problems.push(`字幕 ${pick.caption}: tone(${pick.tone})と文字スタイル ${pick.style} のネガティブ用の印が合いません`);
    }
  }
  // 答えの改行が「\\n」の2文字のまま来ることがある(有名人の歯の回2で2回)。本当の改行に直してから数える(保存される答えも直る)
  answer.title = realNewlines(answer.title);
  const lines = answer.title.split("\n").filter((line) => line.trim());
  if (lines.length !== input.template.titleLines) problems.push(`タイトルの行数が ${lines.length} です(手本は ${input.template.titleLines} 行)`);
  const usedImages = new Set<number>();
  for (const item of answer.frameItems) {
    if (item.caption < 1 || item.caption > n) problems.push(`枠 ${item.frame} の字幕番号 ${item.caption} はありません`);
    const topic = input.template.kind === "compare" && input.template.compare?.topicHeading && item.frame === COMPARE_TOPIC_FRAME;
    if (!topic && (item.frame < 1 || item.frame > answer.frameCount)) problems.push(`枠の番号 ${item.frame} はありません(1〜${answer.frameCount})`);
    if (item.image !== null) {
      if (item.image < 1 || item.image > input.library.length) problems.push(`枠 ${item.frame} の画像 ${item.image} は素材集にありません`);
      if (usedImages.has(item.image)) problems.push(`画像 ${item.image} を2回使っています`);
      usedImages.add(item.image);
    }
    // 枠の言葉は、話した言葉(回1の文)か、その字幕のまわりの言葉にある物だけ
    const spoken = input.round1.lines.map((line) => line.text).join("");
    // 積んだ箱の札(index 1 の物)は、話の中身の種類の言葉(「略語」「意味」など)なので、話した言葉でなくてよい(2027-01-01 看護師)
    const tag = Boolean(input.template.compare?.stacked) && item.caption === 1 && item.frame >= 1 && item.frame <= answer.frameCount;
    if (!tag && !spoken.includes(item.label)) problems.push(`枠 ${item.frame} の言葉「${item.label}」は話の中にありません(話していない言葉は入れない)`);
  }
  if (input.template.compare?.stacked)
    for (let frame = 1; frame <= answer.frameCount; frame++)
      if (!answer.frameItems.some((item) => item.frame === frame && item.caption === 1))
        problems.push(`箱 ${frame} の札がありません(箱ごとに、caption 1 で札の言葉を答える。例: 略語の話なら「略語」「意味」)`);
  return problems;
};

/** 決め4・6の印: 手本と項目の数を比べる(名前は比べない)/自信の無い言葉を題・枠・強調に使ったら書き出しを止める */
export const round2Marks = (input: Round2Input, answer: Round2): Round2Marks => {
  const blocked: string[] = [];
  const confirm: string[] = [];
  const unsure = input.round1.lines.flatMap((line) => line.unsure);
  const used = [
    ...answer.title.split("\n").map((text) => ({ where: "タイトル", text })),
    ...answer.frameItems.map((item) => ({ where: `枠${item.frame}`, text: item.label })),
    ...answer.emphasis.map((pick) => ({ where: `強調(字幕${pick.caption})`, text: input.captions[pick.caption - 1]?.text ?? "" })),
  ];
  for (const word of new Set(unsure)) for (const use of used) if (use.text.includes(word)) blocked.push(`${use.where}「${use.text}」に自信の無い言葉「${word}」`);
  for (const mark of input.nameMarks)
    for (const use of used)
      if (stripPeriods(use.text).includes(stripPeriods(mark.word))) blocked.push(`${use.where}「${use.text}」に確認の印の固有名「${mark.word}」(${mark.reason}・候補「${mark.candidate}」)`);
  if (input.template.kind === "ranking" && input.round1.items.length < input.template.frameCount)
    confirm.push(`話の項目が ${input.round1.items.length} 個で、手本の枠(${input.template.frameCount} 個)より少ない`);
  return { blocked, confirm };
};
