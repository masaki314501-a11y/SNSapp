import { isLocalMode, localReady, setLocalVideo } from "@/lib/local/localMode";
import { ensureLocalPrepared } from "@/lib/local/prepare";
import { randomUUID } from "node:crypto";
import { REFERENCE_VIDEO_REQUIRED_MESSAGE, hasReferenceVideoPath } from "@/lib/referenceVideo";
import { buildColorStandard, checkColorStandard, colorRolesOf } from "@/lib/editSteps/colorStandard";
import { stableFace } from "@/lib/editSteps/stableFace";
import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_CLIPS, MIN_CLIPS } from "@video/templates/standard/schema";
import { CAPTION_FONT_SIZE_SCALE, type CaptionFontSize, type CaptionLayout, type CaptionStyle } from "@video/shared/schema";
import { CLIP_CAPTION_MAX_CHARS } from "@/lib/gemini/textUtils";
/** 型が無い時の、ふつうの字幕の幅(px。字幕の部品の CAPTION_MAX_WIDTH_PX と同じ: 左右140pxずつ空ける)。 */
const PLAIN_CAPTION_WIDTH_PX = 1080 - 140 * 2;
import { VIDEO_PATH_PATTERN, resolveUploadedVideo } from "@/lib/uploadedVideo";
import { isStyleReferencePath, resolveStyleReference } from "@/lib/styleReference";
import { analyzeSpeechActivity, snapToQuiet } from "@/lib/audio/speechActivity";
import { transcribeCaptions } from "@/lib/gemini/transcribeCaptions";
import { transcribeBySpeech } from "@/lib/editSteps/speechCaptions";
import { referenceCaptionSeconds } from "@/lib/exactCopy/referenceSounds";
import { listenToCaptions } from "@/lib/editSteps/speechMatch";
import { makeFillImages } from "@/lib/editSteps/fillImage";
import { checkImageLabels } from "@/lib/editSteps/imageMatch";
import { settleFillImages, skipConfirmedImages, spokenOfFills } from "@/lib/editSteps/fillImageCheck";
import { detectClipFaces } from "@/lib/editSteps/faceTrack";
import type { ProjectSegment } from "@/lib/videoProject";
import {
  applyEmphasis,
  buildObjects,
  chinCaptionY,
  topAnchoredLayout,
  emphasisEffects,
  framingForFace,
  clearOfFrameColumn,
  framingToMatch,
  referenceCaptionY,
  placeMainFootage,
  removeRanges,
  smoothJoins,
  splitByCaptions,
  alignPhrasesToSpeech,
  captionRuns,
  markContinuedCaptions,
  templateEntrance,
  placeFrameFills,
  replaceCaptions,
  tooLongCaptions,
  trimBeforeSpeech,
  withContinuedKeys,
  type FrameFill,
  type StepState,
} from "@/lib/editSteps/logic";
import { captionBandHeight } from "@/lib/editSteps/logic";
import { keepCaptionsClear } from "@/lib/editSteps/captionClear";
import { buildTemplateObjects, isColorless, plainCaptionLook, plainTitle, effectiveKind, imageLabelsOf, pileCardName, pilesPictures, placeTemplateFills, templateCaption, templateSounds, TOPIC_FRAME, type ReferenceTemplate } from "@/lib/editSteps/template";
import { findReferenceTemplate } from "@/lib/editSteps/templateStore";
import { gridStillsOf } from "@/lib/exactCopy/extract";
import { collectSfxEvents, isSeSound, onlySeSounds, pickEmphasisSfx, placeSfx } from "@/lib/editSteps/sfxPlan";
import { figureArea, figureImageColors, figureViewBoxHeight, placeFigure, type FigureDraft, type FigureLayer } from "@/lib/editSteps/figure";
import { faceOnScreen } from "@/lib/editSteps/screenBoxes";
import {
  decideObjects,
  detectFace,
  detectFaceOnStills,
  findMistakes,
  graspSpeech,
  prefetchReferenceGuide,
  identifySpeakers,
  pickEmphasis,
  pickLibraryImages,
  pickRemovals,
  proofreadTexts,
  readReferenceLayout,
  shortenCaptions,
  type PlacedObjects,
  type SpeechGrasp,
} from "@/lib/editSteps/ai";
import { measureLightAdjust } from "@/lib/audio/videoLight";
import { confirmedImageSrc, libraryImageSrc, loadConfirmedImages, loadImageLibrary } from "@/lib/imageLibrary";
import { isSmallTypoFix, isWhiteOrBlack, runChecklist, type CheckItem } from "@/lib/editSteps/checklist";
import { CAPTION_FONT_FAMILY_OPTIONS, type CaptionFontFamily } from "@video/shared/schema";
import { EDIT_STEPS, kindOfStep, stepOfKind } from "@/lib/editSteps/steps";
import { TEXT_STYLE_CHOICES, TONE_NAME, distinctTextStyle, textStyleNumber } from "@/lib/editSteps/textStyleCatalog";
import { explainStepError } from "@/lib/editSteps/stepErrors";
import { FALLBACK_CAPTION_COLORS, FALLBACK_CAPTION_EDGE, SPEAKER_CAPTION_EDGE, captionRunsOf, nearestCaptionColor, speakerColorName, speakerColorsOf } from "@/lib/editSteps/captionPalette";
import { ReproMismatchError, reproNoteOf } from "@/lib/exactCopy/reproGate";
import { hashOf } from "@/lib/exactCopy/reproTest";
import { referenceIdOf } from "@/lib/exactCopy/extract";
import {
  countMade,
  firstRunChecks,
  madeCountOf,
  mergeEmphasisPicks,
  middleSpeakerAnswer,
  samePicks,
  selfReviewOf,
  speakerAgreement,
  voteImageChecks,
} from "@/lib/editSteps/firstRun";
import { fitTextsInFrames } from "@/lib/editSteps/fitInFrames";
import { measureCaptionColorsOf } from "@/lib/exactCopy/extract";
import { usesCaptionRgb, usesFullTextStyle } from "@/lib/exactCopy/experimentSwitch";
import { markUsage } from "@/lib/gemini/usageLog";

/** 再現テストの結果を説明に書く工程(タイトル・枠を置く工程)。 */
const REPRO_NOTE_KIND = 8;

export const runtime = "nodejs";
// AIに頼む工程は、動画のアップロードと答えを待つので数十秒かかる
export const maxDuration = 300;

const requestSchema = z.object({
  step: z.number().int().min(1).max(EDIT_STEPS.length),
  videoPath: z.string().regex(VIDEO_PATH_PATTERN),
  videoDurationInSeconds: z.number().positive(),
  keepRanges: z.array(z.object({ startFromSeconds: z.number(), durationInSeconds: z.number() })),
  state: z.object({
    segments: z.array(z.any()),
    framing: z.any().nullable(),
    captionYPercent: z.number().nullable(),
    captionFontSize: z.enum(["small", "medium", "large", "xlarge"]).nullable().optional(),
    globalShapes: z.array(z.any()),
    globalOverlays: z.array(z.any()),
    videoAdjust: z.any().nullable().optional(),
    bgm: z.any().nullable().optional(),
    captionLook: z.any().nullable().optional(),
    // 以前はここに無く、受け取る時に捨てていた(工程12で枠の項目名の時刻を合わせ直せていなかった)
    frameFills: z.array(z.any()).optional(),
    figure: z.any().nullable().optional(),
    figureImages: z.array(z.any()).optional(),
    figureTexts: z.array(z.any()).optional(),
    // 型の字幕の置き方(工程7)と、型で作ったタイトル(工程8→10で枠を並べ直す時に使う)。
    // ここに無いと受け取る時に捨てられ、工程8以降で字幕が真ん中・下端固定なしに戻っていた
    captionLayout: z.any().nullable().optional(),
    templateTitle: z.string().optional(),
    // 以下に無い項目も捨てずに受け取る(項目を足した時に、ここへ書き忘れて工程の間で消える事が続いたため)
  }).passthrough(),
  /** 完成動画の長さの上限(秒)。お客様の指定が無ければ30秒。 */
  targetSeconds: z.number().positive().optional(),
  /** 初回の自己見直しで作り直している時(作り直した工程10でも【初回】の確かめを付ける。もう一度の見直しはしない)。 */
  selfReviewPass: z.boolean().optional(),
  /** 工程13で入れるBGM(工程ごとの編集の画面で選んだ物)。 */
  bgm: z.object({ src: z.string(), label: z.string() }).nullable().optional(),
  /** どこに出す動画か(チェックのセーフティゾーン)。 */
  zone: z.enum(["tiktok", "ad"]).optional(),
  /** 左上のタイトル(工程8)。指定があればAIの案の代わりにそのまま使う。 */
  title: z.string().max(40).optional(),
  /** 見た目の手本(ステップ3で選んだスクショ・動画の場所)。工程8・10で、一番優先する手本として見せる。 */
  styleReferences: z.array(z.string()).max(10).optional(),
  /** 動画全体に出す画像(編集画面で足した物。チェックの画像の出どころに使う)。 */
  globalImages: z.array(z.any()).optional(),
  look: z.object({
    captionStyle: z.string(),
    fontSize: z.string(),
    primaryColor: z.string(),
    fontFamily: z.string().optional(),
    captionTextStyleId: z.string().optional(),
    hasBgm: z.boolean().optional(),
  }),
});

/** 下の決まった位置の字幕の上端(%)。顎の下に置けない時の、枠を並べる下の限界に使う。 */
const BOTTOM_CAPTION_TOP_PERCENT = 82;
/** BGMの音量(話し声が聞き取れる小ささ)と、入り・終わりで音量を変える秒数。 */
const BGM_VOLUME = 0.15;
const BGM_FADE_IN_SECONDS = 0.3;
const BGM_FADE_OUT_SECONDS = 1.5;

const fmt = (seconds: number) => `${(Math.round(seconds * 10) / 10).toFixed(1)}秒`;
const totalSeconds = (segments: ProjectSegment[]) => segments.reduce((sum, segment) => sum + segment.durationInSeconds, 0);
const segmentRanges = (segments: ProjectSegment[]) =>
  segments.map((segment) => ({ start: segment.startFromSeconds, end: segment.startFromSeconds + segment.durationInSeconds }));

/**
 * 工程ごとの編集(編集マニュアルの1〜11)を1つ実行する。今の状態(state)を受け取り、その工程を済ませた状態と、
 * 何をしたかの説明(先方の確認用)を返す。前の工程の結果を土台にするので、工程は1から順に呼ぶ。
 */
/** 字幕を避けるための顔を測る間隔(完成の動画の秒)。 */
const CLIP_FACE_EVERY_SECONDS = 1.5;

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "リクエスト内容が不正です", issues: parsed.error.issues }, { status: 400 });
  }
  const { step, videoPath, keepRanges, look } = parsed.data;
  // 手本の動画が無い時は、どの工程も進めない(2026-12-15 内藤さん。型がない動画は出来が悪いため)
  if (!hasReferenceVideoPath(parsed.data.styleReferences)) {
    return NextResponse.json({ error: REFERENCE_VIDEO_REQUIRED_MESSAGE, code: "reference-video-required" }, { status: 400 });
  }
  // 処理は元の番号(kind)で分ける(2026-12-04 工程の組み替え。steps.ts の EDIT_STEPS)
  const kind = kindOfStep(step);
  // Geminiの記録に工程と動画の印を付ける(12/24 原価の内訳。記録だけ)
  markUsage({ step: `工程${step}`, video: videoPath });
  const video = await resolveUploadedVideo(videoPath);
  // ローカルだけの生成(LOCAL_GEN=1): 準備で作った回の答えを、この動画の物から読む
  if (isLocalMode() && video) setLocalVideo(video.absolutePath);
  if (!video) return NextResponse.json({ error: "動画が見つかりません。最初の画面から動画を選び直してください" }, { status: 404 });

  const state = parsed.data.state as StepState;
  const segments = state.segments as ProjectSegment[];
  const newKey = () => randomUUID();
  // 字幕の大きさは、工程7で見た目の手本に合わせた時はそれを使う
  const captionLook = { style: look.captionStyle as CaptionStyle, fontSize: (state.captionFontSize ?? look.fontSize) as CaptionFontSize };
  // 見た目の手本(工程8・10で使う)。見つからない物は外す
  const resolvePairs = async () =>
    (
      await Promise.all(
        (parsed.data.styleReferences ?? [])
          .filter(isStyleReferencePath)
          .map(async (referencePath) => ({ referencePath, file: await resolveStyleReference(referencePath) }))
      )
    ).flatMap((pair) => (pair.file ? [{ referencePath: pair.referencePath, file: pair.file }] : []));
  const resolveReferences = async () => (await resolvePairs()).map((pair) => pair.file);

  // ローカルだけの生成(LOCAL_GEN=1。手順9 2026-12-29): この素材の準備(書き起こし・カルテ・回1・回2)が無ければ、先に作る(長くかかる)。
  // 回1・回2 には、アプリが使う型を渡す(型は手本を入れた時に作り始めている。終わるまで待つ)
  if (isLocalMode() && localReady(video.absolutePath).length > 0) {
    const pairs = await resolvePairs();
    if (pairs[0]) {
      try {
        const prepared = await findReferenceTemplate(pairs.map((pair) => pair.file), pairs.map((pair) => pair.referencePath));
        await ensureLocalPrepared({ material: video.absolutePath, reference: pairs[0].file.absolutePath, template: prepared });
      } catch (error) {
        console.error("[edit-step] ローカルの準備に失敗しました", error);
        return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
      }
    }
  }

  // 型は、工程1〜7を始める前に用意しておく(2026-12-15 内藤さん。/api/prepare-template。前は工程1で読み始め、工程2で待っていた)。
  // 型を使う工程(6〜)では、用意した型を使う(アプリの中で覚えている物。無ければ保存から読む)。
  // 同じ手本・同じ型の版なら、前に自動で測った型を保存から読む(2026-12-02 内藤さん。費用を下げるため)。手で直した凍結の型は使わない(2026-11-30)
  // 見た目の手本の型(手本から自動で読み取った見た目・並べ方・出し方)。あれば工程6〜10は型どおりにし、AIには中身だけを決めてもらう。
  // 読み取りには時間がかかるので、型を使う工程(6〜14)の時だけ読む(同じ手本なら2回目からは覚えた物)
  let template: ReferenceTemplate | null = null;
  let reproNote: string | undefined;
  let templateKey: { id: string; hash: string } | null = null;
  let firstRun = false;
  /** 初回の扱いでしたこと(工程の結果の説明に足す)。 */
  const firstRunNotes: string[] = [];
  if (kind >= 6) {
    const pairs = await resolvePairs();
    try {
      template = await findReferenceTemplate(
        pairs.map((pair) => pair.file),
        pairs.map((pair) => pair.referencePath)
      );
      if (template && pairs[0]) reproNote = reproNoteOf(pairs[0].referencePath);
      // 2026-12-23 新しい型での初回の生成だけ、判断を二重にし、初回でよくある崩れを確かめ、自己見直しをする(firstRun.ts)
      if (template && pairs[0]) {
        const id = referenceIdOf(pairs[0].referencePath);
        const hash = hashOf(template);
        templateKey = { id, hash };
        firstRun = (await madeCountOf(id, hash).catch(() => 1)) === 0;
      }
    } catch (error) {
      console.error("[edit-step] 型を使えません", error);
      const mismatch = error instanceof ReproMismatchError;
      return NextResponse.json(
        mismatch
          ? { error: error.message, code: error.code, referencePath: pairs[0]?.referencePath }
          : (() => {
              const info = explainStepError(error);
              return { error: `手本から型を作る所で止まりました: ${info.cause}`, ...info, cause: `手本から型を作る所で止まりました。${info.cause}` };
            })(),
        { status: mismatch ? 409 : 500 }
      );
    }
  }
  // 枠・カードに項目を入れる(型があれば型どおりに)
  // (型があっても、話の内容が手本の出し方と違って、話に合わせた枠を置いた時は、その枠は今までの入れ方。最後の一言だけ型どおり)
  const fillsFor = (next: StepState): StepState => {
    const own = template && effectiveKind(next, template) === "none" && next.globalShapes.some((shape) => shape.kind === "rect" && !shape.decorative);
    const filled = !template ? placeFrameFills(next) : placeTemplateFills(own ? placeFrameFills(next) : next, template, { guide: true });
    // 2026-12-24 鈴木さん: オブジェクトの説明の文字は、枠の中からはみ出さない(入らない時だけ字を小さくする。fitInFrames.ts)
    const fitted = fitTextsInFrames(filled, filled.templateTitle);
    if (fitted.shrunk > 0) console.log(`[枠に収める] ${fitted.shrunk}個の文字を枠に収まる大きさにしました${fitted.stillOver.length > 0 ? `(14pxでも入らない: ${fitted.stillOver.join("・")})` : ""}`);
    return fitted.state;
  };
  // 項目・物・図を置いた後に、字幕を顔と物に重ねない高さへずらす(2026-12-16 鈴木さん・内藤さん承知。captionClear.ts)
  const placeFigureClear = (next: StepState): StepState =>
    keepCaptionsClear(placeFigure(next), { fontSize: look.fontSize as CaptionFontSize, captionStyle: look.captionStyle as CaptionStyle });

  try {
    // 2026-12-22 MASAKIさん「まず音声の内容を一回把握してから作り始める(ランキングは、発表が順番通りか順不同かも)」:
    // 中身を作る工程(タイトルと枠・強調と枠の項目)の前に一回だけ聞く。前の工程で把握した物があればそれを使う(null は読み取れなかった印)
    // 工程3(タイトルと枠)で使う手本の見どころは、音声の把握を待たずに頼み始める(2026-12-23 生成の高速化。答えは同じ物を使う)
    if (kind === 8) prefetchReferenceGuide(await resolveReferences());
    const speechGrasp: SpeechGrasp | null | undefined =
      kind === 8 || kind === 10
        ? state.speechGrasp !== undefined
          ? state.speechGrasp
          : await graspSpeech({ absolutePath: video.absolutePath, mimeType: video.mimeType })
        : undefined;
    const run = async (): Promise<{ state: StepState; note: string; details?: string[]; checks?: CheckItem[]; selfReview?: { fromStep: number; reasons: string[] } }> => {
      switch (kind) {
        case 1: {
          const placed = placeMainFootage(keepRanges, newKey);
          return {
            state: { segments: placed, framing: null, captionYPercent: null, globalShapes: [], globalOverlays: [] },
            note: `使う範囲${placed.length}区間・合計${fmt(totalSeconds(placed))}を並べました`,
          };
        }
        case 2: {
          const { spans } = await analyzeSpeechActivity(video.absolutePath);
          const result = trimBeforeSpeech(segments, spans);
          return {
            state: { ...state, segments: result.segments },
            note: result.removedSeconds > 0 ? `話し始める前の${fmt(result.removedSeconds)}を削除しました` : "話し始める前の不要な部分はありませんでした",
          };
        }
        case 3: {
          const activity = await analyzeSpeechActivity(video.absolutePath);
          const cuts = await findMistakes({ absolutePath: video.absolutePath, mimeType: video.mimeType, ranges: segmentRanges(segments) });
          // 切れ目は、言葉の途中で切れないよう近くの静かな所へ寄せる
          const snapped = cuts.map((cut) => ({ start: snapToQuiet(activity, cut.start), end: snapToQuiet(activity, cut.end) }));
          return {
            state: { ...state, segments: removeRanges(segments, snapped, newKey) },
            note: cuts.length > 0 ? `言い間違い・詰まりを${cuts.length}か所カットしました` : "言い間違い・詰まりは見つかりませんでした",
            details: cuts.map((cut) => `${fmt(cut.start)}〜${fmt(cut.end)} ${cut.reason}「${cut.text}」`),
          };
        }
        case 5: {
          const activity = await analyzeSpeechActivity(video.absolutePath);
          const result = smoothJoins(segments, (seconds) => snapToQuiet(activity, seconds), activity.spans);
          return {
            state: { ...state, segments: result.segments },
            note: `つなぎ目を整えました(静かな所へ寄せた切れ目${result.snapped}か所・外した短い切れ端${result.dropped}個・つないだ所${result.merged}か所)。完成の長さ${fmt(totalSeconds(result.segments))}`,
          };
        }
        case 6: {
          // 顔は、目盛り付きの5枚の場面で測る(動画をそのまま見せるより細かく測れる)。測れなければ今までのやり方
          const faceOnce = async (file: { absolutePath: string; mimeType: string }) =>
            (await detectFaceOnStills(await gridStillsOf({ ...file, kind: "video" }).catch(() => [])).catch(() => null)) ??
            (await detectFace(file).catch(() => null));
          // 12/2: AIの顔の見積もりは1回ごとに揺れ、同じカット動画・同じ手本でも拡大が1.15〜1.57倍に分かれた。
          // 3回測った真ん中の値を動画ごとに保存し、次からも同じ値を使う
          const faceOf = (file: { absolutePath: string; mimeType: string }) => stableFace(file, faceOnce);
          // 見た目の手本があれば、手本の人物と同じ位置・大きさに映るように寄せる(型があれば、型に測っておいた位置)
          // K-12: 型があっても、顔は手本の動画を同じやり方(この工程の顔探し)で測り直してそろえる。型を読む時のAIの見積もりは
          // 正解の動画で縦35%・高さ20%と出たが、画面では縦24%・高さ14%ほどで、寄りすぎた。同じやり方で測れば、見積もりのくせが打ち消し合う
          // カット動画と手本の顔は、同時に測る(12/15 速度。測り方は同じ)
          const referenceVideo = template ? (await resolveReferences()).find((file) => file.kind === "video") : undefined;
          const [face, referenceFace] = await Promise.all([
            faceOf({ absolutePath: video.absolutePath, mimeType: video.mimeType }),
            referenceVideo ? faceOf({ absolutePath: referenceVideo.absolutePath, mimeType: referenceVideo.mimeType }) : Promise.resolve(null),
          ]);
          if (!face) return { state: { ...state, framing: null }, note: "顔が見つからなかったため、拡大しませんでした" };
          const target = template ? (referenceFace ?? template.face) : (await readReferenceLayout(await resolveReferences()))?.face;
          if (target) {
            const sized = framingToMatch(face, target, { sizeFirst: Boolean(template) });
            // 型に横に並ぶ枠の列があれば、顔がその列にかからない所まで寄せる(12/17 ランキングで空の枠が顔に重なった)
            const column = template?.frames ? { left: template.frames.xPercent - template.frames.widthPercent / 2, right: template.frames.xPercent + template.frames.widthPercent / 2 } : null;
            const matched = column && (column.right <= 50 || column.left >= 50) ? clearOfFrameColumn(face, sized, target, column) : sized;
            return {
              state: { ...state, framing: matched, segments: segments.map((segment) => ({ ...segment, faceBox: face })) },
              note: matched
                ? `見た目の手本に合わせて、顔が横${Math.round(target.xPercent)}%・縦${Math.round(target.yPercent)}%の所に映るよう、${matched.scale}倍に拡大しました`
                : "顔の位置と大きさが、すでに見た目の手本とほぼ同じなので、拡大しませんでした",
            };
          }
          const framing = framingForFace(face);
          return {
            state: { ...state, framing, segments: segments.map((segment) => ({ ...segment, faceBox: face })) },
            note: framing
              ? `顔の中心(縦${Math.round(face.yPercent)}%)が中央より少し上に来るよう、${framing.scale}倍に拡大しました`
              : `顔の中心が縦${Math.round(face.yPercent)}%で、すでに中央より少し上にあるため、拡大しませんでした`,
          };
        }
        case 7: {
          if (template) {
            const placed = templateCaption(template);
            const sizeLabel = { small: "小", medium: "中", large: "大", xlarge: "特大" }[placed.fontSize];
            // 高さは、演者の顎先から0.5cm下(2026-12-15 内藤さん。どの動画にも使う決め)。横・幅・見た目は型どおり
            const face = segments.find((segment) => segment.faceBox)?.faceBox;
            const chinY = face ? chinCaptionY(face, state.framing, { style: captionLook.style, fontSize: placed.fontSize, sizeScale: placed.layout.sizeScale }) : null;
            // 顎の決めの時は、1行目の上の端を顎先+4%に置く(型の下の端・真ん中では固定しない。行の数・縮める倍率で上の端が動かないように)。
            // 収まらない時は型どおり(下の端・真ん中の固定も型のまま)
            const layout = chinY !== null ? topAnchoredLayout(placed.layout) : placed.layout;
            const yPercent = chinY ?? placed.yPercent;
            return {
              state: {
                ...state,
                captionYPercent: yPercent,
                captionFontSize: placed.fontSize,
                captionLayout: layout,
                segments: segments.map((segment) => ({ ...segment, clipCaptionPosition: undefined })),
              },
              note:
                chinY !== null
                  ? `字幕を演者の顎先から0.5cm下(画面の上から${yPercent}%)・横${placed.layout.xPercent}%の所に、大きさ「${sizeLabel}」で固定しました(横・幅・見た目は型どおり。型の高さは${placed.yPercent}%)`
                  : `顎の下に字幕が収まらない(または顔が見つからない)ため、型どおりに字幕を画面の上から${placed.yPercent}%・横${placed.layout.xPercent}%の所に、大きさ「${sizeLabel}」で固定しました`,
            };
          }
          // 見た目の手本があれば、手本の字幕と同じ高さ・大きさにする
          const reference = (await readReferenceLayout(await resolveReferences()))?.caption;
          if (reference) {
            const fittedLook = { style: captionLook.style, fontSize: reference.fontSize };
            // 高さは演者の顎先から0.5cm下(2026-12-15 内藤さん。どの動画にも)。収まらない時は手本の字幕の高さ
            const chinFace = segments.find((segment) => segment.faceBox)?.faceBox;
            const y = (chinFace ? chinCaptionY(chinFace, state.framing, fittedLook) : null) ?? referenceCaptionY(reference.topPercent, fittedLook);
            const sizeLabel = { small: "小", medium: "中", large: "大", xlarge: "特大" }[reference.fontSize];
            return {
              state: {
                ...state,
                captionYPercent: y,
                captionFontSize: reference.fontSize,
                captionLayout: null,
                segments: segments.map((segment) => ({ ...segment, clipCaptionPosition: undefined })),
              },
              note: `字幕を画面の上から${y}%の所(演者の顎先から0.5cm下。収まらない時は手本の字幕の高さ)に、手本に合わせた大きさ「${sizeLabel}」で固定しました`,
            };
          }
          const face = segments.find((segment) => segment.faceBox)?.faceBox;
          const y = face ? chinCaptionY(face, state.framing, captionLook) : null;
          return {
            state: {
              ...state,
              captionYPercent: y,
              captionLayout: null,
              segments: segments.map((segment) => ({ ...segment, clipCaptionPosition: undefined })),
            },
            note: y !== null ? `字幕を演者の顎先から0.5cm下(画面の上から${y}%)に固定しました` : "顎の下に字幕が収まらないため、画面の下に固定しました",
          };
        }
        case 8: {
          // 2026-12-04: 字幕の位置の工程(kind 7)はこの後に回したので、まだ決まっていない時は、型の字幕の位置(工程4で置く所)を先に使う
          const plannedCaption = template && state.captionYPercent === null ? templateCaption(template) : null;
          const plannedY = state.captionYPercent ?? plannedCaption?.yPercent ?? null;
          const plannedSize = plannedCaption?.fontSize ?? captionLook.fontSize;
          const captionTopPercent = plannedY ?? BOTTOM_CAPTION_TOP_PERCENT;
          const captionBottomPercent = plannedY !== null ? plannedY + captionBandHeight(captionLook.style, plannedSize) : undefined;
          // AIが図を描く場所(人と字幕に重ならない、空いた所)。置ける所が無ければ、図は選ばせない
          const face = segments.find((segment) => segment.faceBox)?.faceBox;
          const area = figureArea({
            captionTopPercent,
            captionBottomPercent,
            faceBottomPercent: face ? faceOnScreen(face, state.framing, undefined).bottom : undefined,
          });
          const references = await resolveReferences();
          const referenceLayout = template ? null : await readReferenceLayout(references);
          const objects = await decideObjects({
            // 2026-12-04: 完成動画とクセ帳は、型が無い時だけ付ける(型がある時は手本からの情報だけで決める)
            withExamples: !template,
            absolutePath: video.absolutePath,
            mimeType: video.mimeType,
            references,
            figureViewBoxHeight: area ? figureViewBoxHeight(area) : null,
            template: template
              ? {
                  titleLines: template.title.lineCount,
                  kind: template.kind,
                  wording: template.title.wording,
                  hasCta: Boolean(template.cta),
                  titleParts: template.title.lines.map((line) => (line.parts ?? []).map((part) => part.role)),
                  ...(template.compare?.boxes?.length ? { stackedTags: template.compare.tagWords ?? [] } : {}),
                }
              : undefined,
            speechGrasp,
            openingTitle: Boolean(template?.title.intro),
          });
          // タイトルの指定があれば、文言はそれを使う(見た目と枠の数はAIの案のまま)
          const fixedTitle = parsed.data.title?.trim();
          if (fixedTitle) objects.title = fixedTitle;
          if (template) {
            // 話の内容が手本の出し方と合う時は、手本の型どおりに枠・カードを置く。
            // 合わない時(手本はランキングなのに話は比べる内容など)は、話の内容を優先して、話に合う物を置く(タイトルと字幕の見た目は手本のまま)
            const matches = objects.layout === template.kind;
            const kind = matches ? template.kind : "none";
            const built = buildTemplateObjects({ template, title: objects.title, frameCount: objects.frameCount, kind, guide: true });
            const own = !matches && objects.layout !== "none"
              ? buildObjects({
                  title: objects.title,
                  layout: objects.layout,
                  frameCount: objects.frameCount,
                  captionTopPercent,
                  captionBottomPercent,
                  accentColor: look.primaryColor,
                  style: objects.look,
                })
              : null;
            const figure: FigureDraft | null =
              !matches && objects.figure && area
                ? { box: area, viewBoxHeight: figureViewBoxHeight(area), idea: objects.figure.idea, base: objects.figure.base, parts: [], fontFamily: objects.look.title.fontFamily }
                : null;
            const frameTotal = built.globalShapes.filter((shape) => !shape.decorative).length;
            const placedNote = matches
              ? kind === "ranking"
                ? `。ランキングの枠を${frameTotal}個並べました(数は話している項目の数に合わせました)`
                : kind === "compare"
                  ? `。比べるカードを${frameTotal}枚並べました(数は比べている物の数に合わせました)`
                  : ""
              : `。話の内容(${{ ranking: "ランキング", compare: "比べる", figure: "図で見せる", none: "枠なし" }[objects.layout]})が手本の出し方と違うため、話の内容に合わせて置きました`;
            return {
              state: placeFigureClear({
                ...state,
                // 話に合わせて置いた物のうち、タイトル(1つ目)は手本の型の物を使う
                globalOverlays: [...built.globalOverlays, ...(own ? own.globalOverlays.slice(1) : [])],
                globalShapes: [...built.globalShapes, ...(own?.globalShapes ?? [])],
                frameFills: [],
                figure,
                templateTitle: objects.title,
                templateKind: kind,
                templateCta: template.cta ? objects.cta : undefined,
                templateMarks: [],
                fillImageSrcs: {},
              }),
              note: `見た目の手本から読み取った型どおりに、タイトル「${plainTitle(objects.title).replace(/\n/g, "")}」を置きました${placedNote}`,
              details: [
                "書体・色・帯・位置・大きさ・出方は手本どおり。文言と数だけ、この動画の話に合わせました",
                ...(template.cta && objects.cta ? [`最後の一言: 「${objects.cta.replace(/\n/g, "")}」(手本と同じ見た目で、動画の最後に出します)`] : []),
                objects.reason,
              ],
            };
          }
          const built = buildObjects({
            title: objects.title,
            layout: objects.layout,
            frameCount: objects.frameCount,
            captionTopPercent,
            captionBottomPercent,
            accentColor: look.primaryColor,
            style: objects.look,
            placement: referenceLayout ?? undefined,
          });
          const figure: FigureDraft | null =
            objects.figure && area
              ? {
                  box: area,
                  viewBoxHeight: figureViewBoxHeight(area),
                  idea: objects.figure.idea,
                  base: objects.figure.base,
                  parts: [],
                  fontFamily: objects.look.title.fontFamily,
                }
              : null;
          const fontLabel = (value: string) => CAPTION_FONT_FAMILY_OPTIONS.find((option) => option.value === value)?.label ?? value;
          const placedNote =
            objects.layout === "compare"
              ? "。2つを比べる動画なので、下に比べるカードを2枚並べました"
              : objects.layout === "ranking"
                ? `。ランキングの枠を${objects.frameCount}個並べました`
                : figure
                  ? `。話の中身を見せる図の土台を描きました(${figure.idea})`
                  : "(枠や図は無し)";
          return {
            state: placeFigureClear({
              ...state,
              globalOverlays: built.globalOverlays,
              globalShapes: built.globalShapes,
              frameFills: [],
              figure,
            }),
            note: `左上のタイトル「${objects.title.replace(/\n/g, "")}」を作りました${placedNote}`,
            details: [
              `タイトルの見た目: 書体「${fontLabel(objects.look.title.fontFamily)}」・文字${objects.look.title.textColor}・縁取り${objects.look.title.strokeColor ?? "なし"}・帯${objects.look.title.bandColor ?? "なし"}`,
              ...(objects.layout === "ranking" || objects.layout === "compare"
                ? [`枠の見た目: 線${objects.look.frame.borderColor}(${objects.look.frame.borderWidthPx}px)・塗り${objects.look.frame.fillColor ?? "なし"}・角の丸み${objects.look.frame.cornerRadiusPx}px・番号${objects.look.frame.numberColor}`]
                : []),
              ...(referenceLayout?.title || referenceLayout?.frames
                ? [`位置: 見た目の手本に合わせて置きました(${[referenceLayout.title ? "タイトル" : "", referenceLayout.frames && objects.layout === "ranking" ? "枠" : ""].filter(Boolean).join("・") || "なし"})`]
                : []),
              objects.reason,
            ],
          };
        }
        case 9: {
          // 字幕の秒数は音から測る: 声を息継ぎで短いかたまりに分け、かたまりごとの音をAIに書き起こしてもらう
          // (動画まるごとをAIに渡して秒数も答えてもらうと、後ろへ行くほど字幕が声より遅れた)。うまくいかない時だけ前のやり方
          const activity = await analyzeSpeechActivity(video.absolutePath);
          // 1つの字幕は、字幕の幅で1行に入る量まで(2026-12-24 鈴木さん: テロップは2行以上に改行しない。前は2行に入る量)。
          // 手本の型の字幕(幅49%・特大)だと1行7文字ほど。入らない字は字幕の部品が少し小さくして1行に入れる。型が無い時は、ふつうの字幕の幅と大きさで測る
          const captionMaxChars = Math.max(
            6,
            Math.min(
              CLIP_CAPTION_MAX_CHARS,
              Math.floor(
                (template?.caption.maxWidthPercent ? (template.caption.maxWidthPercent / 100) * 1080 : PLAIN_CAPTION_WIDTH_PX) /
                  (48 * (CAPTION_FONT_SIZE_SCALE[template?.caption.fontSize ?? captionLook.fontSize] ?? CAPTION_FONT_SIZE_SCALE.medium))
              )
            )
          );
          // 2026-12-17: AIの呼び出しが1回失敗しただけで動画まるごとの書き起こしに移り、日韓の字幕が声より大きく遅れた
          // (まるごとの書き起こしは秒数がAIの答えのままで、話の前半の言葉が動画全体に引き伸ばされた)。間をおいて2回まで頼み直してから移る
          // 声の短い字幕を隣とまとめる時の長さの上限は、手本の字幕1つの長さ(2026-12-19 案3)。測れない時は2秒
          const captionReference = template ? (await resolveReferences()).find((file) => file.kind === "video") : undefined;
          const mergedMaxSeconds =
            captionReference && template
              ? await referenceCaptionSeconds(captionReference.absolutePath, template.caption.topPercent).catch(() => null)
              : null;
          let wholeVideo = false;
          const bySpeech = async (attempt: number): Promise<Awaited<ReturnType<typeof transcribeBySpeech>>> =>
            transcribeBySpeech(video.absolutePath, activity, undefined, captionMaxChars, mergedMaxSeconds ?? undefined).catch(async (error) => {
              if (attempt >= 3) throw error;
              console.warn(`[edit-step 9] 声のかたまりごとの書き起こしに失敗したので、${30 * attempt}秒おいて頼み直します(${attempt}回目)`, error);
              await new Promise((resolve) => setTimeout(resolve, 30_000 * attempt));
              return bySpeech(attempt + 1);
            });
          const phrases = await bySpeech(1).catch(async (error) => {
            wholeVideo = true;
            console.warn("[edit-step 9] 声のかたまりごとの書き起こしに3回失敗したので、動画まるごとで書き起こします", error);
            const transcribed = await transcribeCaptions({
              absoluteVideoPath: video.absolutePath,
              mimeType: video.mimeType,
              videoDurationInSeconds: parsed.data.videoDurationInSeconds,
              minClips: MIN_CLIPS,
              maxClips: MAX_CLIPS,
            });
            return alignPhrasesToSpeech(
              transcribed.map((item) => ({ start: item.startFromSeconds, end: item.startFromSeconds + item.durationInSeconds, text: item.caption })),
              activity.spans,
              (seconds) => snapToQuiet(activity, seconds)
            );
          });
          // カットの切れ目が言葉の途中にあると、同じ字幕が2つのクリップに続くので、2つ目は出し直しの動きをしない
          const split = markContinuedCaptions(splitByCaptions(segments, phrases, newKey), template ? templateEntrance : undefined);
          // 話すのが速くて読み切れない字幕は、意味を変えずに短くする(チェック項目: テロップの表示時間は適切か)
          const tooLong = tooLongCaptions(split);
          const shortened = await shortenCaptions(tooLong.map((run) => ({ text: run.text, maxChars: run.maxChars })));
          const replacements = new Map(tooLong.flatMap((run, index) => (shortened[index] !== run.text ? [[run.text, shortened[index]] as const] : [])));
          const replaced = replaceCaptions(split, replacements);
          // 型で、冒頭に真ん中へ大きくタイトルを出す時は、その間は字幕を出さない(手本と同じく、タイトルだけを見せる)
          const introSeconds = template?.title.intro?.seconds ?? 0;
          let elapsed = 0;
          let hidden = 0;
          const captioned = replaced.map((segment) => {
            const start = elapsed;
            elapsed += segment.durationInSeconds;
            // 大きなタイトルが終わる直前(0.4秒以内)に始まる字幕は、まるごと消さずに出す(次の字幕まで1秒以上、何も出なくなっていた)
            if (start >= introSeconds - 0.4 || !segment.caption.trim()) return segment;
            hidden++;
            return { ...segment, caption: "" };
          });
          // 2026-12-04: ふつうの字幕の見た目(色・書体・縁・大きさ)は、この工程で手本の型どおりにする(前は強調の工程で決めていた)
          // 2026-12-04 鈴木さんの変更点1: 型が無い時も、手本の字幕の所の画素から字と縁の色を測り、RGBで指定する(AIに色を決めさせない)。
          // 測れない時は、鈴木さんの予備の案(白い縁＋決めた5色。水色 #33B3C7 を使う)
          const captionRgb = usesCaptionRgb();
          const measuredColors = template || !captionRgb ? null : await (async () => {
            const referenceVideo = (await resolveReferences()).find((file) => file.kind === "video");
            const layoutCaption = referenceVideo ? (await readReferenceLayout(await resolveReferences()))?.caption : null;
            // 大きさの段階から、字の高さ(画面の高さに対する%)の目安にする
            const charHeightPercent = layoutCaption ? { small: 2.2, medium: 2.6, large: 3.0, xlarge: 3.4 }[layoutCaption.fontSize] : 0;
            return referenceVideo && layoutCaption
              ? measureCaptionColorsOf(referenceVideo, { topPercent: layoutCaption.topPercent, charHeightPercent }).catch(() => null)
              : null;
          })();
          const hasReference = captionRgb && !template && (await resolveReferences()).length > 0;
          // 2026-12-07 鈴木さん: RGBで測った色では変わらなかったので、ふつうの字幕は白い縁＋決めた5色だけにする。
          // 5色のうち、手本の字幕の色(型の色。型が無ければ画素で測った色)に一番近い色を使う
          const paletteFill = nearestCaptionColor(template?.caption.textColor ?? measuredColors?.fill ?? FALLBACK_CAPTION_COLORS[0]);
          // 2026-12-13: 手本の字が白・黒・灰色の時と、板の上の字の時は、5色に寄せず手本のまま(plainCaptionLook)
          const plainLook = template ? plainCaptionLook(template.caption, nearestCaptionColor) : null;
          // 工程4で決めた字幕の高さ(顎先から0.5cm下。下の端・真ん中をそろえる型ではその値)は、見た目を型から入れ直しても残す
          // (2026-12-15 ここで型の並べ方を入れ直し、下の端が型の高さに戻って、字幕が動いていなかった)
          const keptCaptionPlace = {
            ...(state.captionLayout?.bottomPercent !== undefined ? { bottomPercent: state.captionLayout.bottomPercent } : {}),
            ...(state.captionLayout?.centerPercent !== undefined ? { centerPercent: state.captionLayout.centerPercent } : {}),
          };
          // 工程4で顎の決めにより1行目の上の端で置いた時(下の端・真ん中の固定が無い時)は、型の下の端・真ん中を戻さない(2026-12-31)
          const topAnchored = Boolean(state.captionLayout) && state.captionLayout?.bottomPercent === undefined && state.captionLayout?.centerPercent === undefined && state.captionYPercent !== null;
          const keptLayout = (layout: CaptionLayout) => (topAnchored ? topAnchoredLayout(layout) : { ...layout, ...keptCaptionPlace });
          // 2026-12-15 内藤さん(ピースさん経由): ふつうの字幕の色は、話す人ごとに固定する(同じ人は動画の中でずっと同じ色。縁は白)。
          // 女性はピンクかオレンジ、男性は緑か水色、カメラマン・司会進行は黒い字。前の「型の色に一番近い5色のうちの1色」の代わり。
          // 話す人は、AIが動画の声と画面の人物の両方を見て見分ける。手本の字幕が板の上の字の時だけ、板ごと手本のまま
          const bySpeaker = (template || hasReference) && plainLook?.style !== "pill" ? await (async () => {
            const runs = captionRunsOf(captioned);
            if (runs.length === 0) return null;
            const askSpeakers = () =>
              identifySpeakers({
                absolutePath: video.absolutePath,
                mimeType: video.mimeType,
                lines: runs.map((run, index) => ({ index, start: run.start, end: run.end, text: run.text })),
              });
            // 初回は2回聞いて比べ、字幕ごとの「役・性別」が割れたら3回目を聞いて、ほかとよく合う回を使う(2026-12-23)
            const answer = await (firstRun
              ? (async () => {
                  const [a, b] = await Promise.all([askSpeakers(), askSpeakers()]);
                  const agree = speakerAgreement(a, b, runs.length);
                  if (agree === 1) {
                    firstRunNotes.push("初回なので話す人の見分けを2回聞きました(2回とも同じ)");
                    return a;
                  }
                  const c = await askSpeakers();
                  firstRunNotes.push(`初回なので話す人の見分けを2回聞き、字幕${runs.length}個のうち${Math.round((1 - agree) * runs.length)}個で割れたので3回目を聞きました`);
                  return middleSpeakerAnswer([a, b, c], runs.length);
                })()
              : askSpeakers()
            ).catch((error) => {
              console.warn("[edit-step 5] 話す人を見分けられなかったので、1人として色を付けます", error);
              return null;
            });
            // 同じ性別の2色のうち、1人目は手本の字幕の色に近い方(手本の字が白・黒・灰色の時は決めた順)
            const referenceFill = template?.caption.textColor ?? measuredColors?.fill ?? null;
            const result = speakerColorsOf(
              answer ?? { speakers: [{ id: "A", gender: "unknown", role: "performer", how: "見分けられなかったので1人として扱った" }], lines: [] },
              runs.length,
              referenceFill && !isColorless(referenceFill) ? referenceFill : null
            );
            const next = [...captioned];
            runs.forEach((run, index) => {
              // 話す人の役も残す(工程6で、カメラマン・司会進行の字幕を強調しないため)。同じ色の人は同じ役
              const role = result.runRoles[index] ?? "performer";
              for (const i of run.indexes) next[i] = { ...next[i], captionTextColor: result.runColors[index], captionSpeakerRole: role };
            });
            return { segments: next, ...result, failed: !answer };
          })() : null;
          const baseLook = bySpeaker
            ? {
                captionLook: {
                  fontFamily: template?.caption.fontFamily ?? state.captionLook?.fontFamily ?? ("Noto Sans JP" as const),
                  captionStyle: "outline" as const,
                  primaryColor: SPEAKER_CAPTION_EDGE,
                },
                ...(template ? { captionFontSize: templateCaption(template).fontSize } : {}),
                captionLayout: { ...(template ? keptLayout(templateCaption(template).layout) : (state.captionLayout ?? {})), textColor: bySpeaker.mainColor },
              }
            : template && plainLook
            ? {
                captionLook: { fontFamily: template.caption.fontFamily, captionStyle: plainLook.style, primaryColor: plainLook.accentColor },
                captionFontSize: templateCaption(template).fontSize,
                captionLayout: { ...keptLayout(templateCaption(template).layout), textColor: plainLook.textColor },
              }
            : hasReference
              ? {
                  captionLook: {
                    fontFamily: state.captionLook?.fontFamily ?? ("Noto Sans JP" as const),
                    captionStyle: "outline" as const,
                    primaryColor: FALLBACK_CAPTION_EDGE,
                  },
                  captionLayout: { ...(state.captionLayout ?? {}), textColor: paletteFill },
                }
              : {};
          // クリップごとの顔(2026-12-17 ピース: 有名人の6.7秒で、うつむいた顔のあご・口元に字幕がかかった。工程6の顔は全部のクリップで1つの値)。
          // 字幕のあるクリップの真ん中の場面で測り、字幕を顔から避ける所(captionClear.ts)と工程10の確かめで使う
          const withFaces = await (async () => {
            const list = bySpeaker?.segments ?? captioned;
            // 費用を抑えるため、完成の動画で1.5秒ごとにまとめ、まとまりの真ん中のクリップの場面で1回だけ測る(1回約0.25円)
            const groups: (typeof list)[] = [];
            let groupStart = 0;
            let at = 0;
            for (const segment of list) {
              const from = at;
              at += segment.durationInSeconds;
              if (!segment.caption.trim()) continue;
              const last = groups[groups.length - 1];
              if (last && from - groupStart < CLIP_FACE_EVERY_SECONDS) last.push(segment);
              else {
                groups.push([segment]);
                groupStart = from;
              }
            }
            const middles = groups.map((group) => group[Math.floor(group.length / 2)]);
            const faces = await detectClipFaces(video.absolutePath, middles.map((segment) => segment.startFromSeconds + segment.durationInSeconds / 2)).catch(() => middles.map(() => null));
            const byKey = new Map(groups.flatMap((group, i) => group.map((segment) => [segment.key, faces[i]] as const)));
            return list.map((segment) => {
              const face = byKey.get(segment.key);
              if (face) return { ...segment, faceSeen: face };
              if (segment.faceSeen === undefined) return segment;
              const rest = { ...segment };
              delete rest.faceSeen;
              return rest;
            });
          })();
          return {
            state: { ...state, ...baseLook, segments: withFaces },
            note: `字幕を${captioned.filter((segment) => segment.caption.trim()).length}個入れました(位置は工程${stepOfKind(7)}で固定${bySpeaker ? `。字の色は話す人ごと(縁は白): ${bySpeaker.speakers.map((speaker) => `${speaker.id}=${speakerColorName(speaker.color)}`).join("・")}${bySpeaker.failed ? "(話す人を見分けられず、1人として扱いました)" : ""}` : template || hasReference ? `。${plainLook && plainLook.textColor !== paletteFill ? `字は手本のまま ${plainLook.textColor}、${plainLook.style === "pill" ? "板" : "縁"}は ${plainLook.accentColor}` : `色は白い縁と決めた5色から ${paletteFill}`}(手本の字幕の色 ${template?.caption.textColor ?? measuredColors?.fill ?? "測れず"} )` : ""})${replacements.size > 0 ? `。話すのが速い所の${replacements.size}個は、読める長さに短くしました` : ""}${hidden > 0 ? `。冒頭の${introSeconds}秒は、見た目の手本の型どおりタイトルだけを大きく出すので、その間の字幕${hidden}個は出しません` : ""}${wholeVideo ? "。声のかたまりごとの書き起こしがAIの不調で3回失敗したので、動画まるごとで書き起こしました(字幕の時刻が声とずれていることがあります。工程10の聞き直しで確かめます)" : ""}`,
            details: [
              ...(bySpeaker?.speakers ?? []).map(
                (speaker) =>
                  `話す人 ${speaker.id}(${{ female: "女性", male: "男性", unknown: "性別不明" }[speaker.gender]}・${{ performer: "出演者", camera: "カメラマン", host: "司会進行" }[speaker.role]}): ${speakerColorName(speaker.color)} ${speaker.color}、字幕${speaker.count}個。見分け方: ${speaker.how || "なし"}`
              ),
              ...[...replacements].map(([before, after]) => `「${before.replace(/\n/g, "")}」→「${after.replace(/\n/g, "")}」`),
            ],
          };
        }
        case 10: {
          const withCaption = segments.filter((segment) => segment.caption.trim());
          // 工程8で使った色(タイトル・枠。白・黒は除く)。字幕の色と合わせて3色以内にするため、AIに伝える
          const objectColors = [
            ...new Set(
              [
                ...state.globalOverlays.flatMap((overlay) => [overlay.color, overlay.strokeColor, overlay.backgroundColor]),
                ...state.globalShapes.flatMap((shape) => [shape.borderColor, shape.fillColor]),
                ...(state.figureImages ?? []).flatMap((image) => figureImageColors(image.src)),
                ...(state.figureTexts ?? []).flatMap((text) => [text.color, text.strokeColor]),
              ]
                .filter((value): value is string => Boolean(value))
                .filter((value) => !isWhiteOrBlack(value))
                .map((value) => value.toUpperCase())
            ),
          ];
          const rects = state.globalShapes.filter((shape) => shape.kind === "rect" && !shape.decorative);
          // 型どおりに置いた出し方(話の内容が手本と違った時は none になっていて、話に合わせて置いた枠を今まで通りに扱う)
          const kind = template ? effectiveKind(state, template) : "none";
          const objects: PlacedObjects = template && kind === "compare" && template.compare
            ? {
                kind: "frames",
                layout: "compare",
                frameCount: rects.length,
                topicHeading: Boolean(template.compare.topic),
                cardContent: template.compare.content,
                pile: pilesPictures(template.compare),
                marker: Boolean(template.compare.marker),
                ...(template.compare.boxes?.length ? { stacked: { tags: template.compare.tagWords ?? [] } } : {}),
                // 画面の上にずっと出ている文字(タイトル)
                title: state.globalOverlays
                  .filter((overlay) => overlay.yPercent < 30 && !overlay.tag && !overlay.durationInSeconds)
                  .map((overlay) => overlay.text.replace(/\n/g, ""))
                  .join(""),
              }
            : template && kind === "ranking"
            ? { kind: "frames", layout: "ranking", frameCount: rects.length }
            : state.figure
            ? { kind: "figure", idea: state.figure.idea, viewBoxHeight: state.figure.viewBoxHeight, base: state.figure.base }
            : rects.length >= 2
              ? {
                  kind: "frames",
                  layout: rects.length === 2 && rects[0].yPercent === rects[1].yPercent ? "compare" : "ranking",
                  frameCount: rects.length,
                }
              : { kind: "none" };
          const askEmphasis = () => pickEmphasis({
            absolutePath: video.absolutePath,
            mimeType: video.mimeType,
            captions: withCaption.map((segment) => segment.caption),
            objectColors,
            objects,
            // 2026-12-04 MASAKIさんとの打ち合わせ: 強調の工程では手本を見せない・参考にしない。強調する言葉と見た目は、
            // ツールの書体・色の中からAIが文言に合う物を選ぶ(手本の型の強調の見た目・役目・色替えの言葉は渡さない)
            references: [],
            // 2026-12-04: 完成動画とクセ帳は、型が無い時だけ付ける
            withExamples: !template,
            // 2026-12-04 MASAKIさん: 強調の見た目は、ツールの文字スタイル170個(TEXT_STYLE_PRESETS)から文言・意味に合う物を選ぶ(型があっても同じ)
            textStyles: TEXT_STYLE_CHOICES,
            // 2026-12-13 ピースさん: 手本のふつうの字幕が板の上の字なら、用語なども手本と同じ板の中に出す(強調にしない)
            plateCaptions: template?.caption.style === "pill" && Boolean(template.caption.box),
            // 2026-12-15 内藤さん: カメラマン・司会進行の字幕は強調しない(黒い字+白い縁のまま。ネガティブ/ポジティブの振り分けも演者の字幕だけ)
            staffIndexes: withCaption.flatMap((segment, index) => (segment.captionSpeakerRole === "camera" || segment.captionSpeakerRole === "host" ? [index] : [])),
            speechGrasp,
          });
          // 初回は強調の選び方を2回聞いて比べ、割れたら3回目を聞いて、字幕ごとの多数決にする(枠の項目・見た目は1回目の物。2026-12-23)
          const emphasisRuns = firstRun ? await Promise.all([askEmphasis(), askEmphasis()]) : [await askEmphasis()];
          if (firstRun && !samePicks(emphasisRuns[0].picks, emphasisRuns[1].picks)) emphasisRuns.push(await askEmphasis());
          const { look: aiLook, lookReason: aiLookReason, frameItems, figureItems, marks, plateItems } = emphasisRuns[0];
          const allPicks = firstRun ? mergeEmphasisPicks(emphasisRuns.map((run) => run.picks)) : emphasisRuns[0].picks;
          if (firstRun)
            firstRunNotes.push(
              emphasisRuns.length === 2
                ? `初回なので強調の選び方を2回聞きました(2回とも同じ・${allPicks.length}個)`
                : `初回なので強調の選び方を2回聞き、割れたので3回目を聞いて字幕ごとの多数決にしました(${emphasisRuns.map((run) => run.picks.length).join("・")}個 → ${allPicks.length}個)`
            );
          // 2026-12-08 MASAKIさん: 強調の数に上限は決めない(12/7 の「字幕の1割まで」は外した)。不要な強調を付けないことは指示文のまま
          const picks = allPicks;
          // ふつうの字幕の見た目は字幕の工程(kind 9)で決めた物のまま。強調の見た目はAIが選んだ物
          const chosen = template
            ? {
                // 2026-12-15: 工程5で話す人ごとの色にした時は、その縁(白)のまま
                base: (() => {
                  if (state.captionLook?.captionStyle === "outline" && state.captionLook.primaryColor === SPEAKER_CAPTION_EDGE && !(template.caption.style === "pill" && template.caption.box))
                    return { fontFamily: state.captionLook.fontFamily, style: state.captionLook.captionStyle, accentColor: state.captionLook.primaryColor };
                  const plain = plainCaptionLook(template.caption, nearestCaptionColor);
                  return { fontFamily: template.caption.fontFamily, style: plain.style, accentColor: plain.accentColor };
                })(),
                emphasis: aiLook.emphasis,
              }
            : usesCaptionRgb() && state.captionLook
              ? { base: { fontFamily: state.captionLook.fontFamily, style: state.captionLook.captionStyle, accentColor: state.captionLook.primaryColor }, emphasis: aiLook.emphasis }
              : aiLook;
          const lookReason = template ? `ふつうの字幕は手本の型どおり、強調の見た目はAIがツールの書体・色から選びました: ${aiLookReason}` : aiLookReason;
          // 同じ字幕が続くクリップ(カットの切れ目の後)も、そろえて強調する。見た目の種類ごとに付ける
          const keys = withContinuedKeys(segments, new Set(picks.map((pick) => withCaption[pick.index].key)));
          // やり直した時に、前に色を変えた言葉が残らないよう外してから決める
          // 2026-12-08: ふつうの字幕の見た目(工程5で決めた字の色・色を変えた言葉)は、強調しない字幕にはそのまま残し、強調した字幕からは外す
          const plainEmphasized = applyEmphasis(segments, keys, chosen.emphasis, chosen.base).map((segment) => {
            if (!segment.captionEmphasis) return segment;
            const { captionWordColors: _words, captionTextColor: _color, ...rest } = segment;
            return rest;
          });
          // 選んだ文字スタイルの id で描く(同じ字幕が続くクリップもそろえる。帯にすると文字スタイルが使われないので、帯は外す)
          const styleOfKey = new Map<string, string>();
          // 2026-12-21 鈴木さん「強調もマイナスもない」: ふつうの字幕の色に近すぎる文字スタイルは、色の離れた物に替える(textStyleCatalog.ts)
          const swappedStyles: string[] = [];
          for (const pick of picks) {
            const chosenId = TEXT_STYLE_CHOICES[pick.style]?.id;
            if (!chosenId) continue;
            const plain = withCaption[pick.index];
            const styleId = distinctTextStyle(chosenId, [plain.captionTextColor ?? state.captionLayout?.textColor ?? "", chosen.base.accentColor]);
            if (styleId !== chosenId) swappedStyles.push(`「${plain.caption.replace(/\n/g, "")}」の文字スタイル${textStyleNumber(chosenId)}は、ふつうの字幕の色に近いので${textStyleNumber(styleId)}にした`);
            for (const key of withContinuedKeys(segments, new Set([withCaption[pick.index].key]))) styleOfKey.set(key, styleId);
          }
          const fullTextStyle = usesFullTextStyle();
          const plateItemKeys = new Set(plateItems.map((index) => withCaption[index].key));
          const emphasized = plainEmphasized.map(({ plateItem: _old, ...segment }) => (plateItemKeys.has(segment.key) ? { ...segment, plateItem: true } : segment)).map((segment) => {
            const textStyleId = styleOfKey.get(segment.key);
            if (!textStyleId || !segment.captionEmphasis) return segment;
            // 2026-12-04 鈴木さんの変更点2: 選んだ文字スタイルをそのまま全部反映する(書体・色・縁・光を上から足さない)。
            // 月曜送信用のパターンA(変更点1だけ)では、3回目の姿(AIの答えた書体・色に文字スタイルの id を足す)
            return fullTextStyle
              ? { ...segment, captionEmphasis: { band: false, textStyleId }, captionGlowColor: undefined }
              : { ...segment, captionEmphasis: { ...segment.captionEmphasis, band: false, bandColor: undefined, textStyleId } };
          });
          // ランキング・「〇選」の枠に、項目名を入れる(言い始めた時から最後まで出す)
          const frameFills: FrameFill[] = frameItems.map((item) => ({
            frame: item.frame,
            key: withCaption[item.index].key,
            sourceSeconds: withCaption[item.index].startFromSeconds,
            label: item.label,
          }));
          // 比べる動画で、選ばれた方に丸を付ける所(言い切った字幕のクリップで覚える)
          const templateMarks = marks.map((mark) => ({
            frame: mark.frame,
            key: withCaption[mark.index].key,
            sourceSeconds: withCaption[mark.index].startFromSeconds,
          }));
          // 型のランキングで、工程8で並べた枠が、話した項目より多い時は、項目の数に合わせて並べ直す(空の枠を残さない)
          const usedFrames = Math.max(0, ...frameFills.map((fill) => fill.frame));
          const regrown =
            template && kind === "ranking" && state.templateTitle && usedFrames >= 2 && usedFrames < rects.length
              ? buildTemplateObjects({ template, title: state.templateTitle, frameCount: usedFrames, kind, guide: true })
              : null;
          // 枠・カードの中身が絵の型では、項目ごとに画像の棚から合う絵を選ぶ(合う物が無ければ、項目名の文字にする)
          const imageLabels = imageLabelsOf({ template, kind, frameFills, title: state.templateTitle ?? "", frameCount: rects.length });
          const library = imageLabels.length > 0 ? await loadImageLibrary().catch(() => []) : [];
          // 項目名と同じ名前の絵が棚にあれば、AIに聞かずにそれを使う(AIの呼び出しが一時的に失敗すると、全部が文字になっていた)。
          // 残りだけAIに選ばせ、AIが失敗しても、名前が同じ物は残す
          const sameName = (label: string) => {
            const key = label.replace(/\s/g, "");
            const index = library.findIndex((item) => item.name.replace(/\s/g, "") === key);
            return index >= 0 ? index : null;
          };
          // 人が決めた絵がある項目は、それを使い、AIの確かめも通さない(data/image-library/confirmed.json)
          const confirmed = imageLabels.length > 0 ? await loadConfirmedImages() : {};
          const confirmedSrcs = Object.fromEntries(
            imageLabels.flatMap((label) => {
              const src = confirmedImageSrc(label, confirmed);
              return src ? [[label, src] as const] : [];
            })
          );
          const named = imageLabels.map((label) => (confirmedSrcs[label] ? -1 : sameName(label)));
          const rest = imageLabels.filter((_, i) => named[i] === null);
          const restPicks =
            library.length > 0 && rest.length > 0
              ? await pickLibraryImages(rest, library)
                  .catch(() => pickLibraryImages(rest, library))
                  .catch(() => rest.map(() => null))
              : [];
          const takenByName = new Set(named.filter((index): index is number => index !== null && index >= 0));
          let restIndex = 0;
          const imagePicks = imageLabels.map((_, i) => {
            if (named[i] !== null) return named[i];
            const pick = restPicks[restIndex++] ?? null;
            return pick !== null && takenByName.has(pick) ? null : pick;
          });
          const pickedSrcs = Object.fromEntries(
            imageLabels.flatMap((label, i) => {
              if (confirmedSrcs[label]) return [[label, confirmedSrcs[label]] as const];
              const pick = imagePicks[i];
              return pick !== null && pick !== undefined && library[pick] ? [[label, libraryImageSrc(library[pick])] as const] : [];
            })
          );
          // 棚に合う絵が無い項目は、絵を作って棚に足す(12/17 ピース: このワード・NG習慣で枠の絵が全部出なかった)。作れなければ文字のまま
          const missingLabels = imageLabels.filter((label) => !pickedSrcs[label]);
          // 2026-12-19 MASAKIさん: 絵を作る時は、その項目を話した字幕の文も渡す。置く前に絵を確かめ、合わなければ1回だけ作り直す
          const fillTopic = (state.templateTitle ?? "").replace(/\n/g, " ");
          const spoken = spokenOfFills(frameFills, segments);
          // ローカルだけの生成(LOCAL_GEN=1)では絵を作らない(2026-12-28 決め5: 絵を作る呼び出しは置き換えない。素材集か型の図形で代用)
          const canMake = process.env.FILL_IMAGE_GENERATION !== "0" && !isLocalMode();
          const madeImages = missingLabels.length > 0 && canMake ? await makeFillImages(missingLabels, fillTopic, { spoken }) : null;
          const settledImages = await settleFillImages({
            labels: imageLabels,
            srcs: { ...pickedSrcs, ...(madeImages?.srcs ?? {}) },
            made: new Set(Object.keys(madeImages?.srcs ?? {})),
            check: skipConfirmedImages(firstRun ? voteImageChecks(checkImageLabels, firstRunNotes) : checkImageLabels, confirmedSrcs),
            make: (labels, remake) => (canMake ? makeFillImages(labels, fillTopic, { spoken, remake }) : Promise.resolve({ srcs: {} })),
          });
          const fillImageSrcs: Record<string, string> = settledImages.srcs;
          // 図に、話に合わせて部品を足す(その中身を言う字幕の時から最後まで出す)
          const figure: FigureDraft | null = state.figure
            ? {
                ...state.figure,
                parts: figureItems.map((item) => ({
                  svg: item.svg,
                  texts: item.texts,
                  label: item.label,
                  key: withCaption[item.index].key,
                  sourceSeconds: withCaption[item.index].startFromSeconds,
                })),
              }
            : null;
          const fontLabel = (value: string) => CAPTION_FONT_FAMILY_OPTIONS.find((option) => option.value === value)?.label ?? value;
          return {
            state: placeFigureClear(
              fillsFor({
                ...state,
                ...(regrown ? { globalOverlays: regrown.globalOverlays, globalShapes: regrown.globalShapes } : {}),
                // 手本の型を使う時は、強調した字幕を手本の強調と同じ出方にする
                segments: emphasized,
                captionLook: { fontFamily: chosen.base.fontFamily, captionStyle: chosen.base.style, primaryColor: chosen.base.accentColor },
                frameFills,
                templateMarks,
                fillImageSrcs,
                figure,
              })
            ),
            note: `${regrown ? `話していた項目が${usedFrames}個だったので、ランキングの枠を${usedFrames}個に並べ直しました。` : ""}${picks.length}個の字幕を強調しました${frameFills.length > 0 ? `。枠${new Set(frameFills.map((fill) => fill.frame)).size}個に項目名を入れました${frameFills.length > new Set(frameFills.map((fill) => fill.frame)).size ? `(話題ごとの中身も入れて、合わせて${frameFills.length}回)` : ""}` : ""}${figure && figure.parts.length > 0 ? `。図に、話に合わせて${figure.parts.length}個の部品を足しました` : ""}`,
            details: [
              ...(figure && figure.parts.length > 0
                ? [`図に足した部品: ${figure.parts.map((part) => `「${part.label}」`).join("・")}`]
                : []),
              ...(frameFills.length > 0
                ? [`枠に入れた項目: ${[...frameFills].sort((a, b) => a.frame - b.frame).map((fill) => `${fill.frame}「${fill.label}」`).join("・")}`]
                : []),
              ...(imageLabels.length > 0
                ? [`枠・カードの絵: ${imageLabels.map((label) => `「${label}」${!fillImageSrcs[label] ? "→合う絵が無いので文字" : fillImageSrcs[label] === pickedSrcs[label] ? "→画像の棚の絵" : "→作った絵"}`).join("・")}${madeImages ? `(絵を作った${madeImages.made}枚・前に作った絵を使った${madeImages.reused}枚${madeImages.failed.length ? `・作れなかった${madeImages.failed.length}枚` : ""})` : ""}`, ...settledImages.notes]
                : []),
              ...(templateMarks.length > 0
                ? [`選ばれた方の丸: ${templateMarks.map((mark) => `カード${mark.frame}(「${segments.find((segment) => segment.key === mark.key)?.caption.replace(/\n/g, "") ?? ""}」の間)`).join("・")}`]
                : []),
              `ふつうの字幕の見た目: 書体「${fontLabel(chosen.base.fontFamily)}」・${chosen.base.style === "outline" ? "縁取り" : "帯"}${chosen.base.accentColor}`,
              `強調した字幕の文字スタイル: ${[...new Set(styleOfKey.values())].join("・") || "なし"}`,
              // 2026-12-15: 字幕ごとのネガティブ/ポジティブと、選んだ文字スタイルの番号(工程7の効果音の分類もこれで決まる)
              ...picks.map((pick) => `${TONE_NAME[pick.tone]}: 「${withCaption[pick.index].caption.replace(/\n/g, "")}」→ 文字スタイル${textStyleNumber(styleOfKey.get(withCaption[pick.index].key) ?? TEXT_STYLE_CHOICES[pick.style]?.id ?? "")}`),
              ...swappedStyles,
              ...(plateItems.length > 0 ? [`手本と同じ板の中に出す項目名: ${plateItems.map((index) => `「${withCaption[index].caption.replace(/\n/g, "")}」`).join("・")}`] : []),
              lookReason,
              ...picks.map((pick) => `「${withCaption[pick.index].caption.replace(/\n/g, "")}」 ${pick.reason}`),
            ],
          };
        }
        case 11: {
          // 効果音は内藤さんの分類(2026-12-15)から選んで置く(sfxPlan.ts)
          // 寄りは、手本があれば手本の寄り方に合わせる(上司の感想「寄りがえぐい」11/30。手本はほとんど寄らず、
          // 締めなどで1〜2回だけ。強調の字幕のたびに寄ると、半分近くの時間が寄っていた)。手本が無ければ今まで通り強調の字幕に付ける
          // 2026-12-15 内藤さん: 寄りはネガティブ/ポジティブのテロップの時だけ。それ以外の所では寄らない(手本の寄りに合わせて寄せるのはやめた)
          const zoomed = emphasisEffects(segments).segments;
          const zoomCount = zoomed.filter((segment) => segment.zoom).length;
          const events = collectSfxEvents({ ...state, segments: zoomed }, template);
          const { picks, structure, byAi } = await pickEmphasisSfx(
            events,
            template?.sfxPerTenSeconds !== undefined ? { perTenSeconds: template.sfxPerTenSeconds, totalSeconds: totalSeconds(zoomed) } : undefined
          );
          const placed = placeSfx(zoomed, events, picks, structure);
          // 型に手本の効果音があれば、手本と同じ音にする(手本が全て。締めと見出しの音も手本の音)。
          // 強調の字幕は、手本の音が見た目と結び付いた時だけ手本の音にし、結び付かない時は分類から選んだ音のまま(2026-12-15)
          const templated = template
            ? templateSounds({ ...state, segments: placed }, template, {
                // 2026-12-15 内藤さん: 強調の字幕の音は、ネガティブ/ポジティブの分類で決める(手本の強調の音には替えない)。見出し・締めは手本の音のまま
                isEmphasisSound: () => false,
                stepSound: structure.object,
                endingSound: structure.closing,
                keepUnmatched: true,
                isAllowedSound: isSeSound,
              })
            : placed;
          // 2026-12-22 MASAKIさんの決め: 動画で鳴らすのは11分類の音だけ(ほかの音が付いていたら、選んだ11分類の音に戻す)
          const sounded = onlySeSounds(templated, placed).segments;
          // 強調の字幕でも、同じ所に見出し・項目などがあればその音が鳴る(強調の音としては数えない)
          const structural = new Set(events.filter((event) => event.kind !== "強調").map((event) => event.segmentIndex));
          const count = (kind: string) =>
            events.filter((event) => event.kind === kind && sounded[event.segmentIndex]?.emphasisSfxPresetId && !(kind === "強調" && structural.has(event.segmentIndex))).length;
          const total = sounded.filter((segment) => segment.emphasisSfxPresetId).length;
          const emphasisTotal = events.filter((event) => event.kind === "強調").length;
          return {
            state: { ...state, segments: sounded },
            note: `効果音を${total}か所に置きました(強調の字幕${emphasisTotal}個のうち${count("強調")}個${byAi ? "をAIが選び" : "を1つおきに選び"}、見出し・項目・写真・印・締めなど画面の出来事にも鳴らします)。${zoomCount > 0 ? `人物の寄りは、ネガティブ/ポジティブのテロップの${zoomCount}場面だけに付けました(ほかの場面では寄りません)` : "ネガティブ/ポジティブのテロップが無いので、寄りは付けませんでした"}`,
            details: events
              .filter((event, i, all) => sounded[event.segmentIndex]?.emphasisSfxPresetId && all.findIndex((other) => other.segmentIndex === event.segmentIndex) === i)
              .map((event) => `${fmt(event.seconds)} ${event.kind}${event.text ? `「${event.text.slice(0, 20)}」` : ""}`),
          };
        }
        case 12: {
          // 長さの上限は、短くしたい時だけ指定する(指定が無ければ、動画の長さのまま)
          const target = parsed.data.targetSeconds;
          const total = totalSeconds(segments);
          if (!target) {
            return { state, note: `長さの上限を指定していないので、何も外しませんでした(完成の長さは${fmt(total)})` };
          }
          if (total <= target) {
            return { state, note: `完成の長さが${fmt(total)}で、${target}秒以内に収まっているので、何も外しませんでした` };
          }
          const captioned = segments.filter((segment) => segment.caption.trim());
          const removals = await pickRemovals({
            absolutePath: video.absolutePath,
            mimeType: video.mimeType,
            captions: captioned.map((segment) => ({ text: segment.caption, seconds: segment.durationInSeconds })),
            totalSeconds: total,
            targetSeconds: target,
          });
          const removeKeys = new Set(removals.map((removal) => captioned[removal.index].key));
          const kept = segments.filter((segment) => !removeKeys.has(segment.key));
          return {
            // 場面を外すと後ろの時刻がずれるので、枠の項目名・図の部品が出る時刻を合わせ直す
            state: placeFigureClear(fillsFor({ ...state, segments: markContinuedCaptions(kept, template ? templateEntrance : undefined) })),
            note: `${removals.length}個の場面を外し、${fmt(total)}を${fmt(totalSeconds(kept))}にしました${totalSeconds(kept) > target ? `(まだ${target}秒を超えています。「やり直す」を押すか、編集画面で短くしてください)` : ""}`,
            details: removals.map((removal) => `「${captioned[removal.index].caption.replace(/\n/g, "")}」 ${removal.reason}`),
          };
        }
        case 13: {
          const chosen = parsed.data.bgm;
          if (!chosen) return { state: { ...state, bgm: null }, note: "BGMは入れませんでした(入れる時は、曲を選んでから「やり直す」を押してください)" };
          return {
            state: {
              ...state,
              bgm: { src: chosen.src, label: chosen.label, volume: BGM_VOLUME, fadeInSeconds: BGM_FADE_IN_SECONDS, fadeOutSeconds: BGM_FADE_OUT_SECONDS },
            },
            note: `BGM「${chosen.label}」を、動画の頭から話し声より小さな音量で入れ、最後の${fmt(BGM_FADE_OUT_SECONDS)}で下げて動画の終わりと一緒に終わるようにしました`,
          };
        }
        case 14: {
          const { spans } = await analyzeSpeechActivity(video.absolutePath);
          // 光の補正: 映像の明るさを測って整える。誤字・脱字: AIが音声と見比べて候補を出す
          const light = await measureLightAdjust(
            video.absolutePath,
            segmentRanges(segments),
            segments.find((segment) => segment.faceBox)?.faceBox
          );
          // 枠・カードの中身は、入れた言葉(frameFills)のまま確かめる(比べるカードは「名前\n中身」と2行にして出すので、
          // 画面の文字のまま渡すと、AIが「日本5年保証」のようにつながった1つの言葉として見てしまった)
          const fillLabels = [...new Set((state.frameFills ?? []).map((fill) => fill.label))];
          const isFillText = (text: string) => fillLabels.some((label) => text === label || text.endsWith(`\n${label}`));
          const texts = [
            ...state.globalOverlays
              .map((overlay) => String(overlay.text))
              .filter((text) => !/^\d+$/.test(text) && !isFillText(text))
              .map((text) => ({ kind: "タイトル・枠の文字" as const, text })),
            ...fillLabels.map((text) => ({ kind: "タイトル・枠の文字" as const, text })),
            ...(state.figureTexts ?? []).map((overlay) => ({ kind: "タイトル・枠の文字" as const, text: String(overlay.text) })),
            // 切れ目をまたいで同じ字幕が続く所は、見る人には1つの字幕なので、1つにまとめて渡す
            // (そのまま渡すと、AIが「直前の字幕と重複している」と誤って指摘していた)
            ...captionRuns(segments).map((run) => ({ kind: "字幕" as const, text: run.text })),
          ];
          // 字幕ごとに音を聞き直す(誤字の確かめと同時に。元の動画の秒で切る)
          const outStarts = new Map<string, number>();
          segments.reduce((at, segment) => (outStarts.set(segment.key, at), at + segment.durationInSeconds), 0);
          const listenRuns = captionRuns(segments).map((run) => {
            const first = run.segments[0];
            const last = run.segments[run.segments.length - 1];
            // 工程5で短くした字幕は、短くする前の文(話した言葉)と比べる。後の工程で字幕が変わっていたら今の字幕のまま(2026-12-23 12/18 案1)
            const flat = (text: string) => text.replace(/\n/g, "").trim();
            const shortened = first.captionShortened;
            const spoken = shortened && flat(shortened.to) === flat(run.text) ? shortened.from : undefined;
            return { at: outStarts.get(first.key) ?? 0, start: first.startFromSeconds, end: last.startFromSeconds + last.durationInSeconds, caption: run.text, ...(spoken ? { spoken } : {}) };
          });
          // 枠・カードの絵が項目の言葉に合っているか(絵を入れる型の時だけ。工程6と同じ選び方の項目)
          const checkKind = template ? effectiveKind(state, template) : "none";
          const imageLabels = imageLabelsOf({
            template,
            kind: checkKind,
            frameFills: state.frameFills ?? [],
            title: state.templateTitle ?? "",
            frameCount: state.globalShapes.filter((shape) => shape.kind === "rect" && !shape.decorative).length,
          });
          const [found, heardCaptions, imageChecks] = await Promise.all([
            proofreadTexts({ absolutePath: video.absolutePath, mimeType: video.mimeType, texts }),
            listenToCaptions(video.absolutePath, listenRuns).catch((error: unknown) => {
              console.warn("[edit-step 14] 字幕の聞き直しに失敗しました", error);
              return null;
            }),
            imageLabels.length > 0
              ? loadConfirmedImages().then((confirmed) =>
                  skipConfirmedImages(
                    firstRun ? voteImageChecks(checkImageLabels, firstRunNotes) : checkImageLabels,
                    Object.fromEntries(
                      imageLabels.flatMap((label) => {
                        const src = confirmedImageSrc(label, confirmed);
                        return src ? [[label, src] as const] : [];
                      })
                    )
                  )(imageLabels, state.fillImageSrcs ?? {})
                )
              : Promise.resolve(undefined),
          ]);
          // 誤字・脱字は、AIが出した正しい書き方に自動で直す(直した所はチェックの結果に出す)。
          // 直すのは一部だけの小さな物だけ。文字のほとんどを書き換える物や、文字の中に見つからない物は、候補として残す
          const fixedTypos = found.filter(isSmallTypoFix);
          const typos = found.filter((typo) => !isSmallTypoFix(typo));
          const fix = (text: string) =>
            fixedTypos.reduce((current, typo) => (current === typo.text ? current.replace(typo.wrong, typo.correct) : current), text);
          const fixedSegments = segments.map((segment) => (segment.caption.trim() ? { ...segment, caption: fix(segment.caption) } : segment));
          const fixedOverlays = state.globalOverlays.map((overlay) => ({ ...overlay, text: fix(String(overlay.text)) }));
          const fixLayer = <L extends FigureLayer>(layer: L): L => ({ ...layer, texts: layer.texts.map((text) => ({ ...text, text: fix(text.text) })) });
          // 枠・カードの中身を直したら、画面の文字も入れ直す(placeFrameFills)
          const adjusted: StepState = placeFigureClear(fillsFor({
            ...state,
            figure: state.figure ? { ...state.figure, base: fixLayer(state.figure.base), parts: state.figure.parts.map(fixLayer) } : state.figure,
            segments: fixedSegments,
            globalOverlays: fixedOverlays,
            frameFills: state.frameFills?.map((fill) => ({ ...fill, label: fix(fill.label) })),
            videoAdjust: light.adjust,
          }));
          const result = runChecklist({
            state: adjusted,
            keepAngles: Boolean(template),
            spans,
            look: {
              captionStyle: captionLook.style,
              fontSize: captionLook.fontSize,
              fontFamily: (look.fontFamily ?? "Noto Sans JP") as CaptionFontFamily,
              primaryColor: look.primaryColor,
            },
            captionTextStyleId: look.captionTextStyleId,
            hasBgm: Boolean(state.bgm),
            bgmFade: state.bgm ? { fadeInSeconds: state.bgm.fadeInSeconds, fadeOutSeconds: state.bgm.fadeOutSeconds } : undefined,
            typos,
            fixedTypos,
            heardCaptions,
            imageChecks,
            zone: parsed.data.zone,
            targetSeconds: parsed.data.targetSeconds ?? null,
            globalImages: parsed.data.globalImages,
            lightAdjusted: light.adjust,
          });
          // 色の進め方②(内藤さん12/1): 手本で測った色をPCCSで読んだ「色の選び方の基準」に、生成の色が入っているかを確かめる
          if (template) {
            const standard = buildColorStandard(colorRolesOf(template));
            const problems = checkColorStandard(standard, colorRolesOf(result.state, ["snapshots", "editSteps"]));
            result.items.push({
              id: "color-standard",
              group: "クオリティ",
              label: "色の選び方が手本の基準(色彩検定PCCS)に合う",
              status: problems.length === 0 ? "ok" : "review",
              detail:
                (problems.length === 0 ? "全部の色が手本の基準に入っています。" : `基準から外れる色が${problems.length}個あります: ${problems.slice(0, 5).map((p) => `${p.hex}(${p.notation})${p.problem}`).join("、")}。`) +
                ` 基準: ${standard.rules.join(" / ")}`,
            });
          }
          // 初回は、ジャンルをまたいで繰り返した崩れの確かめを足し、作り直すと直る見込みがある所があれば自己見直しの工程を返す(画面が1回だけ作り直す)
          if (firstRun || parsed.data.selfReviewPass) result.items.push(...firstRunChecks(result.state, { fontSize: captionLook.fontSize, captionStyle: captionLook.style }));
          const selfReview = firstRun && !parsed.data.selfReviewPass ? selfReviewOf(result.items) : null;
          if (firstRun && !parsed.data.selfReviewPass) firstRunNotes.push(selfReview ? `初回の見直し: 工程${selfReview.fromStep}から作り直します(${selfReview.reasons.join("・")})` : "初回の見直し: 作り直す所はありませんでした");
          if (templateKey) await countMade(templateKey.id, templateKey.hash).catch((error: unknown) => console.warn("[初回] 作った回数を残せませんでした", error));
          const ng = result.items.filter((item) => item.status === "ng").length;
          const review = result.items.filter((item) => item.status === "review").length;
          return {
            state: result.state,
            note: ng === 0 ? `自動で確かめる項目はすべて満たしました(目で確かめる項目が${review}つあります)` : `満たしていない項目が${ng}つあります`,
            checks: result.items,
            ...(selfReview ? { selfReview } : {}),
          };
        }
        default:
          throw new Error("工程の番号が不正です");
      }
    };
    const done = await run();
    if (speechGrasp !== undefined && done.state) done.state = { ...done.state, speechGrasp };
    if (firstRunNotes.length > 0) done.details = [...firstRunNotes, ...(done.details ?? [])];
    return NextResponse.json(reproNote && kind === REPRO_NOTE_KIND ? { ...done, details: [reproNote, ...(done.details ?? [])] } : done);
  } catch (error) {
    console.error(`[edit-step] 工程${step}に失敗しました`, error);
    // 2026-12-15 内藤さん: 画面で「何が原因で止まったか」が分かるよう、原因とどうすればよいかを分けて返す
    const info = explainStepError(error);
    return NextResponse.json({ error: `${info.cause}。${info.advice}`, ...info }, { status: 500 });
  }
}
