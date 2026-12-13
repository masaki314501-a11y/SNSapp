"use client";

import {
  CAPTION_ANIMATION_OPTIONS,
  type CaptionAnimation,
  type CaptionFontFamily,
  type CaptionFontSize,
  type CaptionPosition,
  type CaptionEmphasis,
  type CaptionStyle,
  type ClipZoom,
  type FaceBox,
  type ImageOverlay,
  type ShapeOverlay,
  type TextOverlay,
  type VideoAdjust,
  type CaptionLayout,
  type VideoFraming,
} from "@video/shared/schema";
import { MAX_SFX_CLIPS, type StandardVideoProps } from "@video/templates/standard/schema";
import type { WordSyncMode } from "@video/shared/wordSync";
import type { EditStepsRecord } from "@/lib/editSteps/logic";
import { fitIntoGuide } from "@/lib/editSteps/guide";
import { SFX_PRESETS } from "@/components/editor/audioPresets";

/**
 * 「動画をアップロード・字幕生成する画面(/create)」と
 * 「クリップを編集・書き出しする画面(/edit)」をまたいで動画の編集状態を受け渡すための
 * 共有ストア。アップロード済みファイルはpublic/videos/配下の静的パスとして残るため、
 * ファイル本体(File/blob URL)を持ち回らなくてもvideoPathだけで次の画面から再生できる。
 * 画面遷移だけでなく、リロード/再訪問時の自動保存・復元も同じ仕組みで兼ねる。
 */

export const DEFAULT_CAPTION_ANIMATION: CaptionAnimation = CAPTION_ANIMATION_OPTIONS[0].value;
export const DEFAULT_CAPTION_STYLE: CaptionStyle = "pill";
/** 字幕を強調した時の見た目の初期値。白い帯に黒い文字(シェイプテロップ)。 */
export const DEFAULT_CAPTION_EMPHASIS: CaptionEmphasis = { band: true, bandColor: "#FFFFFF", textColor: "#111111" };
/** 字幕を強調した時に鳴らす効果音の初期値(audioPresets.tsのid)。 */
export const DEFAULT_EMPHASIS_SFX_PRESET_ID = "pop";
export const DEFAULT_CAPTION_FONT_FAMILY: CaptionFontFamily = "Noto Sans JP";
export const DEFAULT_CAPTION_POSITION: CaptionPosition = "bottom";
export const DEFAULT_CAPTION_FONT_SIZE: CaptionFontSize = "medium";
export const DEFAULT_FADE_IN_OUT = false;
export const DEFAULT_CLIP_VOLUME = 1;
export const DEFAULT_PRIMARY_COLOR = "#FF3366";

export type ProjectSegment = {
  key: string;
  caption: string;
  startFromSeconds: number;
  durationInSeconds: number;
  captionAnimation: CaptionAnimation;
  /** このクリップの元動画音量。0=ミュート、1=そのまま、2=倍量。 */
  volume: number;
  /**
   * 自動編集(Gemini)が書き起こした、このクリップで話している内容。字幕は編集画面で
   * 付けるかどうか決めるため、ここに下書きとして持っておき「字幕を一括生成」で使う
   * (あれば文字起こしAPIを呼ばずに済む)。
   */
  speechText?: string;
  /** 以下は自動編集(Gemini)が決める演出。手動で作ったクリップには無い。 */
  emphasisWords?: string[];
  /** 大きさは変えずに色だけ変える言葉(手本の字幕の大事な言葉)。 */
  captionWordColors?: { word: string; color: string }[];
  emphasisColor?: string;
  /** このクリップだけテロップの差し色・書体・光を変える(自動編集が決める)。 */
  captionAccentColor?: string;
  captionFontFamily?: CaptionFontFamily;
  captionGlowColor?: string;
  /** このクリップだけ、ふつうの字幕の字の色を変える(手本の通常テロップの2つ目の見た目など。2026-12-08 MASAKIさん)。 */
  captionTextColor?: string;
  zoom?: ClipZoom;
  overlays?: TextOverlay[];
  /** 利用者が差し込んだ画像(ロゴ・商品写真等)。 */
  images?: ImageOverlay[];
  /** このクリップの顔の位置(自動編集が書く)。 */
  faceBox?: FaceBox;
  /** このクリップだけテロップの位置を変える(顔に重なるのを避ける等)。 */
  clipCaptionPosition?: CaptionPosition;
  /** このクリップの字幕の強調(帯・書体・色。本人が選ぶ)。 */
  captionEmphasis?: CaptionEmphasis;
  /** 板の中に出す項目名(用語など)の字幕。強調はせず、出た時に次の項目の音だけを鳴らす(工程6が書く)。 */
  plateItem?: boolean;
  /** このクリップだけ字幕の文字スタイルを変える(textStylePresets.tsのid)。""=スタイル無し、未指定=全体の文字スタイル。 */
  clipTextStyleId?: string;
  /** このクリップだけ字幕の見た目(背景あり/縁取り)・文字サイズを変える。未指定は全体の設定。 */
  clipCaptionStyle?: CaptionStyle;
  clipFontSize?: CaptionFontSize;
  /** 字幕を強調した時に、クリップの頭で鳴らす効果音(audioPresets.tsのid)。 */
  emphasisSfxPresetId?: string;
  /** 話の山場(順位の発表・結論など)。カメラワークのルール(cameraRules.ts)で寄る所を決めるのに使う。 */
  cameraHighlight?: boolean;
};

/** 自動編集が手本にする参考画像/動画。スタイル抽出画面でアップロードしたものを残しておく。 */
export type ProjectStyleReference = {
  /** public/配下の相対パス(画像は references/、動画は videos/)。 */
  path: string;
  mimeType: string;
};

export type ProjectSfxClip = {
  key: string;
  src: string;
  label: string;
  /** 書き出し後の動画上でこの効果音を鳴らし始める秒数。 */
  startFromSeconds: number;
  volume: number;
  /**
   * AIナレーションの場合、読み上げ元のクリップのkey。一括生成で「もう作ってある分」を
   * 飛ばす判定と、作り直しのときに古いナレーションを置き換える判定に使う。
   * 手動で追加したSEには無い。
   */
  narrationSegmentKey?: string;
  /**
   * AIナレーションを作った声と、読み上げた文。一括生成で「今選んでいる声と違うもの」を見つけて
   * 同じ声で作り直すのに使う(以前は作ってあるものを飛ばしていたため、先に作った分と後から別の声で
   * 作った分が混ざり、男性っぽい声と女性っぽい声が交互に出ることがあった)。
   * 読み上げた文は字幕と違うことがある(自動編集のナレーション)ので、作り直しで同じ内容を読めるよう残す。
   * どちらもこの仕組みより前に作ったナレーションには無い。
   */
  narrationVoice?: string;
  narrationText?: string;
};

export type ProjectBgm = {
  src: string;
  label: string;
  volume: number;
  /** 先頭でBGM音量を0から立ち上げる秒数。 */
  fadeInSeconds: number;
  /** 末尾でBGM音量を0まで下げる秒数。 */
  fadeOutSeconds: number;
};

export type VideoProject = {
  videoPath: string;
  videoFileName: string | null;
  videoDurationInSeconds: number;
  primaryColor: string;
  captionStyle: CaptionStyle;
  fontFamily: CaptionFontFamily;
  captionPosition: CaptionPosition;
  fontSize: CaptionFontSize;
  fadeInOut: boolean;
  segments: ProjectSegment[];
  sfx: ProjectSfxClip[];
  bgm: ProjectBgm | null;
  /** 参考画像/動画からスタイル抽出が成功したか。自動編集(/create/auto-edit)が
   *  配色・フォント等を自分で決めてよいか(=参考が無かった場合のみ)を判断するのに使う。 */
  styleReferenceApplied?: boolean;
  /**
   * 自動編集が手本にする参考スクショ/動画(複数枚)。1枚だけだとその1枚の偶然の配置まで真似るため、
   * 複数枚渡して共通する編集の癖を読ませる。
   */
  styleReferences?: ProjectStyleReference[];
  /** @deprecated 参考が1枚だけだった頃の保存形式。読み込み時にstyleReferencesへ移す。 */
  styleReference?: ProjectStyleReference | null;
  /** 自動編集で選んだテンプレート(editTemplates.tsのid)。nullならおまかせ。 */
  editTemplateId?: string | null;
  /**
   * 自動編集で使ってよい画像(症例写真・商品写真など)。nameは何の画像か(空ならAIが画像を見て判断する)。
   * やり直すたびに選び直さなくて済むよう保存しておく。
   */
  materialImages?: { path: string; name: string }[];
  /** 使える画像が足りない所に、自動編集でAIに画像を作らせるか(1枚数円〜十円かかる)。 */
  generateMissingImages?: boolean;
  /** 自動編集で新しく作ってよい画像の数(1枚約10円)。0なら貯めた画像だけを使う。 */
  maxGeneratedImages?: number;
  /** 自動編集で左上に出すタイトル。空ならAIが決める。 */
  autoEditTitle?: string;
  /** 自動編集で、完成動画をこの秒数くらいに収める。未指定なら長さはAIにまかせる。 */
  targetDurationSeconds?: number | null;
  /** 字幕の文字スタイル(全クリップの既定。クリップごとに変えた物はsegment.clipTextStyleId。textStylePresets.tsのid)。 */
  captionTextStyleId?: string;
  /** 文字スタイルを選んだ後にフォントを選び直したか。trueならスタイルの書体より、選んだフォントを使う。 */
  captionFontPinned?: boolean;
  /** 字幕の上端の高さ(画面の%)。自動編集が顎のすぐ下に決め、動画全体で固定する。未指定ならcaptionPositionの位置。 */
  captionYPercent?: number;
  /** 字幕の横の位置・幅・文字の色(工程ごとの編集で、見た目の手本の型に合わせた時)。未指定なら真ん中・白い文字。 */
  captionLayout?: CaptionLayout;
  /** 映像の明るさ・コントラスト・彩度(光の補正)。工程ごとの編集のチェックで測って決め、編集画面で手でも直せる。 */
  videoAdjust?: VideoAdjust;
  /** 工程ごとの編集の工程13で入れるBGM(画面で選んだ曲)。 */
  stepBgmChoice?: { src: string; label: string } | null;
  /** どこに出す動画か(チェックのセーフティゾーンが変わる)。未指定はTikTok投稿。 */
  publishZone?: "tiktok" | "ad";
  /** 工程ごとの編集(/create/steps)の、工程ごとの結果と、その工程を終えた時点の状態。 */
  editSteps?: EditStepsRecord;
  /** 重大ワード(全クリップの字幕で色を変える言葉と、その色)。 */
  keywordHighlights?: { word: string; color: string }[];
  /** カメラワークのルール(cameraRules.tsのid)。 */
  cameraRuleId?: string;
  /** 元の動画で話している区間(元の動画の秒数)。字幕を話に合わせて見せるのに使う。 */
  speechSpans?: [number, number][];
  /** 字幕を話している言葉に合わせて見せるか。未指定なら、話している区間が分かっていれば光らせる。 */
  captionWordSync?: WordSyncMode;
  /** 今話している言葉を光らせる色。 */
  captionWordHighlightColor?: string;
  /** 強調を選ぶ画面で決めた、強調した字幕すべてに使う見た目と効果音。 */
  emphasisPreset?: { emphasis: CaptionEmphasis; sfxPresetId?: string };
  /** 自動編集でAIに伝える要望。やり直すたびに書き直さなくて済むよう保存しておく。 */
  autoEditRequest?: string;
  /**
   * カット画面で残した範囲(再生順)。自動編集はこの中から切り出す。自動編集の後はsegmentsが
   * Geminiの切ったクリップに置き換わるため、やり直すたびに範囲が縮んでいかないよう別に持つ。
   */
  cutKeepRanges?: { startFromSeconds: number; durationInSeconds: number }[] | null;
  /** 冒頭0-3秒に重ねる見出し(自動編集が決める)。 */
  hook?: { headline: string; subline?: string } | null;
  /** 最後の数秒に重ねる一言(自動編集が決める)。 */
  cta?: { text: string } | null;
  /** 動画全体に重ね続ける文字(上部のタイトル等、自動編集が決める)。 */
  globalOverlays?: TextOverlay[] | null;
  /** 動画全体に重ね続ける画像(ロゴ等)。 */
  globalImages?: ImageOverlay[] | null;
  /** 動画全体に重ねる図形(ランキングの枠等、自動編集が決める)。 */
  globalShapes?: ShapeOverlay[] | null;
  /** 動画全体の画角(人物を片側に寄せる等、自動編集が決める)。 */
  framing?: VideoFraming | null;
  /** AIナレーションに使う声。画面を開き直しても選んだ声に揃えられるよう保存しておく。 */
  narrationVoice?: string;
  /** ONなら、AIナレーションを入れたクリップの元の音(話し声など)を消す。ナレーションと声が重ならないように。 */
  muteOriginalUnderNarration?: boolean;
};

const PROJECT_STORAGE_KEY = "sns-app:video-project:v1";

const isVideoProjectLike = (value: unknown): value is Partial<VideoProject> => {
  if (typeof value !== "object" || value === null) return false;
  const project = value as Partial<VideoProject>;
  return (
    typeof project.videoPath === "string" &&
    project.videoPath.length > 0 &&
    typeof project.videoDurationInSeconds === "number" &&
    Array.isArray(project.segments)
  );
};

/**
 * 保存データを最新の形へ補完する。fontSize/fadeInOut/sfx/bgm/segment.volumeなどは
 * 後から追加したフィールドのため、古い保存データには無いことがある。
 * 既定値の要らない項目(タイトル・重大ワード・話している区間など)は、保存されている値をそのまま引き継ぐ
 * (以前は下に並べた項目だけを読み直していたため、後から足した項目が読み込むたびに消えていた)。
 */
const normalizeProject = (raw: Partial<VideoProject>): VideoProject => ({
  ...raw,
  videoPath: raw.videoPath ?? "",
  videoFileName: raw.videoFileName ?? null,
  videoDurationInSeconds: raw.videoDurationInSeconds ?? 0,
  primaryColor: raw.primaryColor ?? DEFAULT_PRIMARY_COLOR,
  captionStyle: raw.captionStyle ?? DEFAULT_CAPTION_STYLE,
  fontFamily: raw.fontFamily ?? DEFAULT_CAPTION_FONT_FAMILY,
  captionPosition: raw.captionPosition ?? DEFAULT_CAPTION_POSITION,
  fontSize: raw.fontSize ?? DEFAULT_CAPTION_FONT_SIZE,
  fadeInOut: raw.fadeInOut ?? DEFAULT_FADE_IN_OUT,
  segments: (raw.segments ?? []).map((segment) => ({
    ...segment,
    volume: segment.volume ?? DEFAULT_CLIP_VOLUME,
  })),
  sfx: raw.sfx ?? [],
  bgm: raw.bgm
    ? {
        ...raw.bgm,
        fadeInSeconds: raw.bgm.fadeInSeconds ?? 0,
        fadeOutSeconds: raw.bgm.fadeOutSeconds ?? 0,
      }
    : null,
  styleReferenceApplied: raw.styleReferenceApplied ?? false,
  styleReferences: raw.styleReferences ?? (raw.styleReference ? [raw.styleReference] : []),
  styleReference: undefined,
  editTemplateId: raw.editTemplateId ?? null,
  materialImages: raw.materialImages ?? [],
  generateMissingImages: raw.generateMissingImages ?? true,
  autoEditRequest: raw.autoEditRequest ?? "",
  cutKeepRanges: raw.cutKeepRanges ?? null,
  hook: raw.hook ?? null,
  cta: raw.cta ?? null,
  globalOverlays: raw.globalOverlays ?? null,
  globalImages: raw.globalImages ?? null,
  globalShapes: raw.globalShapes ?? null,
  framing: raw.framing ?? null,
  narrationVoice: raw.narrationVoice,
  muteOriginalUnderNarration: raw.muteOriginalUnderNarration ?? false,
});

/** 保存されているプロジェクトを読み込む。無ければnull(SSR/壊れたデータの場合もnull)。 */
export const loadProject = (): VideoProject | null => {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isVideoProjectLike(parsed) ? normalizeProject(parsed) : null;
  } catch {
    return null;
  }
};

/** JSON文字列からプロジェクトを復元する(エクスポート/インポート機能用)。無効なら null。 */
export const parseProjectJson = (json: string): VideoProject | null => {
  try {
    const parsed: unknown = JSON.parse(json);
    return isVideoProjectLike(parsed) ? normalizeProject(parsed) : null;
  } catch {
    return null;
  }
};

export const saveProject = (project: VideoProject): void => {
  try {
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(project));
  } catch {
    // 保存容量の超過等は自動保存が使えないだけなので無視する
  }
};

export const clearProject = (): void => {
  try {
    window.localStorage.removeItem(PROJECT_STORAGE_KEY);
  } catch {
    // 無視してよい
  }
};

/** アップロード済み動画をブラウザで直接再生するためのURL(public/配下の静的パス)。 */
export const projectVideoUrl = (videoPath: string): string => `/${videoPath}`;

/**
 * 字幕を話に合わせて見せるか。選んでいなければ、話している区間が分かっている時(自動編集で調べた時)だけ光らせる
 * (分からない時に光らせると、クリップの長さで割り振るだけになり、話とずれやすいため)。
 */
export const resolveWordSync = (mode: WordSyncMode | undefined, spans: VideoProject["speechSpans"]): WordSyncMode =>
  mode ?? (spans && spans.length > 0 ? "highlight" : "none");

/** 字幕を強調したクリップに付けた効果音を、完成動画の秒数に置く。 */
const emphasisSfx = (segments: ProjectSegment[]) => {
  let start = 0;
  return segments.flatMap((segment) => {
    const clipStart = start;
    start += Math.max(segment.durationInSeconds, 0.3);
    const id = segment.emphasisSfxPresetId;
    // 「exact:<置き場所>」は、手本から切り出した効果音をそのまま鳴らす(手元の効果音集は探さない)
    if (id?.startsWith("exact:")) return [{ src: id.slice("exact:".length), label: "手本の効果音", startFromSeconds: clipStart, volume: 1 }];
    const preset = id ? SFX_PRESETS.find((p) => p.id === id) : undefined;
    return preset ? [{ src: preset.src, label: preset.label, startFromSeconds: clipStart, volume: 1 }] : [];
  });
};

/**
 * 編集状態(クリップ・スタイル・SE/BGM)からレンダー用のStandardVideoPropsを組み立てる。
 * 編集画面(未保存の最新state)と書き出し画面(localStorageから読み込んだVideoProject)の
 * 両方から同じ形で呼べるよう、個別フィールドを受け取る形にしている。
 */
/** 字幕のある高さ(%)のおよそ(2行ぶん)。字幕の高さを決めていない時は undefined。 */
const CAPTION_BAND_PERCENT = 9;
const captionBandOf = (captionYPercent: number | undefined, layout: CaptionLayout | undefined) =>
  layout?.centerPercent !== undefined && captionYPercent !== undefined
    ? { top: layout.centerPercent - CAPTION_BAND_PERCENT / 2, bottom: layout.centerPercent + CAPTION_BAND_PERCENT / 2 }
    : layout?.bottomPercent !== undefined && captionYPercent !== undefined
    ? { top: layout.bottomPercent - CAPTION_BAND_PERCENT, bottom: layout.bottomPercent }
    : captionYPercent !== undefined
      ? { top: captionYPercent, bottom: captionYPercent + CAPTION_BAND_PERCENT }
      : undefined;

export const buildStandardVideoProps = (params: {
  videoPath: string;
  segments: ProjectSegment[];
  primaryColor: string;
  captionStyle: CaptionStyle;
  fontFamily: CaptionFontFamily;
  captionPosition: CaptionPosition;
  fontSize: CaptionFontSize;
  fadeInOut: boolean;
  sfxClips: ProjectSfxClip[];
  bgm: ProjectBgm | null;
  hook?: VideoProject["hook"];
  cta?: VideoProject["cta"];
  globalOverlays?: VideoProject["globalOverlays"];
  globalImages?: VideoProject["globalImages"];
  globalShapes?: VideoProject["globalShapes"];
  framing?: VideoProject["framing"];
  muteOriginalUnderNarration?: boolean;
  captionTextStyleId?: string;
  captionFontPinned?: boolean;
  captionYPercent?: number;
  captionLayout?: CaptionLayout;
  videoAdjust?: VideoAdjust;
  keywordHighlights?: VideoProject["keywordHighlights"];
  speechSpans?: VideoProject["speechSpans"];
  captionWordSync?: WordSyncMode;
  captionWordHighlightColor?: string;
}): StandardVideoProps => {
  // 元の音を消すスイッチがONのとき、AIナレーションが付いているクリップだけ元の音量を0にする。
  // クリップの音量設定そのものは書き換えない(スイッチをOFFに戻せば元の音量に戻るように)。
  const narratedSegmentKeys = params.muteOriginalUnderNarration
    ? new Set(params.sfxClips.flatMap((clip) => (clip.narrationSegmentKey ? [clip.narrationSegmentKey] : [])))
    : new Set<string>();
  // 字幕以外の置く物は、編集画面のガイドの内側の線(四方10%)からはみ出さないよう、まとめて寄せてから描く
  return fitIntoGuide({
    globalImages: params.globalImages && params.globalImages.length > 0 ? params.globalImages : undefined,
    globalShapes: params.globalShapes && params.globalShapes.length > 0 ? params.globalShapes : undefined,
    framing: params.framing ?? undefined,
    speechSpans: params.speechSpans && params.speechSpans.length > 0 ? params.speechSpans : undefined,
    globalOverlays: params.globalOverlays && params.globalOverlays.length > 0 ? params.globalOverlays : undefined,
    hook: params.hook ?? undefined,
    cta: params.cta ?? undefined,
    // segmentsの配列順=再生順(並べ替え機能でユーザーが変更できる)。
    // 元動画上の時刻順とは独立しているため、ここでは絶対にソートし直さない。
    clips: params.segments.map((segment) => ({
      src: params.videoPath,
      caption: segment.caption,
      // スキーマ側の下限(clip.durationInSeconds >= 0.3)を下回るクリップが
      // (文字起こし結果をkeepRangeで切り詰めた際の細切れ等で)保存されていると、
      // ここで弾かれないまま送信され書き出し時に検証エラーになるため、念のため底上げする。
      durationInSeconds: Math.max(segment.durationInSeconds, 0.3),
      startFromSeconds: segment.startFromSeconds,
      captionAnimation: segment.captionAnimation,
      volume: narratedSegmentKeys.has(segment.key) ? 0 : segment.volume,
      emphasisWords: segment.emphasisWords,
      captionWordColors: segment.captionWordColors,
      emphasisColor: segment.emphasisColor,
      captionAccentColor: segment.captionAccentColor,
      captionFontFamily: segment.captionFontFamily,
      captionGlowColor: segment.captionGlowColor,
      captionTextColor: segment.captionTextColor,
      zoom: segment.zoom,
      overlays: segment.overlays,
      images: segment.images,
      faceBox: segment.faceBox,
      clipCaptionPosition: segment.clipCaptionPosition,
      captionEmphasis: segment.captionEmphasis,
      clipTextStyleId: segment.clipTextStyleId,
      clipCaptionStyle: segment.clipCaptionStyle,
      clipFontSize: segment.clipFontSize,
    })),
    theme: {
      primaryColor: params.primaryColor,
      fontFamily: params.fontFamily,
      captionPosition: params.captionPosition,
      captionStyle: params.captionStyle,
      fontSize: params.fontSize,
      fadeInOut: params.fadeInOut,
      captionTextStyleId: params.captionTextStyleId,
      captionFontPinned: params.captionFontPinned,
      captionYPercent: params.captionYPercent,
      captionLayout: params.captionLayout,
      videoAdjust: params.videoAdjust,
      keywordHighlights: params.keywordHighlights?.filter((highlight) => highlight.word.trim().length > 0),
      captionWordSync: resolveWordSync(params.captionWordSync, params.speechSpans),
      captionWordHighlightColor: params.captionWordHighlightColor,
    },
    sfx: [
      ...params.sfxClips.map((clip) => ({
        src: clip.src,
        label: clip.label,
        startFromSeconds: clip.startFromSeconds,
        volume: clip.volume,
      })),
      // 字幕を強調したクリップの効果音は、クリップの頭で鳴らす(クリップを並べ替えても付いていくよう、ここで秒数を出す)
      ...emphasisSfx(params.segments),
    ].slice(0, MAX_SFX_CLIPS),
    bgm: params.bgm
      ? {
          src: params.bgm.src,
          volume: params.bgm.volume,
          fadeInSeconds: params.bgm.fadeInSeconds,
          fadeOutSeconds: params.bgm.fadeOutSeconds,
        }
      : undefined,
  }, captionBandOf(params.captionYPercent, params.captionLayout));
};
