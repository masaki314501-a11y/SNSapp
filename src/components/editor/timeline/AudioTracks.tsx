"use client";

import { beginPointerDrag } from "./pointerDrag";
import { pixelsToSeconds, secondsToPixels } from "./timelineScale";
import { useAudioWaveform } from "./useAudioWaveform";
import { TOUCH_HOLD_MS, snapSeconds } from "@/components/editor/pp/timelineEdit";
import type { ProjectBgm, ProjectSfxClip } from "@/lib/videoProject";

const Waveform: React.FC<{ src: string; widthPx: number; heightPx: number }> = ({ src, widthPx, heightPx }) => {
  const bucketCount = Math.max(1, Math.round(widthPx / 2));
  const peaks = useAudioWaveform(src, bucketCount);
  if (peaks.length === 0) return null;
  const mid = heightPx / 2;
  const barWidth = widthPx / peaks.length;
  return (
    <svg className="editor-waveform" width={widthPx} height={heightPx} preserveAspectRatio="none">
      {peaks.map((peak, i) => {
        const h = Math.max(1, peak * heightPx);
        return <rect key={i} x={i * barWidth} y={mid - h / 2} width={Math.max(1, barWidth - 0.5)} height={h} />;
      })}
    </svg>
  );
};

type SfxTrackProps = {
  clips: ProjectSfxClip[];
  totalDurationSeconds: number;
  pixelsPerSecond: number;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onMove: (key: string, desiredStartSeconds: number) => void;
  /** 段の名前(効果音タブでは「効果音」、字幕タブではAIナレーションだけを出すので「AI音声」)。 */
  label?: string;
  /** 吸着(入の時だけ。動かしている効果音の key を渡すと、寄せる先と距離を返す)。2026-12-23 */
  snap?: ((exceptKey: string) => { targets: number[]; thresholdSeconds: number }) | null;
  /** ロック中は押しても選べず、動かない。名前の札を押すと切り替える。 */
  locked?: boolean;
  onToggleLock?: () => void;
  /** 左の素材の効果音を、この段へドラッグして落とした時(落とした所の秒)。 */
  onDropPreset?: (data: string, atSeconds: number) => void;
};

/** 左の素材の効果音をドラッグする時に載せる形(MediaBin と同じ名前を使う)。 */
export const SFX_PRESET_DRAG_TYPE = "application/x-sns-sfx-preset";

export const SfxTrack: React.FC<SfxTrackProps> = ({
  label = "効果音",
  clips,
  totalDurationSeconds,
  pixelsPerSecond,
  selectedKey,
  onSelect,
  onMove,
  snap,
  locked,
  onToggleLock,
  onDropPreset,
}) => {
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, clip: ProjectSfxClip) => {
    const originalStart = clip.startFromSeconds;
    beginPointerDrag(e, {
      touchHoldMs: TOUCH_HOLD_MS,
      onMove: (dx) => {
        const desired = Math.max(0, originalStart + pixelsToSeconds(dx, pixelsPerSecond));
        const snapping = dx === 0 ? null : (snap?.(clip.key) ?? null);
        onMove(clip.key, snapping ? snapSeconds(desired, snapping.targets, snapping.thresholdSeconds) : desired);
      },
      onClick: () => onSelect(clip.key),
    });
  };

  return (
    <div className={`editor-track editor-track-sfx${locked ? " locked" : ""}`}>
      <div
        className={`editor-track-label${onToggleLock ? " lockable" : ""}`}
        title={onToggleLock ? `${label}(押すと${locked ? "ロックを外します" : "ロックします"})` : undefined}
        onClick={onToggleLock}
        role={onToggleLock ? "button" : undefined}
        aria-pressed={onToggleLock ? Boolean(locked) : undefined}
      >
        {label}
      </div>
      <div
        className="editor-lane"
        style={{ width: secondsToPixels(totalDurationSeconds, pixelsPerSecond) }}
        onDragOver={(e) => {
          if (!onDropPreset || locked || !e.dataTransfer.types.includes(SFX_PRESET_DRAG_TYPE)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          const data = e.dataTransfer.getData(SFX_PRESET_DRAG_TYPE);
          if (!onDropPreset || locked || !data) return;
          e.preventDefault();
          const seconds = pixelsToSeconds(e.clientX - e.currentTarget.getBoundingClientRect().left, pixelsPerSecond);
          onDropPreset(data, Math.min(totalDurationSeconds, Math.max(0, seconds)));
        }}
      >
        {clips.map((clip) => {
          // SE単体の尺は不明(元ファイルの長さ)なので、波形が読み込まれるまでは既定幅で描画する。
          const widthPx = 96;
          const leftPx = secondsToPixels(clip.startFromSeconds, pixelsPerSecond);
          return (
            <div
              key={clip.key}
              className={`editor-clip-block sfx${selectedKey === clip.key ? " selected" : ""}`}
              style={{ left: leftPx, width: widthPx }}
              onPointerDown={(e) => handlePointerDown(e, clip)}
              title={clip.label}
            >
              <Waveform src={clip.src} widthPx={widthPx} heightPx={28} />
              <span className="editor-clip-caption">{clip.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

type BgmTrackProps = {
  bgm: ProjectBgm | null;
  totalDurationSeconds: number;
  pixelsPerSecond: number;
  isSelected: boolean;
  onSelect: () => void;
};

export const BgmTrack: React.FC<BgmTrackProps> = ({ bgm, totalDurationSeconds, pixelsPerSecond, isSelected, onSelect }) => {
  const widthPx = secondsToPixels(totalDurationSeconds, pixelsPerSecond);
  return (
    <div className="editor-track editor-track-bgm">
      <div className="editor-track-label">BGM</div>
      <div className="editor-lane" style={{ width: widthPx }}>
        {bgm ? (
          <div
            className={`editor-clip-block bgm${isSelected ? " selected" : ""}`}
            style={{ left: 0, width: Math.max(4, widthPx) }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect();
            }}
            title={bgm.label}
          >
            {bgm.fadeInSeconds > 0 ? (
              <div className="editor-clip-fade left" style={{ width: secondsToPixels(bgm.fadeInSeconds, pixelsPerSecond) }} />
            ) : null}
            {bgm.fadeOutSeconds > 0 ? (
              <div className="editor-clip-fade right" style={{ width: secondsToPixels(bgm.fadeOutSeconds, pixelsPerSecond) }} />
            ) : null}
            <Waveform src={bgm.src} widthPx={widthPx} heightPx={28} />
            <span className="editor-clip-caption">{bgm.label}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
};
