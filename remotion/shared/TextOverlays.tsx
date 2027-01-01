import React from "react";
import { AbsoluteFill, Easing, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { getCaptionAnimationStyle } from "./captionAnimations";
import { withOuterStroke } from "./outerStroke";
import type { TextOverlay } from "./schema";
import { LINE_STYLE, resolveOverlayLayout } from "./textWrap";
import { resolveFontFamilyStack } from "./schema";
import { ensureCaptionFontLoaded } from "./font";
import { StyledText, roundStrokeShadow } from "./StyledText";
import { findTextStylePreset } from "./textStylePresets";

/** 明るい色か(白・黄色など)。縁取りも帯も無い明るい文字は、明るい背景や画像の上で読めなくなる。 */
const isLightColor = (hex: string): boolean => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return false;
  const [r, g, b] = match.slice(1).map((value) => parseInt(value, 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.6;
};

type Props = {
  overlays: TextOverlay[];
  fontFamilyStack: string;
  /**
   * true=パターン2: 札(帯のある文字)と外側の線のあるタイトルにも、通常テロップと同じ影を一番後ろに付ける。
   * false=パターン1: どの文字にも影を付けない(2026-12-12 鈴木さん。光は影ではないので残す)。
   * 省略(表紙など、パターンの無い所): 帯も外側の線も無い文字だけに影を付ける。
   */
  objectShadow?: boolean;
};

/** パターン2でオブジェクトに付ける影(通常テロップと同じ値)。 */
const OBJECT_SHADOW = "0 4px 12px rgba(0,0,0,0.5)";

/** moveFromから今の位置へ動く時間(秒)。 */
const MOVE_SECONDS = 0.4;

const OverlayText: React.FC<{ overlay: TextOverlay; fontFamilyStack: string; objectShadow?: boolean }> = ({ overlay, fontFamilyStack, objectShadow }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const moveFrom = overlay.moveFrom;
  // 動いてくる文字は、出現アニメーションの代わりに位置・大きさの移動で出す。
  const { transform, opacity, clipPath, filter } = moveFrom
    ? { transform: undefined, opacity: undefined, clipPath: undefined, filter: undefined }
    : getCaptionAnimationStyle(overlay.animation, frame, fps);
  const layout = resolveOverlayLayout(overlay);
  // 縦書きは、1字ずつ行にして縦に並べる(2027-01-01: ブラウザーの中の書き出しが writing-mode を描かず、縦書きのタイトルが消えていた)。
  // 言葉ごとに色を変える物(parts)は行の数え方が変わるので、今までどおり writing-mode で描く
  const charColumn = Boolean(overlay.vertical) && !(overlay.parts && overlay.parts.length > 0);
  const lines = charColumn ? [...layout.lines.join("")] : layout.lines;
  const progress = moveFrom
    ? interpolate(frame, [0, Math.max(1, Math.round(MOVE_SECONDS * fps))], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      })
    : 1;
  const lerp = (from: number, to: number) => from + (to - from) * progress;
  const fontSizePx = moveFrom ? lerp(resolveOverlayLayout({ ...overlay, ...moveFrom }).fontSizePx, layout.fontSizePx) : layout.fontSizePx;
  const xPercent = moveFrom ? lerp(moveFrom.xPercent, layout.xPercent) : layout.xPercent;
  const yPercent = moveFrom ? lerp(moveFrom.yPercent, overlay.yPercent) : overlay.yPercent;
  const preset = findTextStylePreset(overlay.textStyleId);
  // この文字だけ書体を変える時は、その書体も読み込む(テロップの書体はテロップ側で読み込まれる)。
  if (overlay.fontFamily) void ensureCaptionFontLoaded(overlay.fontFamily);
  // 手本から測った外側の線がある時は、ぼかした影を付けない(外側の線は字を8方向にずらした影で描くので、ぼかした影まで
  // 外側の線の色で写り、字のまわりが白くかすんだ。手本のサブタイトルにはぼかした影は無い)
  const textShadow = overlay.glowColor
    ? `0 0 ${Math.round(fontSizePx * 0.18)}px ${overlay.glowColor}, 0 0 ${Math.round(fontSizePx * 0.4)}px ${overlay.glowColor}`
    : objectShadow === false || overlay.backgroundColor || overlay.outerStroke
      ? undefined
      : "0 6px 18px rgba(0,0,0,0.55)";
  // 縁取りも帯も無い明るい文字には黒い縁取りを付ける(明るい画像や白い背景の上でも読めるように)。
  const strokeColor =
    overlay.strokeColor ?? (!overlay.backgroundColor && isLightColor(overlay.color) ? "#000000" : undefined);

  // 縁のある文字(帯が無く、光らせない物)は、通常テロップと同じく層に分けて描く(2026-12-09 MASAKIさん)。
  // 下から「影 → 外側の線 → 縁(角が丸い) → 塗り」。1つの字に -webkit-text-stroke と text-shadow を付けると、
  // 塗りの影が縁の上に描かれ、縁の角も尖っていた。
  const edgeWidthPx = overlay.strokeWidthPx !== undefined ? overlay.strokeWidthPx : Math.max(3, Math.round(fontSizePx * 0.16)) / 2;
  const layered = !preset && strokeColor && !overlay.backgroundColor && !overlay.glowColor;
  const baseText: React.CSSProperties = {
    color: overlay.color,
    fontFamily: overlay.fontFamily ? resolveFontFamilyStack(overlay.fontFamily) : fontFamilyStack,
    fontStyle: overlay.italic ? "italic" : undefined,
    fontSize: fontSizePx,
    fontWeight: overlay.fontWeight ?? 900,
    // 1字ずつ縦に並べる時は、縦書きの字の送り(1字ぶん)に近づける
    lineHeight: charColumn ? 1.05 : 1.2,
  };
  // 上から下へ色の変わる塗り(背景を字の形に切り抜く)。縁・外側の線の層はそのまま
  const gradientFill: React.CSSProperties = overlay.fillGradient
    ? {
        backgroundImage: `linear-gradient(180deg, ${overlay.fillGradient.top}, ${overlay.fillGradient.bottom})`,
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
        color: "transparent",
        WebkitTextFillColor: "transparent",
      }
    : {};
  // edge: 縁の層(字の色は縁の色)。outer: 外側の線の層。どちらでもなければ塗りの層
  const renderLines = (layer: "fill" | "edge" | "outer") =>
    lines.map((line, index) => (
      <span key={index} style={LINE_STYLE}>
        {overlay.parts && overlay.parts.length > 0
          ? partsOfLine(overlay.parts, lines, index).map((part, i) => (
              <span
                key={i}
                style={
                  layer === "fill"
                    ? { color: part.color }
                    : layer === "edge" && part.strokeColor
                      ? { color: part.strokeColor, textShadow: roundStrokeShadow(part.strokeColor, edgeWidthPx) }
                      : undefined
                }
              >
                {part.text}
              </span>
            ))
          : line}
      </span>
    ));
  const layerStyle = (color: string, widthPx: number, shadow?: string): React.CSSProperties => ({
    ...baseText,
    position: "absolute",
    inset: 0,
    color,
    textShadow: roundStrokeShadow(color, widthPx),
    filter: shadow ? `drop-shadow(${shadow})` : undefined,
  });

  // パターン2: 札(帯のある文字)の一番後ろに影を付ける(出方の切り抜きで影が切れないよう、切り抜く箱の外側に付ける)
  const withObjectShadow = (value: string | undefined) =>
    objectShadow && overlay.backgroundColor && !preset ? [value && value !== "none" ? value : "", `drop-shadow(${OBJECT_SHADOW})`].filter(Boolean).join(" ") : value;

  return (
    <div
      style={{
        position: "absolute",
        left: `${xPercent}%`,
        top: `${yPercent}%`,
        // 位置は文字の中心で指定させているため、自分の大きさの半分だけ戻して中心を合わせる。
        // 画面端に寄せた指定でもはみ出しにくいよう、最大幅は画面の9割に抑える。
        transform: `translate(-50%, -50%) rotate(${overlay.rotationDeg}deg)`,
        // 位置を画面の右寄りにすると、絶対配置の箱の幅が「右端までの残り」に縮められ、収まる長さの文字でも
        // 途中で折り返されていた。文字の長さぶんの幅を取り、画面の9割を超える時だけ折り返す。
        width: "max-content",
        maxWidth: overlay.vertical ? undefined : "80%",
        writingMode: overlay.vertical && !charColumn ? "vertical-rl" : undefined,
        whiteSpace: overlay.vertical ? "nowrap" : undefined,
        textAlign: overlay.textAlign ?? "center",
      }}
    >
      <div style={{ transform, opacity, filter: withObjectShadow(layered ? filter : withOuterStroke(filter, overlay.outerStroke)) }}>
        {layered ? (
          <span lang="ja" style={{ position: "relative", display: "inline-block", clipPath }}>
            {overlay.outerStroke ? (
              // 外側の線も角を丸くする(以前は8方向にずらした影で、八角形の輪だった)。外側の線がある時は影を付けない(今までと同じ)
              <span aria-hidden style={layerStyle(overlay.outerStroke.color, edgeWidthPx + overlay.outerStroke.widthPx, objectShadow ? OBJECT_SHADOW : undefined)}>
                {renderLines("outer")}
              </span>
            ) : null}
            <span aria-hidden style={layerStyle(strokeColor, edgeWidthPx, textShadow)}>
              {renderLines("edge")}
            </span>
            <span style={{ ...baseText, position: "relative", display: "block", ...gradientFill }}>{renderLines("fill")}</span>
          </span>
        ) : preset ? (
          <span style={{ display: "inline-block", clipPath }}>
            <StyledText
              preset={preset}
              fontSizePx={fontSizePx}
              lines={lines}
              italic={overlay.italic}
              // この文字だけフォントを選んだ時は、文字スタイルの書体よりそちらを使う
              fontFamily={overlay.fontFamily ?? preset.fontFamily}
            />
          </span>
        ) : (
          <span
            lang="ja"
            style={{
              display: "inline-block",
              clipPath,
              color: overlay.color,
              backgroundColor: overlay.backgroundColor,
              padding: overlay.backgroundColor ? "0.12em 0.4em" : undefined,
              // 手本の帯(見出し「価格」・名前など)は角が四角(日韓・ランキングとも)。0.2emの丸い角は手本と違って見えた
              borderRadius: overlay.backgroundColor ? "0.04em" : undefined,
              // 縁取りは文字の内側半分が文字に隠れる(paintOrder: stroke fill)ので、見える太さはこの半分。
              // ショート動画でよく見る「太い縁取り」に合わせ、見える太さが文字の大きさの約8%になるようにする
              // (以前の文字の約3%では細く、完成動画の手本と比べて縁取りがほとんど見えなかった)。
              WebkitTextStroke: strokeColor
                ? `${overlay.strokeWidthPx !== undefined ? overlay.strokeWidthPx * 2 : Math.max(3, Math.round(fontSizePx * 0.16))}px ${strokeColor}`
                : undefined,
              paintOrder: "stroke fill",
              fontFamily: overlay.fontFamily ? resolveFontFamilyStack(overlay.fontFamily) : fontFamilyStack,
              fontStyle: overlay.italic ? "italic" : undefined,
              fontSize: fontSizePx,
              fontWeight: overlay.fontWeight ?? 900,
              lineHeight: charColumn ? 1.05 : 1.2,
              textShadow,
            }}
          >
            {/* 改行位置はresolveOverlayLayoutで決めた物を使い、1行ずつ描く(重なりの見積もりとも一致させる) */}
            {lines.map((line, index) => (
              <span key={index} style={LINE_STYLE}>
                {overlay.parts && overlay.parts.length > 0
                  ? partsOfLine(overlay.parts, lines, index).map((part, i) => (
                      <span
                        key={i}
                        style={{
                          color: part.color,
                          ...(part.strokeColor && strokeColor
                            ? { WebkitTextStroke: `${overlay.strokeWidthPx !== undefined ? overlay.strokeWidthPx * 2 : Math.max(3, Math.round(fontSizePx * 0.16))}px ${part.strokeColor}` }
                            : {}),
                        }}
                      >
                        {part.text}
                      </span>
                    ))
                  : line}
              </span>
            ))}
          </span>
        )}
      </div>
    </div>
  );
};

/**
 * 言葉ごとに色を変える文字(parts)を、改行した後の1行ぶんに切り分ける。
 * 行は文字をつなげた物の何文字目から何文字目かで数える(改行で消えた空白の分はずれないよう、行の頭を探して合わせる)。
 */
const partsOfLine = (
  parts: { text: string; color: string; strokeColor?: string }[],
  lines: string[],
  lineIndex: number
): { text: string; color: string; strokeColor?: string }[] => {
  const full = parts.map((part) => part.text).join("");
  let from = 0;
  for (let i = 0; i < lineIndex; i++) from = full.indexOf(lines[i], from) + lines[i].length;
  from = full.indexOf(lines[lineIndex], from);
  if (from < 0) return [{ text: lines[lineIndex], color: parts[0]?.color ?? "#FFFFFF", strokeColor: parts[0]?.strokeColor }];
  const to = from + lines[lineIndex].length;
  const out: { text: string; color: string; strokeColor?: string }[] = [];
  let at = 0;
  for (const part of parts) {
    const start = Math.max(from, at);
    const end = Math.min(to, at + part.text.length);
    if (end > start) out.push({ ...part, text: full.slice(start, end) });
    at += part.text.length;
  }
  return out;
};

/**
 * 字幕とは別に画面へ重ねる強調テキスト。表示タイミング(カット先頭からの秒数)ごとに
 * Sequenceで区切り、出現アニメーションはテロップと同じ仕組み(captionAnimations.ts)を使う。
 */
export const TextOverlays: React.FC<Props> = ({ overlays, fontFamilyStack, objectShadow }) => {
  const { fps, durationInFrames } = useVideoConfig();

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {overlays
        .filter((overlay) => overlay.text.trim().length > 0)
        .map((overlay, index) => {
          const from = Math.min(Math.round(overlay.startOffsetSeconds * fps), Math.max(0, durationInFrames - 1));
          const length =
            overlay.durationInSeconds !== undefined
              ? Math.max(1, Math.round(overlay.durationInSeconds * fps))
              : Math.max(1, durationInFrames - from);
          return (
            <Sequence key={index} from={from} durationInFrames={length} layout="none">
              <OverlayText overlay={overlay} fontFamilyStack={fontFamilyStack} objectShadow={objectShadow} />
            </Sequence>
          );
        })}
    </AbsoluteFill>
  );
};
