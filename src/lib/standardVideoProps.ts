/**
 * 編集状態から書き出し用の StandardVideoProps を組み立てる関数(buildStandardVideoProps)と、その手助け。
 * videoProject.ts は画面用("use client")なので、サーバー(手本の再現テスト reproTest.ts など)からも呼べるよう、ここに分けて置く。
 * 2026-12-15: サーバーから "use client" のファイルの関数を呼ぶと「buildStandardVideoProps is on the client」で止まり、
 * アプリの中の再現テストが「型を使えません」になっていたため分けた。
 */
import type { CaptionFontFamily, CaptionFontSize, CaptionLayout, CaptionPosition, CaptionStyle, VideoAdjust } from "@video/shared/schema";
import { MAX_SFX_CLIPS, type StandardVideoProps } from "@video/templates/standard/schema";
import type { WordSyncMode } from "@video/shared/wordSync";
import { fitIntoGuide } from "@/lib/editSteps/guide";
import { SFX_PRESETS } from "@/components/editor/audioPresets";
import type { ProjectBgm, ProjectSegment, ProjectSfxClip, VideoProject } from "@/lib/videoProject";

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
 * テロップが切り替わる秒(完成動画の上)。前のクリップと字幕の文が違うクリップの頭。
 * 字幕が消える所(空の字幕のクリップの頭)も切り替わりに数える。
 */
export const captionSwitchSeconds = (segments: ProjectSegment[]): number[] => {
  const switches: number[] = [];
  let start = 0;
  let previous: string | undefined;
  for (const segment of segments) {
    const text = segment.caption.trim();
    if (previous !== undefined && text !== previous) switches.push(start);
    previous = text;
    start += Math.max(segment.durationInSeconds, 0.3);
  }
  switches.push(start);
  return switches;
};

/**
 * 効果音を、鳴り始めた後の最初のテロップの切り替わりまでに消しきる(2026-12-15 内藤さん)。
 * 切り替わりの直前(0.05秒以内)に鳴り始めた音は、その次の切り替わりまで鳴らす。AIナレーションは切らない。
 */
export const withCaptionFadeOut = <T extends { startFromSeconds: number }>(clip: T, switches: number[]): T & { fadeOutEndSeconds?: number } => {
  const end = switches.find((seconds) => seconds > clip.startFromSeconds + 0.05);
  return end === undefined ? clip : { ...clip, fadeOutEndSeconds: end };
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
  const switches = captionSwitchSeconds(params.segments);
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
      // 字幕を出さない区切り(手本が箱を出している間など)は、文言を持ったまま描かない
      caption: segment.captionHidden ? "" : segment.caption,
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
      captionShiftPercent: segment.captionShiftPercent,
      captionFitScale: segment.captionFitScale,
      captionEmphasis: segment.captionHidden ? undefined : segment.captionEmphasis,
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
      ...params.sfxClips.map((clip) => {
        const sound = { src: clip.src, label: clip.label, startFromSeconds: clip.startFromSeconds, volume: clip.volume };
        return clip.narrationSegmentKey ? sound : withCaptionFadeOut(sound, switches);
      }),
      // 字幕を強調したクリップの効果音は、クリップの頭で鳴らす(クリップを並べ替えても付いていくよう、ここで秒数を出す)
      ...emphasisSfx(params.segments).map((sound) => withCaptionFadeOut(sound, switches)),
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
