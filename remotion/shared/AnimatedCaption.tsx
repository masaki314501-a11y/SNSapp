import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { getCaptionAnimationStyle } from "./captionAnimations";
import { ensureCaptionFontLoaded, plainCaptionFontWeight } from "./font";
import type {
  CaptionAnimation,
  CaptionEmphasis,
  CaptionFontFamily,
  CaptionFontSize,
  CaptionLayout,
  CaptionPosition,
  CaptionStyle,
} from "./schema";
import { CAPTION_FONT_SIZE_SCALE, resolveFontFamilyStack } from "./schema";
import { LINE_STYLE, breakIntoLines, longestUnbreakableEm, phraseEnds } from "./textWrap";
import { withOuterStroke } from "./outerStroke";
import { StyledText, roundStrokeShadow, type StyledTextPart } from "./StyledText";
import { currentPhraseRange, type WordSyncMode } from "./wordSync";
import { findTextStylePreset } from "./textStylePresets";
import { VIDEO_HEIGHT } from "./constants";

type Props = {
  text: string;
  accentColor: string;
  animation: CaptionAnimation;
  /** pill=アクセントカラーの角丸背景、outline=背景無しの白文字+黒縁取り */
  captionStyle?: CaptionStyle;
  fontFamily?: CaptionFontFamily;
  position?: CaptionPosition;
  /** 字幕の上端を、画面の上からこの%の高さに固定する(指定時はpositionより優先)。 */
  yPercent?: number;
  /** 字幕の横の位置・幅・文字の色(見た目の手本の型に合わせる時)。省略時は真ん中・画面の74%まで・白い文字。 */
  layout?: CaptionLayout;
  fontSize?: CaptionFontSize;
  /** テロップ中で色を変えて大きく見せる単語。 */
  emphasisWords?: string[];
  emphasisColor?: string;
  /** 文字の周りの光(にじみ)の色。省略時は黒い影。 */
  glowColor?: string;
  /** このクリップの字幕の文字スタイル(textStylePresets.tsのid)。指定時はcaptionStyle・配色の代わりにこれで描く。 */
  textStyleId?: string;
  /** 文字スタイルを選んでいても、書体はスタイルの物ではなくfontFamilyを使う(本人がフォントを選び直した時)。 */
  fontPinned?: boolean;
  /** 重大ワード(全クリップ共通)。言葉ごとに色を決めて、大きく見せる。 */
  keywordHighlights?: { word: string; color: string }[];
  /** 大きさは変えずに色だけ変える言葉(手本の字幕の大事な言葉)。 */
  wordColors?: { word: string; color: string }[];
  /** このクリップの字幕の強調(帯・書体・色。本人が選ぶ)。 */
  emphasis?: CaptionEmphasis;
  /** 話している言葉に合わせて見せるか、そのための「話している区間」(クリップの先頭からの秒数)と光らせる色。 */
  wordSync?: WordSyncMode;
  speechSpans?: [number, number][];
  wordHighlightColor?: string;
};

/**
 * テロップ文字列を強調単語の出現位置で区切る。長い単語から優先して当てることで、
 * 「3倍」と「3」のように片方がもう片方を含む場合も長い方が強調される。
 */
const splitByEmphasis = (text: string, words: string[]): { text: string; emphasized: boolean }[] => {
  const targets = [...new Set(words.map((w) => w.trim()).filter((w) => w.length > 0))].sort(
    (a, b) => b.length - a.length
  );
  if (targets.length === 0) return [{ text, emphasized: false }];
  const escaped = targets.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(${escaped.join("|")})`, "g");
  return text
    .split(pattern)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, emphasized: targets.includes(part) }));
};

/** 今話している言葉を光らせる色の既定。白い字幕の中で目立つ黄色。 */
const DEFAULT_WORD_HIGHLIGHT_COLOR = "#FFE600";

/** 通常テロップの縁取りの太さ(字の大きさに対する倍。見える太さはこの半分)。2026-12-12 鈴木さん「少し太いから細く」で 0.18 → 0.15。 */
const PLAIN_CAPTION_STROKE_RATIO = 0.15;

/** 強調した字幕の文字の大きさ(倍)。 */
const EMPHASIZED_CAPTION_SCALE = 1.15;
/** シェイプテロップ(帯)の既定の色。白い帯に黒い文字。 */
const DEFAULT_BAND_COLOR = "#FFFFFF";
const DEFAULT_BAND_TEXT_COLOR = "#111111";

/**
 * 編集画面のガイドの内側の線(四方から10%)。字幕はこの線の中に収める(上司の編集画面のタイトルセーフ。内藤さん 11/30 の指示)。
 * 上・下に置く時の余白は、線(192px)より少し内側にする。
 */
const GUIDE_SIDE_PX = 1080 * 0.1;
const GUIDE_EDGE_PX = VIDEO_HEIGHT * 0.1;
const OFFSET_FROM_EDGE = Math.round(GUIDE_EDGE_PX + 8);
/** テロップの左右の余白(px)と、1行の最大幅。 */
// 字幕の幅は画面の74%まで(左右に140pxずつ空ける)。TikTokの右側のボタン(画面の右13%)に字幕がかからないように
// (以前は左右48pxで、長い字幕が右のボタンの下まで広がっていた)。
const CAPTION_SIDE_PADDING = 140;
const CAPTION_MAX_WIDTH_PX = 1080 - CAPTION_SIDE_PADDING * 2;
/** 強調する語の大きさ(倍)。 */
const EMPHASIS_SCALE = 1.25;

const POSITION_STYLE: Record<CaptionPosition, React.CSSProperties> = {
  top: { justifyContent: "flex-start", paddingTop: OFFSET_FROM_EDGE, paddingBottom: 0 },
  middle: { justifyContent: "center", paddingTop: 0, paddingBottom: 0 },
  bottom: { justifyContent: "flex-end", paddingTop: 0, paddingBottom: OFFSET_FROM_EDGE },
};

/**
 * カット/ランキングアイテム共通のテロップ表示。パターンに応じた出現アニメーションは
 * captionAnimations.ts に委譲する。
 */
export const AnimatedCaption: React.FC<Props> = ({
  text,
  accentColor,
  animation,
  captionStyle = "pill",
  fontFamily: baseFontFamily = "Noto Sans JP",
  position = "bottom",
  yPercent,
  layout,
  fontSize = "medium",
  emphasisWords,
  emphasisColor = "#FFE600",
  glowColor,
  textStyleId,
  fontPinned = false,
  keywordHighlights,
  wordColors: plainWordColors,
  emphasis,
  wordSync = "none",
  speechSpans = [],
  wordHighlightColor = DEFAULT_WORD_HIGHLIGHT_COLOR,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const { transform, opacity, clipPath, filter } = getCaptionAnimationStyle(animation, frame, fps);
  // 強調で文字スタイルを選んだ時はそれを、無ければ全体の字幕の文字スタイルを使う。帯を敷く時は帯の見た目が優先。
  const preset = emphasis?.band ? undefined : findTextStylePreset(emphasis?.textStyleId ?? textStyleId);
  // 書体: 強調で選んだ書体 → (フォントを選び直していれば)選んだフォント → 文字スタイルの書体 → 全体のフォント
  const fontFamily = emphasis?.fontFamily ?? (fontPinned ? baseFontFamily : (preset?.fontFamily ?? baseFontFamily));
  // 選択されているフォントだけを遅延読み込みする(全書体を毎回読み込むのは無駄が大きいため)。
  void ensureCaptionFontLoaded(fontFamily);

  if (!text.trim()) {
    // 発話が無い無音区間はテロップを表示しない(pillスタイルの空の背景ボックスが
    // 出てしまうのを防ぐ)。
    return null;
  }

  const fontFamilyStack = resolveFontFamilyStack(fontFamily);
  // 字幕の横の範囲(px)。型で横の位置・幅を決めた時は、その中心・幅にする(画面からはみ出さないよう左右の余白は0以上)
  const baseTextColor = layout?.textColor ?? "white";
  const maxWidthPx = layout?.maxWidthPercent !== undefined ? (layout.maxWidthPercent / 100) * 1080 : CAPTION_MAX_WIDTH_PX;
  const centerPx = layout?.xPercent !== undefined ? (layout.xPercent / 100) * 1080 : 540;
  const sidePadding =
    layout?.xPercent !== undefined || layout?.maxWidthPercent !== undefined
      ? { left: Math.max(GUIDE_SIDE_PX, centerPx - maxWidthPx / 2), right: Math.max(GUIDE_SIDE_PX, 1080 - centerPx - maxWidthPx / 2) }
      : { left: CAPTION_SIDE_PADDING, right: CAPTION_SIDE_PADDING };
  const wantedScale = CAPTION_FONT_SIZE_SCALE[fontSize] * (layout?.sizeScale ?? 1) * (emphasis ? (emphasis.scale ?? EMPHASIZED_CAPTION_SCALE) : 1);
  // 途中で改行できない語(カタカナの語など)が1行に入らない時は、入る大きさまで字を小さくする
  // 1行の幅(帯・板の字幕は、帯の内側の余白の分だけ狭い。下の行分けと同じ幅)
  const usableWidthPx = Math.min(maxWidthPx, 1080 - sidePadding.left - sidePadding.right) - (emphasis?.band || captionStyle === "pill" ? 64 : 0);
  const longestEm = longestUnbreakableEm(text.replace(/\n/g, ""));
  const fittedScale = longestEm > 0 ? Math.min(wantedScale, usableWidthPx / (longestEm * 48)) : wantedScale;
  // 2行に入らない時は、字を少し(最大2割)小さくして2行に入れる(「結構/ガミースマイル/の人」のような3行にしない)
  const sizeScale =
    [1, 0.93, 0.87, 0.8]
      .map((ratio) => fittedScale * ratio)
      .find((scale) => breakIntoLines(text, 48 * scale, usableWidthPx).length <= Math.max(2, text.split("\n").length)) ?? fittedScale;
  // 色を変える語: このクリップで選んだ強調する語と、全体の重大ワード(言葉ごとの色)。
  const wordColors = new Map<string, string>();
  for (const word of emphasisWords ?? []) if (word.trim()) wordColors.set(word.trim(), emphasisColor);
  for (const highlight of keywordHighlights ?? []) if (highlight.word.trim()) wordColors.set(highlight.word.trim(), highlight.color);
  // 大きくする語(強調する語・重大ワード)。色だけ変える語(手本の字幕の大事な言葉)は大きくしない
  const scaledWords = [...wordColors.keys()];
  for (const item of plainWordColors ?? []) if (item.word.trim() && !wordColors.has(item.word.trim())) wordColors.set(item.word.trim(), item.color);
  const highlightWords = [...wordColors.keys()];

  const textStyle: React.CSSProperties = emphasis?.band
    ? {
        // シェイプテロップ: 字幕の後ろに帯を敷き、帯の上に縁取りなしの文字を置く
        display: "inline-block",
        backgroundColor: emphasis.bandColor ?? DEFAULT_BAND_COLOR,
        color: emphasis.textColor ?? DEFAULT_BAND_TEXT_COLOR,
        fontFamily: fontFamilyStack,
        fontSize: 46 * sizeScale,
        fontWeight: 900,
        padding: "14px 30px",
        borderRadius: 10,
        lineHeight: 1.35,
        boxShadow: "0 6px 18px rgba(0,0,0,0.35)",
      }
    : captionStyle === "outline"
      ? {
          display: "inline-block",
          color: emphasis?.textColor ?? baseTextColor,
          // 縁取りの内側半分は文字に隠れるので、見える太さはこの半分(文字の約9%)。以前の2.5px固定では
          // 細すぎて、ショート動画でよく見る太い縁取りの字幕にならなかった。
          // 完全模倣で手本から縁の太さを測った時は、ふつうの字幕だけその倍率にする(layout.strokeScale。無ければいつもの太さ)
          WebkitTextStroke: `${Math.round(48 * sizeScale * 0.18 * (emphasis ? 1 : (layout?.strokeScale ?? 1)))}px ${emphasis?.strokeColor ?? accentColor}`,
          paintOrder: "stroke fill",
          fontFamily: fontFamilyStack,
          fontSize: 48 * sizeScale,
          fontWeight: 900,
          lineHeight: 1.35,
          textShadow: glowColor
            ? `0 0 ${Math.round(48 * sizeScale * 0.2)}px ${glowColor}, 0 0 ${Math.round(48 * sizeScale * 0.45)}px ${glowColor}`
            : !emphasis && layout?.textShadow
              ? layout.textShadow
              : "0 4px 12px rgba(0,0,0,0.5)",
        }
      : {
          display: "inline-block",
          backgroundColor: accentColor,
          color: emphasis?.textColor ?? baseTextColor,
          fontFamily: fontFamilyStack,
          fontSize: 44 * sizeScale,
          fontWeight: 800,
          // 手本の板の高さがある時は、1行の字が板の真ん中に来る余白にする
          padding: layout?.boxWidthPercent
            ? `${Math.max(16, Math.round((((layout.boxHeightPercent ?? 0) / 100) * VIDEO_HEIGHT - 44 * sizeScale * 1.35) / 2))}px 32px`
            : "16px 32px",
          borderRadius: layout?.boxRadiusPx ?? 16,
          lineHeight: 1.35,
          // 手本の板は、字の長さに関係なく同じ幅で、影が無い
          ...(layout?.boxWidthPercent ? { width: (layout.boxWidthPercent / 100) * 1080, boxSizing: "border-box" as const } : { boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }),
        };
  const fontSizePx = preset ? 48 * sizeScale : Number(textStyle.fontSize);
  const hasBox = !preset && (emphasis?.band || captionStyle === "pill");
  const lines = breakIntoLines(text, fontSizePx, Math.min(maxWidthPx, 1080 - sidePadding.left - sidePadding.right) - (hasBox ? 64 : 0), highlightWords, scaledWords.length > 0 ? EMPHASIS_SCALE : 1);
  // 話に合わせる時の、今話している言葉のかたまり(全行をつないだ文字の位置)。
  const current =
    wordSync === "none"
      ? null
      : currentPhraseRange(lines.join(""), speechSpans, durationInFrames / fps, frame / fps);
  // 順に出す時は、話し始める前でも最初のかたまりだけは出しておく(字幕の枠だけが先に出て空にならないように)
  const revealEnd = wordSync === "reveal" ? (current?.end ?? phraseEnds(lines.join(""))[0] ?? 0) : Infinity;
  // 各行の頭が、全行をつないだ文字の何文字目か
  const lineStarts = lines.map((_, index) => lines.slice(0, index).join("").length);
  const lineParts: StyledTextPart[][] = lines.map((line, lineIndex) => {
    const parts: StyledTextPart[] = [];
    let offset = lineStarts[lineIndex];
    for (const part of splitByEmphasis(line, highlightWords)) {
      const base: StyledTextPart = part.emphasized
        ? { text: part.text, color: wordColors.get(part.text), ...(scaledWords.includes(part.text) ? { scale: EMPHASIS_SCALE } : {}) }
        : { text: part.text };
      // 今話しているかたまり・まだ話していない所の境目で区切り、それぞれに見せ方を付ける
      const cuts = [0, part.text.length];
      for (const boundary of [current?.start, current?.end, revealEnd]) {
        if (boundary !== undefined && boundary > offset && boundary < offset + part.text.length) cuts.push(boundary - offset);
      }
      const sorted = [...new Set(cuts)].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length - 1; i++) {
        const from = offset + sorted[i];
        const isCurrent = wordSync === "highlight" && current !== null && from >= current.start && from < current.end;
        parts.push({
          ...base,
          text: part.text.slice(sorted[i], sorted[i + 1]),
          // 重大ワード・強調する語の色はそのまま。それ以外の今話している言葉だけ色を変える
          color: base.color ?? (isCurrent ? wordHighlightColor : undefined),
          hidden: from >= revealEnd || undefined,
        });
      }
      offset += part.text.length;
    }
    return parts;
  });

  // ふつうの字幕の縁取りを層に分けて描くか(光らせない・強調でない・帯でない縁取りの字幕)。影は一番下、縁はその上で角を丸くする。
  const layeredOutline =
    !preset && captionStyle === "outline" && !emphasis && !glowColor
      ? {
          color: accentColor,
          // -webkit-text-stroke は内側半分が字に隠れていたので、見えていた太さ(半分)を縁の太さにする
          widthPx: Math.round(48 * sizeScale * PLAIN_CAPTION_STROKE_RATIO * (layout?.strokeScale ?? 1)) / 2,
          shadow: layout?.textShadow ?? "0 4px 12px rgba(0,0,0,0.5)",
        }
      : null;
  const { WebkitTextStroke: _stroke, paintOrder: _order, textShadow: _shadow, ...outlineBase } = textStyle;
  // 通常テロップだけ、字の太さを1段階細くする(強調テロップ・タイトルは 900 のまま)
  const layeredBase = { ...outlineBase, fontWeight: plainCaptionFontWeight(fontFamily) };
  const renderPlainLines = (edge: boolean) =>
    lineParts.map((parts, lineIndex) => (
      <span key={lineIndex} style={LINE_STYLE}>
        {parts.map((part, i) =>
          part.color || part.scale || part.hidden ? (
            <span
              key={i}
              style={{
                color: edge ? undefined : part.color,
                fontSize: part.scale ? `${part.scale}em` : undefined,
                visibility: part.hidden ? "hidden" : undefined,
              }}
            >
              {part.text}
            </span>
          ) : (
            <React.Fragment key={i}>{part.text}</React.Fragment>
          )
        )}
      </span>
    ));

  return (
    <AbsoluteFill
      style={{
        ...(layout?.centerPercent !== undefined && yPercent !== undefined
          ? {
              justifyContent: "center",
              paddingTop: (Math.max(0, 2 * layout.centerPercent - 100) / 100) * VIDEO_HEIGHT,
              paddingBottom: (Math.max(0, 100 - 2 * layout.centerPercent) / 100) * VIDEO_HEIGHT,
            }
          : layout?.bottomPercent !== undefined && yPercent !== undefined
          ? { justifyContent: "flex-end", paddingTop: 0, paddingBottom: Math.max(GUIDE_EDGE_PX, ((100 - layout.bottomPercent) / 100) * VIDEO_HEIGHT) }
          : yPercent !== undefined
          ? { justifyContent: "flex-start", paddingTop: Math.max(GUIDE_EDGE_PX, (yPercent / 100) * VIDEO_HEIGHT), paddingBottom: 0 }
          : POSITION_STYLE[position]),
        alignItems: "center",
        paddingLeft: sidePadding.left,
        paddingRight: sidePadding.right,
      }}
    >
      <div style={{ transform, opacity, filter: withOuterStroke(filter, emphasis?.outerStroke), maxWidth: "100%", textAlign: "center" }}>
        {preset ? (
          <span style={{ display: "inline-block", clipPath }}>
            <StyledText preset={preset} fontSizePx={fontSizePx} lines={lineParts} fontFamily={fontFamily} />
          </span>
        ) : layeredOutline ? (
          // ふつうの字幕(縁取り): 下から「影 → 白い縁(角が丸い) → 字の塗り」の順に重ねる(2026-12-08 鈴木さん)。
          // -webkit-text-stroke と text-shadow を同じ字に付けると、塗りの影が縁の上に描かれて字がくすみ、縁の角も尖っていた。
          <span lang="ja" style={{ position: "relative", display: "inline-block", clipPath }}>
            <span
              aria-hidden
              style={{
                ...layeredBase,
                position: "absolute",
                inset: 0,
                color: layeredOutline.color,
                textShadow: roundStrokeShadow(layeredOutline.color, layeredOutline.widthPx),
                filter: `drop-shadow(${layeredOutline.shadow})`,
              }}
            >
              {renderPlainLines(true)}
            </span>
            <span style={{ ...layeredBase, position: "relative", display: "block" }}>{renderPlainLines(false)}</span>
          </span>
        ) : (
          // 改行位置はbreakIntoLinesで決め、1行ずつ描く(自動編集が意味の切れ目に入れた改行も守る)
          <span lang="ja" style={{ ...textStyle, clipPath }}>
            {lineParts.map((parts, lineIndex) => (
              <span key={lineIndex} style={LINE_STYLE}>
                {parts.map((part, i) =>
                  part.color || part.scale || part.hidden ? (
                    <span
                      key={i}
                      style={{
                        color: part.color,
                        fontSize: part.scale ? `${part.scale}em` : undefined,
                        visibility: part.hidden ? "hidden" : undefined,
                      }}
                    >
                      {part.text}
                    </span>
                  ) : (
                    <React.Fragment key={i}>{part.text}</React.Fragment>
                  )
                )}
              </span>
            ))}
          </span>
        )}
      </div>
    </AbsoluteFill>
  );
};
