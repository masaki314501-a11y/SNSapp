import { z } from "zod";
import {
  bgmSchema,
  ctaSchema,
  hookSchema,
  mediaItemBaseSchema,
  imageOverlaySchema,
  sfxClipSchema,
  shapeOverlaySchema,
  textOverlaySchema,
  themeSchema,
  videoFramingSchema,
} from "../../shared/schema";

// 動画全体の音声を文字起こしして字幕化するため、発話の区切りの数だけクリップができる。
// 上限は暴走防止のための目安であり、マーケティング用テンプレートのような固定枠ではない。
// 編集の精度を優先し、自動編集が細かく切っても足りるよう実質無制限の大きさにしている。
export const MIN_CLIPS = 1;
// 12/24: 字幕を1行にして字幕の数が増え、120個では書き出しで止まったので300個にした。
export const MAX_CLIPS = 300;

// 効果音(SE)とAIナレーションの合計の上限。暴走防止の目安で、全クリップにナレーション+効果音を
// 複数付けても届かない大きさにしている(以前の30件では自動編集の途中で打ち切られていた)。
export const MAX_SFX_CLIPS = 400;

export const clipSchema = mediaItemBaseSchema;

export const standardVideoSchema = z.object({
  hook: hookSchema.optional(),
  clips: z
    .array(clipSchema)
    .min(MIN_CLIPS)
    .max(MAX_CLIPS)
    .describe("動画全体を音声の区切りごとに分割したクリップ"),
  cta: ctaSchema.optional(),
  theme: themeSchema,
  sfx: z.array(sfxClipSchema).max(MAX_SFX_CLIPS).default([]).describe("効果音(SE)"),
  bgm: bgmSchema.optional().describe("背景音楽(全体に1つ、ループ再生)"),
  // 参考投稿によくある「動画の上部にずっと出ているタイトル」など、カットをまたいで表示する文字。
  // startOffsetSeconds/durationInSecondsは動画全体の先頭からの秒数。
  // AIが描いた図(工程8・10)は、図の中の文字・部品を1つずつ置くので、数を多めに取る(以前の24個では図の文字で超えた)
  globalOverlays: z.array(textOverlaySchema).max(80).optional().describe("動画全体に重ねる文字(タイトル・図の文字等)"),
  globalImages: z.array(imageOverlaySchema).max(40).optional().describe("動画全体に重ねる画像(ロゴ・図等)"),
  globalShapes: z.array(shapeOverlaySchema).max(24).optional().describe("動画全体に重ねる図形(ランキングの枠等)"),
  // オブジェクト(札・枠・カード・絵・外側の線のあるタイトル)にも、通常テロップと同じ影を一番後ろに付けるか(2026-12-09 パターン2。src/lib/objectShadow.ts)
  objectShadow: z.boolean().optional(),
  framing: videoFramingSchema.optional().describe("動画全体の画角(全クリップの映像の寄せ方)"),
  /**
   * 元の動画で話している区間(元の動画の秒数)。字幕を話に合わせて見せるのに使う(src/lib/audio/speechActivity.ts)。
   * クリップごとではなく元の動画全体で持つので、編集画面でクリップを切り直しても使える。
   */
  speechSpans: z.array(z.tuple([z.number(), z.number()])).max(20000).optional(),
});

export type ClipProps = z.infer<typeof clipSchema>;
export type StandardVideoProps = z.infer<typeof standardVideoSchema>;
