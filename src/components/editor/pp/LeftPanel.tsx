"use client";

import { useEffect, useRef, useState } from "react";
import type { AudioPreset } from "@/components/editor/audioPresets";
import type { ProjectSegment } from "@/lib/videoProject";
import { segmentSpans, shortTime } from "./timecode";

export type Marker = { seconds: number; note: string };
export type LeftTab = "captions" | "media" | "markers";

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
  markers: Marker[];
  onChangeMarker: (index: number, note: string) => void;
  onRemoveMarker: (index: number) => void;
  onAddMarker: () => void;
  className?: string;
};

/** 効果音の分類名(label は「分類: 音の名前」)。 */
const categoryOf = (preset: AudioPreset) => preset.label.split(":")[0] ?? "";
const nameOf = (preset: AudioPreset) => preset.label.split(":").slice(1).join(":").trim();

/**
 * 左の枠(Premiere Pro の「プロジェクト」パネルの位置。2026-12-22 本実装)。
 * 字幕: 字幕の一覧(秒・文字)。文字をさわると直せる。行を押すとその秒へ。再生中は今の字幕が光る(iPhone 版 Premiere と同じ)。
 * 素材: 元の動画・効果音(11分類48個)・画像を足す。「置く」で再生ヘッドの所に置く。
 * マーカー: 「直したい所」の印とメモ(M)。
 */
export const LeftPanel: React.FC<Props> = (props) => {
  const { tab, onTab } = props;
  return (
    <section className={`pp-panel pp-left${props.className ? ` ${props.className}` : ""}`} aria-label="字幕・素材・マーカー">
      <div className="pp-tabs" role="tablist">
        {(
          [
            ["captions", "字幕"],
            ["media", "素材"],
            ["markers", `マーカー${props.markers.length > 0 ? `(${props.markers.length})` : ""}`],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => onTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="pp-panel-body">{tab === "captions" ? <CaptionList {...props} /> : tab === "media" ? <MediaBin {...props} /> : <MarkerList {...props} />}</div>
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
                <div className="pp-asset" key={preset.id}>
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

const MarkerList: React.FC<Props> = ({ markers, onSeek, onChangeMarker, onRemoveMarker, onAddMarker, currentSeconds }) => (
  <div>
    <p className="pp-hint">直したい所に印を付けて、メモを残せます(キーは M)。</p>
    <div className="pp-row-actions">
      <button type="button" className="pp-btn" onClick={onAddMarker}>
        {shortTime(currentSeconds)} に印を付ける
      </button>
    </div>
    {markers.length === 0 ? <p className="pp-empty">印はまだありません</p> : null}
    {markers
      .map((marker, index) => ({ marker, index }))
      .sort((a, b) => a.marker.seconds - b.marker.seconds)
      .map(({ marker, index }) => (
        <div key={index} className="pp-cap-row" onClick={() => onSeek(marker.seconds)}>
          <span className="pp-cap-time pp-marker-time">{shortTime(marker.seconds)}</span>
          <input
            className="pp-cap-text"
            aria-label="印のメモ"
            value={marker.note}
            placeholder="メモ"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onChangeMarker(index, e.target.value)}
          />
          <button
            type="button"
            className="pp-x"
            aria-label="印を消す"
            onClick={(e) => {
              e.stopPropagation();
              onRemoveMarker(index);
            }}
          >
            ×
          </button>
        </div>
      ))}
  </div>
);
