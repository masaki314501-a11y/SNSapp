import React from "react";
import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Sequence,
  Series,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
  type CalculateMetadataFunction,
} from "remotion";
import type { StandardVideoProps } from "./schema";
import { resolveClipSrc } from "../../shared/resolveSrc";
import { resolveFontFamilyStack } from "../../shared/schema";
import { ClipSequence } from "./ClipSequence";
import { Hook } from "../../shared/Hook";
import { CTA } from "../../shared/CTA";
import { TextOverlays } from "../../shared/TextOverlays";
import { ImageOverlays } from "../../shared/ImageOverlays";
import { ShapeOverlays } from "../../shared/ShapeOverlays";
import {
  CTA_DURATION_IN_SECONDS,
  HOOK_DURATION_IN_SECONDS,
  VIDEO_FPS,
} from "../../shared/constants";
import { getStandardVideoDurationInFrames } from "./duration";

export const calculateStandardVideoMetadata: CalculateMetadataFunction<
  StandardVideoProps
> = ({ props }) => {
  return {
    durationInFrames: getStandardVideoDurationInFrames(props),
    props,
  };
};

/** 次のクリップを何フレーム前から準備しておくか(理由はSeries.Sequenceのコメント参照)。 */
const PREMOUNT_FRAMES = VIDEO_FPS * 2;

/** パターン2でオブジェクトに付ける影。通常テロップの影(AnimatedCaption.tsx)と同じ値。 */
const OBJECT_SHADOW = "0 4px 12px rgba(0,0,0,0.5)";

// 全体フェードイン/アウトの長さ(フレーム数)。
const FADE_FRAMES = 15;
/** 効果音を、次のテロップに切り替わるまでに小さくしていく長さ(秒)。 */
const SFX_FADE_OUT_SECONDS = 0.3;

export const StandardVideo: React.FC<StandardVideoProps> = ({
  hook,
  clips,
  cta,
  theme,
  sfx,
  bgm,
  globalOverlays,
  globalImages,
  globalShapes,
  framing,
  speechSpans,
  objectShadow,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const filledShapes = (globalShapes ?? []).filter((shape) => shape.fillColor);
  const outlineShapes = (globalShapes ?? []).filter((shape) => !shape.fillColor);
  const fadeOpacity = theme.fadeInOut
    ? interpolate(
        frame,
        [0, FADE_FRAMES, Math.max(FADE_FRAMES, durationInFrames - FADE_FRAMES), durationInFrames],
        [0, 1, 1, 0],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      )
    : 1;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#000",
        fontFamily: resolveFontFamilyStack(theme.fontFamily),
        opacity: fadeOpacity,
      }}
    >
      <Series>
        {clips.map((clip, index) => (
          <Series.Sequence
            key={index}
            durationInFrames={Math.round(clip.durationInSeconds * VIDEO_FPS)}
            // 次のクリップの動画を、切り替わる少し前から裏で読み込み・頭出ししておく。
            // これが無いとクリップが切り替わった瞬間に読み込みが始まり、終わるまで再生が止まって待つため、
            // 処理の遅いiPhone/iPadのプレビューで「スペースや再生ボタンで再生すると途中で止まる」状態になっていた。
            premountFor={PREMOUNT_FRAMES}
          >
            <ClipSequence
              {...clip}
              index={index}
              accentColor={theme.primaryColor}
              captionStyle={theme.captionStyle}
              fontFamily={theme.fontFamily}
              captionPosition={theme.captionPosition}
              fontSize={theme.fontSize}
              framing={framing}
              captionTextStyleId={clip.clipTextStyleId ?? theme.captionTextStyleId}
              captionFontPinned={theme.captionFontPinned}
              captionYPercent={theme.captionYPercent}
              captionLayout={theme.captionLayout}
              videoAdjust={theme.videoAdjust}
              keywordHighlights={theme.keywordHighlights}
              wordSync={theme.captionWordSync}
              speechSpans={speechSpans}
              wordHighlightColor={theme.captionWordHighlightColor}
              layer="base"
            />
          </Series.Sequence>
        ))}
      </Series>

      {/* 塗りのある図形(比べる物を並べる白いカードなど)は、中に置く画像の下に敷く。 */}
      {/* パターン2(objectShadow)では、図形・画像をまとめた形の一番後ろに、通常テロップと同じ影を付ける(カードの中の絵の影がカードに落ちないよう、まとめて付ける) */}
      <AbsoluteFill style={objectShadow ? { filter: `drop-shadow(${OBJECT_SHADOW})` } : undefined}>
        {filledShapes.length > 0 ? <ShapeOverlays shapes={filledShapes} /> : null}
        {globalImages && globalImages.length > 0 ? <ImageOverlays images={globalImages} /> : null}
        {/* 線だけの図形(ランキングの枠・〇印など)は画像の上に重ね、枠に入れた画像の縁取りに見えるようにする。文字は図形より上。 */}
        {outlineShapes.length > 0 ? <ShapeOverlays shapes={outlineShapes} /> : null}
      </AbsoluteFill>

      {/* クリップごとの強調テキストは、動画全体の画像・図形に隠れないよう、それより上の層に描く。 */}
      <Series>
        {clips.map((clip, index) => (
          <Series.Sequence key={index} durationInFrames={Math.round(clip.durationInSeconds * VIDEO_FPS)} layout="none">
            <ClipSequence
              {...clip}
              index={index}
              accentColor={theme.primaryColor}
              captionStyle={theme.captionStyle}
              fontFamily={theme.fontFamily}
              captionPosition={theme.captionPosition}
              fontSize={theme.fontSize}
              objectShadow={objectShadow ?? false}
              layer="text"
            />
          </Series.Sequence>
        ))}
      </Series>
      {globalOverlays && globalOverlays.length > 0 ? (
        <TextOverlays overlays={globalOverlays} fontFamilyStack={resolveFontFamilyStack(theme.fontFamily)} objectShadow={objectShadow ?? false} />
      ) : null}

      {/* フック・CTAは尺を足さず、冒頭/末尾のカットの上に重ねる(Hook.tsx参照)。 */}
      {hook ? (
        <Sequence
          from={0}
          durationInFrames={Math.min(Math.round(HOOK_DURATION_IN_SECONDS * VIDEO_FPS), durationInFrames)}
        >
          <Hook
            headline={hook.headline}
            subline={hook.subline}
            accentColor={theme.primaryColor}
            captionPosition={theme.captionPosition}
          />
        </Sequence>
      ) : null}
      {cta ? (
        <Sequence
          from={Math.max(0, durationInFrames - Math.round(CTA_DURATION_IN_SECONDS * VIDEO_FPS))}
          durationInFrames={Math.min(Math.round(CTA_DURATION_IN_SECONDS * VIDEO_FPS), durationInFrames)}
        >
          <CTA text={cta.text} accentColor={theme.primaryColor} />
        </Sequence>
      ) : null}

      {bgm ? (
        <Audio
          src={resolveClipSrc(bgm.src)}
          volume={(bgmFrame) => {
            // フェード秒数分をフレーム数に変換し、動画尺の半分を超えないようクランプする
            // (短い動画でフェードイン/アウトの区間が重なって不自然にならないようにするため)。
            // フェード無し(0秒)の場合に区間の長さが0になりうるため、Remotionのinterpolate
            // (inputRangeの重複を許さない)ではなく単純な線形計算で求める。
            const fadeInFrames = Math.min(
              Math.round(bgm.fadeInSeconds * VIDEO_FPS),
              Math.floor(durationInFrames / 2)
            );
            const fadeOutFrames = Math.min(
              Math.round(bgm.fadeOutSeconds * VIDEO_FPS),
              Math.floor(durationInFrames / 2)
            );
            const fadeOutStartFrame = durationInFrames - fadeOutFrames;
            let fadeMultiplier = 1;
            if (fadeInFrames > 0 && bgmFrame < fadeInFrames) {
              fadeMultiplier = bgmFrame / fadeInFrames;
            } else if (fadeOutFrames > 0 && bgmFrame > fadeOutStartFrame) {
              fadeMultiplier = (durationInFrames - bgmFrame) / fadeOutFrames;
            }
            return bgm.volume * Math.min(Math.max(fadeMultiplier, 0), 1);
          }}
          loop
        />
      ) : null}

      {sfx?.map((clip, index) => {
        const from = Math.round(clip.startFromSeconds * VIDEO_FPS);
        // 次のテロップに切り替わるまでに、音を消しきる(最後の0.3秒で小さくする)
        const until = clip.fadeOutEndSeconds !== undefined ? Math.round(clip.fadeOutEndSeconds * VIDEO_FPS) - from : undefined;
        if (until !== undefined && until <= 0) return null;
        const fadeFrames = until !== undefined ? Math.max(1, Math.min(Math.round(SFX_FADE_OUT_SECONDS * VIDEO_FPS), until)) : 0;
        return (
          <Sequence key={index} from={from} durationInFrames={until} layout="none">
            <Audio
              src={resolveClipSrc(clip.src)}
              volume={(frame) => (until === undefined ? clip.volume : clip.volume * Math.min(Math.max((until - frame) / fadeFrames, 0), 1))}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
