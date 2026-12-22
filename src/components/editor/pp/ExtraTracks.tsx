"use client";

import type { ProjectSegment } from "@/lib/videoProject";
import type { ObjectItem } from "@/components/editor/objects/objectModel";
import { secondsToPixels } from "@/components/editor/timeline/timelineScale";
import { segmentSpans } from "./timecode";

/**
 * Premiere Pro 風のタイムラインに足すトラック(2026-12-22 本実装)。
 * C1 字幕: 場面ごとの字幕を、その場面の秒に並べる(字幕は場面に付いているので、場面と同じ長さ)。押すとその場面を選ぶ。
 * V2 オブジェクト: 画面に出す物(文字・画像・枠やカード・帯)を、出ている秒に並べる。重なる物は段を分ける。押すとその物を選ぶ。
 */

type CaptionTrackProps = {
  segments: ProjectSegment[];
  pixelsPerSecond: number;
  totalDurationSeconds: number;
  selectedKeys: Set<string>;
  onSelect: (key: string) => void;
};

export const CaptionTrack: React.FC<CaptionTrackProps> = ({ segments, pixelsPerSecond, totalDurationSeconds, selectedKeys, onSelect }) => (
  <div className="editor-track editor-track-caption">
    <div className="editor-track-label" title="字幕">
      <span className="pp-track-id">C1</span>
      <span className="pp-track-name">字幕</span>
    </div>
    <div className="editor-lane" style={{ width: secondsToPixels(totalDurationSeconds, pixelsPerSecond) }}>
      {segmentSpans(segments).map(({ segment, start, end }) =>
        segment.caption.trim() ? (
          <div
            key={segment.key}
            className={`editor-clip-block caption${selectedKeys.has(segment.key) ? " selected" : ""}`}
            style={{ left: secondsToPixels(start, pixelsPerSecond), width: Math.max(4, secondsToPixels(end - start, pixelsPerSecond) - 1) }}
            title={segment.caption}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(segment.key);
            }}
          >
            <span className="editor-clip-caption">{segment.caption.replace(/\n/g, " ")}</span>
          </div>
        ) : null
      )}
    </div>
  </div>
);

/** 重なる物を段に分ける(前から順に、空いている一番上の段へ)。 */
export const packRows = (items: { id: string; start: number; end: number }[], maxRows: number) => {
  const rowEnds: number[] = [];
  const rowOf = new Map<string, number>();
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    let row = rowEnds.findIndex((end) => end <= item.start + 1e-3);
    if (row === -1) row = rowEnds.length < maxRows ? rowEnds.length : rowEnds.indexOf(Math.min(...rowEnds));
    rowEnds[row] = Math.max(rowEnds[row] ?? 0, item.end);
    rowOf.set(item.id, row);
  }
  return { rowOf, rows: Math.max(1, rowEnds.length) };
};

type ObjectTrackProps = {
  items: ObjectItem[];
  pixelsPerSecond: number;
  totalDurationSeconds: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

const ROW_PX = 18;
const MAX_ROWS = 3;

export const ObjectTrack: React.FC<ObjectTrackProps> = ({ items, pixelsPerSecond, totalDurationSeconds, selectedId, onSelect }) => {
  const spans = items.map((item) => ({ id: item.id, start: item.startSeconds, end: item.endSeconds ?? totalDurationSeconds, item }));
  const { rowOf, rows } = packRows(spans, MAX_ROWS);
  return (
    <div className="editor-track editor-track-object" style={{ height: rows * ROW_PX + 6 }}>
      <div className="editor-track-label" title="オブジェクト(画面に出す文字・画像・枠)">
        <span className="pp-track-id">V2</span>
        <span className="pp-track-name">オブジェクト</span>
      </div>
      <div className="editor-lane" style={{ width: secondsToPixels(totalDurationSeconds, pixelsPerSecond) }}>
        {spans.map(({ id, start, end, item }) => (
          <div
            key={id}
            className={`editor-clip-block object kind-${item.ref.kind}${selectedId === id ? " selected" : ""}`}
            style={{
              left: secondsToPixels(start, pixelsPerSecond),
              width: Math.max(4, secondsToPixels(end - start, pixelsPerSecond) - 1),
              top: 3 + (rowOf.get(id) ?? 0) * ROW_PX,
              height: ROW_PX - 3,
            }}
            title={item.label}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(id);
            }}
          >
            <span className="editor-clip-caption">{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
