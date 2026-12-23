"use client";

import { useEffect, useRef, useState } from "react";
import type { AudioPreset } from "@/components/editor/audioPresets";
import type { ProjectSegment } from "@/lib/videoProject";
import { segmentSpans, shortTime } from "./timecode";
import { SFX_PRESET_DRAG_TYPE } from "@/components/editor/timeline/AudioTracks";

export type LeftTab = "captions" | "media";

type Props = {
  tab: LeftTab;
  onTab: (tab: LeftTab) => void;
  segments: ProjectSegment[];
  currentSeconds: number;
  isPlaying: boolean;
  selectedKeys: Set<string>;
  onSeek: (seconds: number) => void;
  onSelectSegment: (key: string) => void;
  /** 字幕の文字を直し始めた時(元に戻すの履歴を1回だけ積む)。 */
  onEditBegin: () => void;
  onEditCaption: (key: string, caption: string) => void;
  sfxPresets: AudioPreset[];
  onAddSfx: (preset: AudioPreset) => void;
  canAddSfx: boolean;
  onAddImage: (file: File) => void;
  imageUploading: boolean;
  videoName: string;
  videoSeconds: number;
  className?: string;
};

/** 効果音の分類名(label は「分類: 音の名前」)。 */
const categoryOf = (preset: AudioPreset) => preset.label.split(":")[0] ?? "";
const nameOf = (preset: AudioPreset) => preset.label.split(":").slice(1).join(":").trim();

/**
 * 左の枠(Premiere Pro の「プロジェクト」パネルの位置。2026-12-22 本実装)。
 * 字幕: 字幕の一覧(秒・文字)。文字をさわると直せる。行を押すとその秒へ。再生中は今の字幕が光る(iPhone 版 Premiere と同じ)。
 * 素材: 元の動画・効果音(11分類48個)・画像を足す。「置く」で再生ヘッドの所に置く。
 * (マーカーは 2026-12-22 内藤さん「いらん」で消した)
 */
export const LeftPanel: React.FC<Props> = (props) => {
  const { tab, onTab } = props;
  return (
    <section className={`pp-panel pp-left${props.className ? ` ${props.className}` : ""}`} aria-label="字幕・素材">
      <div className="pp-tabs" role="tablist">
        {(
          [
            ["captions", "字幕"],
            ["media", "素材"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => onTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="pp-panel-body">{tab === "captions" ? <CaptionList {...props} /> : <MediaBin {...props} />}</div>
    </section>
  );
};

const CaptionList: React.FC<Props> = ({ segments, currentSeconds, isPlaying, selectedKeys, onSeek, onSelectSegment, onEditBegin, onEditCaption }) => {
  const spans = segmentSpans(segments);
  const nowRef = useRef<HTMLDivElement | null>(null);
  const nowKey = spans.find((span) => currentSeconds >= span.start && currentSeconds < span.end)?.segment.key ?? null;
  useEffect(() => {
    if (isPlaying) nowRef.current?.scrollIntoView({ block: "nearest" });
  }, [nowKey, isPlaying]);
  if (spans.length === 0) return <p className="pp-empty">場面がありません</p>;
  return (
    <div>
      <p className="pp-hint">文字をさわると直せます。行を押すと、その秒へ動きます。</p>
      {spans.map(({ segment, start }, index) => {
        const isNow = segment.key === nowKey;
        return (
          <div
            key={segment.key}
            ref={isNow ? nowRef : undefined}
            className={`pp-cap-row${isNow ? " now" : ""}${selectedKeys.has(segment.key) ? " sel" : ""}`}
            onClick={() => {
              onSeek(start + 0.01);
              onSelectSegment(segment.key);
            }}
          >
            <span className="pp-cap-time">{shortTime(start)}</span>
            <CaptionText
              text={segment.caption}
              label={`場面${index + 1}の字幕`}
              onBegin={onEditBegin}
              onCommit={(text) => onEditCaption(segment.key, text)}
            />
          </div>
        );
      })}
    </div>
  );
};

/** 字幕の文字の欄。打っている間は手元だけで持ち、離れた時(と Enter)に直す(1文字ごとに描き直すと重いため)。 */
const CaptionText: React.FC<{ text: string; label: string; onBegin: () => void; onCommit: (text: string) => void }> = ({ text, label, onBegin, onCommit }) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <textarea
      className="pp-cap-text"
      aria-label={label}
      rows={1}
      value={draft ?? text}
      placeholder="(字幕なし)"
      onClick={(e) => e.stopPropagation()}
      onFocus={() => setDraft(text)}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      onBlur={() => {
        if (draft !== null && draft !== text) {
          onBegin();
          onCommit(draft);
        }
        setDraft(null);
      }}
    />
  );
};

const MediaBin: React.FC<Props> = ({ sfxPresets, onAddSfx, canAddSfx, onAddImage, imageUploading, videoName, videoSeconds, currentSeconds }) => {
  const groups = new Map<string, AudioPreset[]>();
  for (const preset of sfxPresets) groups.set(categoryOf(preset), [...(groups.get(categoryOf(preset)) ?? []), preset]);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div>
      <div className="pp-bin-head">元の動画</div>
      <div className="pp-asset">
        <span className="pp-thumb video" />
        <span className="pp-asset-name">
          {videoName}
          <small>{shortTime(videoSeconds)}</small>
        </span>
      </div>
      <div className="pp-bin-head">画像</div>
      <div className="pp-asset">
        <span className="pp-thumb image" />
        <span className="pp-asset-name">
          画像を足す
          <small>再生ヘッドの所({shortTime(currentSeconds)})から3秒</small>
        </span>
        <label className="pp-place">
          {imageUploading ? "送信中…" : "選ぶ"}
          <input
            type="file"
            accept="image/*"
            hidden
            disabled={imageUploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onAddImage(file);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <div className="pp-bin-head">効果音(11分類・{sfxPresets.length}個)</div>
      {[...groups.entries()].map(([category, presets]) => (
        <div key={category}>
          <button type="button" className="pp-bin-sub" aria-expanded={open === category} onClick={() => setOpen(open === category ? null : category)}>
            {open === category ? "▾" : "▸"} {category}({presets.length})
          </button>
          {open === category
            ? presets.map((preset) => (
                <div
                  className="pp-asset"
                  key={preset.id}
                  // 2026-12-23 下の効果音の段(A2)へドラッグして落とすと、落とした秒に置く(パソコンのマウスだけ)
                  draggable={canAddSfx}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(SFX_PRESET_DRAG_TYPE, preset.id);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  title={canAddSfx ? "下の効果音の段へドラッグすると、落とした所に置けます" : undefined}
                >
                  <span className="pp-thumb audio" />
                  <span className="pp-asset-name">{nameOf(preset)}</span>
                  <button type="button" className="pp-place" disabled={!canAddSfx} onClick={() => onAddSfx(preset)} title="再生ヘッドの所に置く">
                    置く
                  </button>
                </div>
              ))
            : null}
        </div>
      ))}
      {!canAddSfx ? <p className="pp-hint">効果音はこれ以上置けません(上限)。</p> : null}
    </div>
  );
};
