import { GoogleGenAI, type Part } from "@google/genai";
import { assertGeminiAllowed } from "@/lib/local/localMode";
import { referenceVideoPart, type StyleReferenceFile } from "@/lib/editSteps/ai";
import { z } from "zod";
import {
  CAPTION_ANIMATION_OPTIONS,
  CAPTION_FONT_FAMILY_OPTIONS,
  CAPTION_FONT_SIZE_OPTIONS,
  CAPTION_POSITION_OPTIONS,
  CAPTION_STYLE_OPTIONS,
  clipZoomSchema,
  imageOverlaySchema,
  shapeOverlaySchema,
  textOverlaySchema,
  type ImageOverlay,
  type ShapeOverlay,
  type TextOverlay,
  captionAnimationSchema,
} from "@video/shared/schema";
import { SFX_PRESETS } from "@/components/editor/audioPresets";
import { runWithGeminiRateLimit } from "./rateLimiter";
import { isRetryableApiError, toFriendlyGeminiError } from "./geminiErrors";

/**
 * 細かい修正依頼(「3つ目の強調テキストをもっと大きく」等)は、今の編集内容(文字情報)を読んで
 * 該当箇所だけ直せば足り、動画を見せる必要はない。速くて安い最新のFlashを既定にする
 * (1回あたり数千トークン程度)。
 */
const DEFAULT_MODEL = "gemini-flash-latest";
const GEMINI_TIMEOUT_MS = 120_000;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 5_000;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const hexColor = z.string().regex(HEX_COLOR);
// 受け取る字幕の出し方は、描ける全部の種類(型どおりの「cut」なども)。選ぶ一覧(CAPTION_ANIMATION_OPTIONS)だけにしていたため、
// 型で作った動画(字幕が「cut」)では「リクエスト内容が不正です」で送れなかった(2026-12-22 内藤さん)。AIに見せる候補は変えない
const captionAnimation = captionAnimationSchema.removeDefault();

/** AIに渡し、AIから受け取る編集内容。クリップ・効果音はidで元の要素と対応づける。 */
export const editableStateSchema = z.object({
  theme: z.object({
    primaryColor: hexColor,
    fontFamily: z.enum(CAPTION_FONT_FAMILY_OPTIONS.map((o) => o.value) as [string, ...string[]]),
    captionPosition: z.enum(CAPTION_POSITION_OPTIONS.map((o) => o.value) as [string, ...string[]]),
    captionStyle: z.enum(CAPTION_STYLE_OPTIONS.map((o) => o.value) as [string, ...string[]]),
    fontSize: z.enum(CAPTION_FONT_SIZE_OPTIONS.map((o) => o.value) as [string, ...string[]]),
  }),
  hook: z.object({ headline: z.string(), subline: z.string().optional() }).nullable(),
  cta: z.object({ text: z.string() }).nullable(),
  globalOverlays: z.array(z.unknown()),
  globalImages: z.array(z.unknown()),
  /** 動画全体に出す図形(ランキングの枠・比べるカード・帯・丸)。2026-12-22 内藤さん「全部の物を直させる」で足した。 */
  globalShapes: z.array(z.unknown()).optional(),
  clips: z.array(
    z.object({
      id: z.number().int(),
      startFromSeconds: z.number(),
      durationInSeconds: z.number(),
      caption: z.string(),
      captionAnimation,
      emphasisWords: z.array(z.string()).optional(),
      emphasisColor: z.string().optional(),
      zoom: z.unknown().optional(),
      overlays: z.array(z.unknown()).optional(),
      images: z.array(z.unknown()).optional(),
    })
  ),
  sfx: z.array(
    z.object({
      id: z.number().int().nullable().optional(),
      // 画面側では使わない(新しい効果音の名前はプリセットから付ける)。AIが新しく足した効果音で
      // 省略してくることがあり、必須にしていると依頼全体が失敗していた。
      label: z.string().optional(),
      presetId: z.string().nullable().optional(),
      startFromSeconds: z.number(),
      volume: z.number(),
      isNarration: z.boolean().optional(),
    })
  ),
});

export type EditableState = z.infer<typeof editableStateSchema>;

export type ReviseEditInput = {
  instruction: string;
  /** 依頼時に選択していたクリップのid(「このクリップ」と言われた時の対象)。 */
  selectedClipId: number | null;
  videoDurationInSeconds: number;
  state: EditableState;
  /** 見た目の手本の動画(2026-12-22 内藤さん「指示文と編集中のやつと手本ね」)。無い時は見せない。 */
  reference?: StyleReferenceFile | null;
};

export type ReviseEditResult = {
  /** AIが何を変えたか(日本語の箇条書き)。反映前に利用者へ見せる。 */
  changes: string[];
  state: {
    theme: EditableState["theme"];
    hook: EditableState["hook"];
    cta: EditableState["cta"];
    globalOverlays: TextOverlay[];
    globalImages: ImageOverlay[];
    globalShapes: ShapeOverlay[];
    clips: {
      id: number;
      startFromSeconds: number;
      durationInSeconds: number;
      caption: string;
      captionAnimation: string;
      emphasisWords?: string[];
      emphasisColor?: string;
      zoom?: z.infer<typeof clipZoomSchema>;
      overlays?: TextOverlay[];
      images?: ImageOverlay[];
    }[];
    sfx: { id: number | null; presetId: string | null; startFromSeconds: number; volume: number }[];
  };
};

const rawResponseSchema = z.object({
  changes: z.array(z.string()),
  state: editableStateSchema,
});

const sfxPresetHints = SFX_PRESETS.map((p) => `${p.id}(${p.label})`).join(", ");

const buildPrompt = (input: ReviseEditInput): string => `
あなたはショート動画の編集者です。以下は今の編集内容(JSON)です。利用者の修正依頼どおりに直した
編集内容を返してください。

## 修正依頼
${input.instruction}
${input.selectedClipId !== null ? `\n(利用者は今 clips の id=${input.selectedClipId} のクリップを選択しています。「この場面」「このクリップ」「ここ」はこのクリップを指します)` : ""}

## 守ること
- **依頼に関係ない部分は1文字も変えない**(数値の丸めもしない)。依頼が曖昧なら、一番自然な解釈で最小限だけ直す
- 利用者の画面では、clips(クリップ)を「場面」、overlays / globalOverlays を「画面に出す文字」(以前の名前は「強調テキスト」)、字幕を「字幕」と呼んでいる
- clips は再生順。並べ替え・削除・尺(startFromSeconds / durationInSeconds、元動画上の秒)の変更はしてよいが、
  新しいクリップは作らない(id は元のものだけを使う)。startFromSecondsは0〜${input.videoDurationInSeconds.toFixed(2)}秒、
  durationInSecondsは0.3秒以上
- 画像(images / globalImages)は位置・大きさ・傾き・角の丸み・時刻・演出だけ変えてよい。src は絶対に変えず、画像を増やさない
- 強調テキスト(overlays / globalOverlays)は文言・位置(xPercent/yPercentは0〜100、文字の中心)・大きさ(fontSizePx 20〜220)・
  色(#RRGGBB)・縁取り(strokeColor)・帯(backgroundColor)・傾き(rotationDeg -30〜30)・時刻・演出を自由に変えてよく、増やしても消してもよい
- zoom は scale(1〜2)・style(punch=一気に寄る / slow=じわじわ寄る)・focusXPercent / focusYPercent(寄る中心)。寄りを消すなら zoom を省く
- sfx の id が null のものは新しく足す効果音。presetId は次の中から: ${sfxPresetHints}
  既存の効果音(id あり)は startFromSeconds(動画全体の先頭からの秒)と volume(0〜2)だけ変えてよく、消してもよい。
  isNarration=true はAIナレーション(音声は作り直せないので、時刻・音量・削除のみ)
- 候補がある値(fontFamily / captionPosition / captionStyle / fontSize / captionAnimation / animation)は今と同じ候補の中から選ぶ
  captionAnimation の候補: ${CAPTION_ANIMATION_OPTIONS.map((o) => `${o.value}(${o.label})`).join(", ")}

## 返す形
{"changes": ["何をどう変えたか(日本語で短く、1項目1行)"], "state": { 今の編集内容と同じ形 }}
JSON以外は出力しないこと。

## 今の編集内容
${JSON.stringify(input.state)}
`.trim();

/**
 * 前からの指示文の後ろに、別の段で足す説明(2026-12-22 内藤さん「字幕だけじゃなく」「全部の物を直させる」)。
 * 前からの指示文は変えない。図形(globalShapes)と、動画全体の文字・画像も全部直してよい事を伝える。
 */
export const ALL_OBJECTS_NOTE = `
## 画面の物の全部(追加の説明)
- 字幕だけでなく、画面に出ている物は全部、直す対象にしてよい。ただし直すのは依頼に書かれた物だけ。依頼に合わせて、位置・大きさ・色・出る秒・消える秒・演出を変えてよい
- globalOverlays には、上のサブタイトル(帯の上の文字)・ランキングの番号・枠の項目名・見出し・締めの一言なども入っている。数は減らさずに直してよく、依頼があれば増やす・消すもしてよい
- globalShapes は図形(ランキングの枠・比べるカード・サブタイトルの後ろの帯・丸印)。kind は rect(角の丸い四角)か circle(丸)。
  xPercent / yPercent は図形の中心(0〜100)、widthPercent / heightPercent は画面の幅・高さに対する大きさ(1〜100)、
  borderColor・fillColor は #RRGGBB、borderWidthPx 0〜40、fillOpacity 0〜1、cornerRadiusPx 0〜200、startOffsetSeconds / durationInSeconds は動画の先頭からの秒。
  decorative=true は帯などの飾り。依頼があれば増やす・消すもしてよい。依頼に関係ない図形は1文字も変えない
- 枠の中の絵(globalImages)は、枠と一緒に動かす時は、枠と同じだけ位置・大きさを変える
- 返す state には globalShapes も入れる(変えない時も、今のまま全部入れる)
`.trim();

/**
 * 一番先に渡す段: これは作り直しではなく、今の編集の「直し」だと必ず伝える(2026-12-22 内藤さん「直しであることは確実に伝えて」)。
 */
export const REVISION_NOTE = `
## これは「直し」です(作り直しではありません)
- 今の編集内容は、もうできあがっている動画です。あなたの仕事は、利用者の依頼に書かれた所だけを直すことです
- 新しく作り直したり、全体を組み直したり、依頼に無い所を「よくしよう」と変えたりしないでください
- 依頼に書かれていない物は、位置・大きさ・色・文言・秒数・数まで、今のままそっくり返してください
- 手本の動画は、依頼された所をどう直すかの見本としてだけ使ってください(手本に合わせて、依頼に無い所まで変えない)
`.trim();

/** 手本の動画を見せる時に、別の段で足す説明。 */
export const REFERENCE_VIDEO_NOTE = `
## 手本の動画(この後に付けた動画)
- この動画の見た目の手本。手本が全て。依頼された所を直す時は、位置・大きさ・色・書体・出る秒・出し方を手本に合わせる
- 手本に写っている文言は持ち込まない(言葉は今の編集内容の話に合わせる)
`.trim();

/** AIの返した強調テキスト/画像/寄りを描画側のスキーマで検証し、不正な要素は捨てる。 */
const parseEach = <T>(items: unknown[] | undefined, schema: z.ZodType<T>): T[] =>
  (items ?? []).flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });

/**
 * 今の編集内容と修正依頼をGeminiに渡し、依頼どおりに直した編集内容を返す。反映するかどうかは
 * 利用者が画面で決める(ここでは返すだけ)。画像のsrcは元のものに戻し、存在しないクリップid・
 * 範囲外の秒数は捨てる/丸める(AIの勘違いで素材が差し替わったり動画が壊れたりしないように)。
 */
export const reviseEdit = async (input: ReviseEditInput): Promise<ReviseEditResult> => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEYが未設定です");
  }
  const ai = (assertGeminiAllowed("編集の直し"), new GoogleGenAI({ apiKey }));
  const model = process.env.GEMINI_REVISE_MODEL || DEFAULT_MODEL;
  const originalClips = new Map(input.state.clips.map((clip) => [clip.id, clip]));
  const originalSfxIds = new Set(input.state.sfx.flatMap((s) => (s.id != null ? [s.id] : [])));
  const presetIds = new Set(SFX_PRESETS.map((p) => p.id));

  // 渡す物: 指示文(と今の編集内容)・全部の物の説明・手本の動画
  // 手本を送れなかった時は、手本を見せずに直す(直せないよりよい。その事は変えた点の一覧の頭に書く)
  const referenceVideo = input.reference ? await referenceVideoPart(input.reference).catch(() => null) : null;
  const referenceParts: Part[] = referenceVideo ? [{ text: REFERENCE_VIDEO_NOTE }, referenceVideo] : [];
  const referenceNote = input.reference && !referenceVideo ? ["(手本の動画をAIへ送れなかったので、手本は見せずに直しました)"] : [];

  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await runWithGeminiRateLimit(() => {
        const generatePromise = ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: REVISION_NOTE }, { text: buildPrompt(input) }, { text: ALL_OBJECTS_NOTE }, ...referenceParts] }],
          config: { responseMimeType: "application/json" },
        });
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error("Gemini API timeout")), GEMINI_TIMEOUT_MS);
        });
        return Promise.race([generatePromise, timeoutPromise]);
      });

      const usage = response.usageMetadata;
      console.info(
        `[reviseEdit] model=${response.modelVersion ?? model} 入力${usage?.promptTokenCount ?? "?"}トークン` +
          ` 出力${usage?.candidatesTokenCount ?? "?"}トークン 思考${usage?.thoughtsTokenCount ?? "?"}トークン`
      );

      const text = response.text;
      if (!text) throw new Error("Gemini APIから空の応答が返されました");
      const parsed = rawResponseSchema.safeParse(JSON.parse(text));
      if (!parsed.success) {
        throw new Error(`Gemini応答の形が想定と違いました: ${parsed.error.message.slice(0, 300)}`);
      }
      const revised = parsed.data.state;

      const clips: ReviseEditResult["state"]["clips"] = [];
      const usedIds = new Set<number>();
      for (const clip of revised.clips) {
        const original = originalClips.get(clip.id);
        if (!original || usedIds.has(clip.id)) continue;
        usedIds.add(clip.id);
        const start = Math.min(Math.max(clip.startFromSeconds, 0), Math.max(0, input.videoDurationInSeconds - 0.3));
        const duration = Math.min(Math.max(clip.durationInSeconds, 0.3), input.videoDurationInSeconds - start, 30);
        const zoom = clip.zoom === undefined ? undefined : clipZoomSchema.safeParse(clip.zoom);
        // 画像はsrcを元のクリップの同じ番号の画像に戻す(AIに素材を差し替えさせない)。元より多い分は捨てる。
        const originalImages = parseEach(original.images, imageOverlaySchema);
        const images = parseEach(clip.images, imageOverlaySchema)
          .slice(0, originalImages.length)
          .map((image, i) => ({ ...image, src: originalImages[i].src }));
        clips.push({
          id: clip.id,
          startFromSeconds: start,
          durationInSeconds: duration,
          caption: clip.caption,
          captionAnimation: clip.captionAnimation,
          emphasisWords: clip.emphasisWords,
          emphasisColor: clip.emphasisColor && HEX_COLOR.test(clip.emphasisColor) ? clip.emphasisColor : undefined,
          zoom: zoom?.success ? zoom.data : undefined,
          overlays: parseEach(clip.overlays, textOverlaySchema).slice(0, 8),
          images,
        });
      }
      if (clips.length === 0) {
        throw new Error("AIの修正案でクリップがすべて消えてしまったため、反映できません。依頼を変えてお試しください");
      }

      const originalGlobalImages = parseEach(input.state.globalImages, imageOverlaySchema);
      const globalImages = parseEach(revised.globalImages, imageOverlaySchema)
        .slice(0, originalGlobalImages.length)
        .map((image, i) => ({ ...image, src: originalGlobalImages[i].src }));

      const sfx = revised.sfx.flatMap((s) => {
        const isExisting = s.id != null && originalSfxIds.has(s.id);
        const presetId = s.presetId && presetIds.has(s.presetId) ? s.presetId : null;
        if (!isExisting && !presetId) return [];
        return [
          {
            id: isExisting ? (s.id as number) : null,
            presetId: isExisting ? null : presetId,
            startFromSeconds: Math.max(0, s.startFromSeconds),
            volume: Math.min(Math.max(s.volume, 0), 2),
          },
        ];
      });

      return {
        changes: [...referenceNote, ...parsed.data.changes],
        state: {
          theme: revised.theme,
          hook: revised.hook?.headline.trim() ? revised.hook : null,
          cta: revised.cta?.text.trim() ? revised.cta : null,
          // 前は先頭の4個だけ残していて、型の動画(サブタイトル・番号・項目名で4個より多い)では反映すると文字が消えていた
          globalOverlays: parseEach(revised.globalOverlays, textOverlaySchema).slice(0, 200),
          globalImages,
          // AIが図形を返さなかった時は、今のまま(消さない)
          globalShapes:
            revised.globalShapes === undefined
              ? parseEach(input.state.globalShapes, shapeOverlaySchema)
              : parseEach(revised.globalShapes, shapeOverlaySchema).slice(0, 100),
          clips,
          sfx,
        },
      };
    } catch (error) {
      lastError = error;
      if (isRetryableApiError(error) && attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * attempt));
        continue;
      }
      throw toFriendlyGeminiError(error);
    }
  }
  throw toFriendlyGeminiError(lastError);
};
