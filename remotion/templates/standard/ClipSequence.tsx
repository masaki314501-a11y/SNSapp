import React from "react";
import { AbsoluteFill } from "remotion";
import type { ClipProps } from "./schema";
import type { CaptionFontFamily, CaptionFontSize, CaptionLayout, CaptionPosition, CaptionStyle, VideoAdjust, VideoFraming } from "../../shared/schema";
import { CAPTION_FONT_SIZE_SCALE, resolveFontFamilyStack } from "../../shared/schema";
import { CAPTION_GLYPH_TOP_EM, VIDEO_HEIGHT } from "../../shared/constants";
import { TextOverlays } from "../../shared/TextOverlays";
import { ImageOverlays } from "../../shared/ImageOverlays";
import { MediaBackground } from "../../shared/MediaBackground";
import { AnimatedCaption } from "../../shared/AnimatedCaption";
import type { WordSyncMode } from "../../shared/wordSync";

type Props = ClipProps & {
  index: number;
  accentColor: string;
  captionStyle: CaptionStyle;
  fontFamily: CaptionFontFamily;
  captionPosition: CaptionPosition;
  fontSize: CaptionFontSize;
  /** 動画全体の画角(全クリップ共通)。 */
  framing?: VideoFraming;
  /** 字幕の文字スタイル(このクリップで使う物)と重大ワード(全クリップ共通)。 */
  captionTextStyleId?: string;
  /** 文字スタイルの書体より、選んだフォントを使うか。 */
  captionFontPinned?: boolean;
  /** 字幕の上端の高さ(%)。動画全体で固定する時だけ。 */
  captionYPercent?: number;
  /** 字幕の横の位置・幅・文字の色(見た目の手本の型に合わせる時)。 */
  captionLayout?: CaptionLayout;
  /** 映像の明るさ・コントラスト・彩度(光の補正)。 */
  videoAdjust?: VideoAdjust;
  keywordHighlights?: { word: string; color: string }[];
  /** 字幕を話に合わせて見せるか、元の動画で話している区間(元の動画の秒数)、光らせる色。 */
  wordSync?: WordSyncMode;
  speechSpans?: [number, number][];
  wordHighlightColor?: string;
  /**
   * 描く層。base=映像・テロップ・画像、text=強調テキストだけ。強調テキストを動画全体の画像・図形
   * (ランキングの枠など)より上に重ねるため、StandardVideoで層を分けて2回描く。
   */
  layer: "base" | "text";
  /** false=パターン1(文字に影を付けない)。TextOverlays を参照。 */
  objectShadow?: boolean;
};

/** 元の動画で話している区間のうち、このクリップに入る分を、クリップの先頭からの秒数にして返す。 */
/** このクリップだけ字幕を上下にずらす時の置き方(下の端・真ん中を固定した置き方も、同じだけずらす)。 */
const shiftLayout = (layout: CaptionLayout | undefined, shift: number | undefined): CaptionLayout | undefined => {
  if (!layout || !shift) return layout;
  return {
    ...layout,
    ...(layout.bottomPercent !== undefined ? { bottomPercent: Math.min(100, Math.max(0, layout.bottomPercent + shift)) } : {}),
    ...(layout.centerPercent !== undefined ? { centerPercent: Math.min(100, Math.max(0, layout.centerPercent + shift)) } : {}),
  };
};

/** このクリップだけ字幕を縮める(画面の物に重なる時に自動編集が書いた倍率。位置は動かさない。2026-12-21)。 */
const fitLayout = (layout: CaptionLayout | undefined, scale: number | undefined): CaptionLayout | undefined => {
  if (!scale || scale >= 1) return layout;
  return { ...(layout ?? {}), sizeScale: (layout?.sizeScale ?? 1) * scale };
};

/**
 * 上の端で置いた字幕(下の端・真ん中の固定が無い字幕)を縮めた時に下げる幅(%)。行の箱の上から字の上の端までも縮むので、
 * その減った分だけ下げて、1行目の字の上の端を縮めない字幕と同じ高さにそろえる(2026-12-31 MASAKIさん「この高さで統一」)。
 */
const fitTopShift = (layout: CaptionLayout | undefined, fontSize: CaptionFontSize, scale: number | undefined): number => {
  if (!scale || scale >= 1 || layout?.bottomPercent !== undefined || layout?.centerPercent !== undefined) return 0;
  const fontPx = 48 * CAPTION_FONT_SIZE_SCALE[fontSize] * (layout?.sizeScale ?? 1);
  return ((CAPTION_GLYPH_TOP_EM * fontPx * (1 - scale)) / VIDEO_HEIGHT) * 100;
};

const clipSpeechSpans = (
  spans: [number, number][] | undefined,
  startFromSeconds: number,
  durationInSeconds: number
): [number, number][] =>
  (spans ?? [])
    .filter(([a, b]) => b > startFromSeconds && a < startFromSeconds + durationInSeconds)
    .map(([a, b]) => [Math.max(0, a - startFromSeconds), Math.min(durationInSeconds, b - startFromSeconds)]);

/**
 * 本題パート(3-20秒)の1カット分。動画/プレースホルダー背景 + アニメーション付きテロップ。
 */
export const ClipSequence: React.FC<Props> = ({
  src,
  caption,
  startFromSeconds,
  index,
  accentColor,
  captionAnimation,
  captionStyle,
  fontFamily,
  captionPosition,
  fontSize,
  volume,
  emphasisWords,
  emphasisColor,
  captionWordColors,
  captionAccentColor,
  captionFontFamily,
  captionGlowColor,
  captionTextColor,
  zoom,
  overlays,
  images,
  clipCaptionPosition,
  captionShiftPercent,
  captionFitScale,
  clipCaptionStyle,
  clipFontSize,
  captionEmphasis,
  captionTextStyleId,
  captionFontPinned,
  captionYPercent,
  captionLayout,
  videoAdjust,
  keywordHighlights,
  wordSync,
  speechSpans,
  wordHighlightColor,
  durationInSeconds,
  framing,
  layer,
  objectShadow,
}) => {
  if (layer === "text") {
    return overlays && overlays.length > 0 ? (
      // パターン2の見た目は変えない(クリップごとの文字は、これまで通り札に影を足さない)
      <TextOverlays overlays={overlays} fontFamilyStack={resolveFontFamilyStack(fontFamily)} objectShadow={objectShadow === false ? false : undefined} />
    ) : null;
  }
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <MediaBackground
        src={src}
        startFromSeconds={startFromSeconds}
        index={index}
        placeholderLabel={`CLIP ${index + 1}(動画未設定)`}
        volume={volume}
        zoom={zoom}
        framing={framing}
        adjust={videoAdjust}
      />
      <AnimatedCaption
        text={caption}
        accentColor={captionAccentColor ?? accentColor}
        glowColor={captionGlowColor}
        animation={captionAnimation}
        captionStyle={clipCaptionStyle ?? captionStyle}
        fontFamily={captionFontFamily ?? fontFamily}
        position={clipCaptionPosition ?? captionPosition}
        // このクリップだけ位置を変えた時は、その位置(上・中央・下)を使う
        yPercent={clipCaptionPosition ? undefined : captionYPercent !== undefined && captionShiftPercent ? captionYPercent + captionShiftPercent : captionYPercent !== undefined ? captionYPercent + fitTopShift(captionLayout, clipFontSize ?? fontSize, captionFitScale) : captionYPercent}
        layout={fitLayout(shiftLayout(captionTextColor ? { ...captionLayout, textColor: captionTextColor } : captionLayout, clipCaptionPosition ? undefined : captionShiftPercent), captionFitScale)}
        fontSize={clipFontSize ?? fontSize}
        emphasisWords={emphasisWords}
        emphasisColor={emphasisColor}
        wordColors={captionWordColors}
        textStyleId={captionTextStyleId}
        // このクリップだけフォントを選んだ時は、文字スタイルの書体よりそちらを使う
        fontPinned={captionFontPinned || Boolean(captionFontFamily)}
        keywordHighlights={keywordHighlights}
        emphasis={captionEmphasis}
        wordSync={wordSync}
        speechSpans={clipSpeechSpans(speechSpans, startFromSeconds, durationInSeconds)}
        wordHighlightColor={wordHighlightColor}
      />
      {/* 強調テキストはlayer="text"で、動画全体の画像・図形より上に別に描く。 */}
      {images && images.length > 0 ? <ImageOverlays images={images} /> : null}
    </AbsoluteFill>
  );
};
