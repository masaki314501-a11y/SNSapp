"use client";

import { FullscreenIcon, PauseIcon, PlayIcon, RedoIcon, SpeakerIcon, SpeakerOffIcon, UndoIcon } from "@/components/icons";
import { timecode } from "./timecode";

type Props = {
  fps: number;
  isPlaying: boolean;
  currentSeconds: number;
  totalSeconds: number;
  onTogglePlay: () => void;
  onStep: (frames: number) => void;
  onJumpEdit: (direction: 1 | -1) => void;
  onAddMarker: () => void;
  safeZone: boolean;
  onToggleSafeZone: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  onFullscreen: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** スマホ・タブレット: 字幕・素材・マーカーの一覧をシートで開く(パソコンは左の枠に出ているので出さない)。 */
  onOpenList?: () => void;
  /** カットの操作ボタン(場面を分ける・ここから使う 等)。パソコンでは再生の道具の横に並べる。 */
  children?: React.ReactNode;
  className?: string;
};

const Svg: React.FC<{ d: string }> = ({ d }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

/**
 * プログラムモニターの下の帯(Premiere Pro と同じ並び。2026-12-22 本実装)。
 * 左に今の時刻(時:分:秒:コマ)、真ん中に「前の切れ目・1コマ戻る・再生・1コマ進む・次の切れ目」、右に印・セーフゾーン・音・全画面・元に戻す。
 */
export const MonitorBar: React.FC<Props> = ({
  fps,
  isPlaying,
  currentSeconds,
  totalSeconds,
  onTogglePlay,
  onStep,
  onJumpEdit,
  onAddMarker,
  safeZone,
  onToggleSafeZone,
  isMuted,
  onToggleMute,
  onFullscreen,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenList,
  children,
  className,
}) => (
  <div className={`pp-monbar${className ? ` ${className}` : ""}`}>
    <span className="pp-tc" aria-label="今の時刻">
      {timecode(currentSeconds, fps)}
    </span>
    <span className="pp-tc-short" aria-hidden>
      {timecode(currentSeconds, fps).slice(3, 8)} / {timecode(totalSeconds, fps).slice(3, 8)}
    </span>
    <div className="pp-transport">
      <button type="button" className="pp-ib pp-desk" onClick={() => onJumpEdit(-1)} title="前の切れ目へ(↑)" aria-label="前の切れ目へ">
        <Svg d="M4 3v10M13 3L6 8l7 5z" />
      </button>
      <button type="button" className="pp-ib" onClick={() => onStep(-1)} title="1コマ戻る(←)" aria-label="1コマ戻る">
        <Svg d="M10 3L5 8l5 5" />
      </button>
      <button type="button" className="pp-ib pp-play" onClick={onTogglePlay} title="再生・停止(スペース)" aria-label={isPlaying ? "一時停止" : "再生"}>
        {isPlaying ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
      </button>
      <button type="button" className="pp-ib" onClick={() => onStep(1)} title="1コマ進む(→)" aria-label="1コマ進む">
        <Svg d="M6 3l5 5-5 5" />
      </button>
      <button type="button" className="pp-ib pp-desk" onClick={() => onJumpEdit(1)} title="次の切れ目へ(↓)" aria-label="次の切れ目へ">
        <Svg d="M12 3v10M3 3l7 5-7 5z" />
      </button>
    </div>
    {children ? <div className="pp-monbar-tools">{children}</div> : null}
    <span className="pp-grow" />
    {onOpenList ? (
      <button type="button" className="pp-ib pp-list-btn" onClick={onOpenList} aria-label="字幕・素材・印の一覧" title="字幕・素材・印の一覧">
        <Svg d="M3 4h10M3 8h10M3 12h6" />
      </button>
    ) : null}
    <button type="button" className="pp-ib pp-desk" onClick={onAddMarker} title="今の秒に印を付ける(M)" aria-label="印を付ける">
      <Svg d="M4 2h8v8l-4 4-4-4z" />
    </button>
    <button
      type="button"
      className={`pp-ib pp-desk${safeZone ? " on" : ""}`}
      onClick={onToggleSafeZone}
      title="セーフゾーン(SNSのボタンや説明文に隠れる所)を出す"
      aria-label="セーフゾーン"
      aria-pressed={safeZone}
    >
      <Svg d="M2 2h12v12H2zM5 4h6v7H5z" />
    </button>
    <button type="button" className="pp-ib" onClick={onToggleMute} aria-label={isMuted ? "ミュート解除" : "ミュート"}>
      {isMuted ? <SpeakerOffIcon size={16} /> : <SpeakerIcon size={16} />}
    </button>
    <button type="button" className="pp-ib pp-desk" onClick={onFullscreen} aria-label="全画面で見る">
      <FullscreenIcon size={16} />
    </button>
    <button type="button" className="pp-ib" onClick={onUndo} disabled={!canUndo} title="元に戻す(⌘Z)" aria-label="元に戻す">
      <UndoIcon size={16} />
    </button>
    <button type="button" className="pp-ib" onClick={onRedo} disabled={!canRedo} title="やり直す(⇧⌘Z)" aria-label="やり直す">
      <RedoIcon size={16} />
    </button>
    <span className="pp-dur pp-desk">{timecode(totalSeconds, fps)}</span>
  </div>
);
