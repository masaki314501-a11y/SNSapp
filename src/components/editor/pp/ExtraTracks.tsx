"use client";

import type { ProjectSegment } from "@/lib/videoProject";
import type { ObjectItem } from "@/components/editor/objects/objectModel";
import {
  pixelsToSeconds,
  secondsToPixels,
} from "@/components/editor/timeline/timelineScale";
import { beginPointerDrag } from "@/components/editor/timeline/pointerDrag";
import { segmentSpans } from "./timecode";
import {
  TOUCH_HOLD_MS,
  moveSpan,
  objectLimitsOf,
  trimSpan,
} from "./timelineEdit";

/**
 * Premiere Pro 風のタイムラインに足すトラック(2026-12-22 本実装)。
 * C1 字幕: 場面ごとの字幕を、その場面の秒に並べる(字幕は場面に付いているので、場面と同じ長さ)。押すとその場面を選ぶ。
 * V2 オブジェクト: 画面に出す物(文字・画像・枠やカード・帯)を、出ている秒に並べる。重なる物は段を分ける。押すとその物を選ぶ。
 * 2026-12-23 操作感アップ: V2 の物は、ドラッグで出す秒を動かし、左右の端で出る長さを変えられる(吸着が入なら、再生位置・場面の切れ目・ほかの物の端に寄る)。
 * トラックの名前(V2・C1)を押すとロック(押しても選べず動かない)。指の時は少し長押ししてから動く。
 */

/** トラックの名前の札(押すとロック/ロック解除)。 */
export const TrackLabel: React.FC<{
  id: string;
  name: string;
  title: string;
  locked?: boolean;
  onToggleLock?: () => void;
}> = ({ id, name, title, locked, onToggleLock }) => (
  <div
    className={`editor-track-label${onToggleLock ? " lockable" : ""}`}
    title={
      onToggleLock
        ? `${title}(押すと${locked ? "ロックを外します" : "ロックします。ロック中は押しても選べず、動きません"})`
        : title
    }
    onClick={onToggleLock}
    role={onToggleLock ? "button" : undefined}
    aria-pressed={onToggleLock ? Boolean(locked) : undefined}
  >
    <span className="pp-track-id">{id}</span>
    <span className="pp-track-name">{name}</span>
  </div>
);

/** 吸着の設定(入の時だけ渡す)。exceptId は動かしている物自身(自分の端には寄せない)。 */
export type SnapProvider =
  | ((exceptId: string) => { targets: number[]; thresholdSeconds: number })
  | null;

type CaptionTrackProps = {
  segments: ProjectSegment[];
  pixelsPerSecond: number;
  totalDurationSeconds: number;
  selectedKeys: Set<string>;
  onSelect: (key: string) => void;
  locked?: boolean;
  onToggleLock?: () => void;
};

export const CaptionTrack: React.FC<CaptionTrackProps> = ({
  segments,
  pixelsPerSecond,
  totalDurationSeconds,
  selectedKeys,
  onSelect,
  locked,
  onToggleLock,
}) => (
  <div
    className={`editor-track editor-track-caption${locked ? " locked" : ""}`}
  >
    <TrackLabel
      id="C1"
      name="字幕"
      title="字幕"
      locked={locked}
      onToggleLock={onToggleLock}
    />
    <div
      className="editor-lane"
      style={{ width: secondsToPixels(totalDurationSeconds, pixelsPerSecond) }}
    >
      {segmentSpans(segments).map(({ segment, start, end }) =>
        segment.caption.trim() ? (
          <div
            key={segment.key}
            className={`editor-clip-block caption${selectedKeys.has(segment.key) ? " selected" : ""}`}
            style={{
              left: secondsToPixels(start, pixelsPerSecond),
              width: Math.max(
                4,
                secondsToPixels(end - start, pixelsPerSecond) - 1,
              ),
            }}
            title={segment.caption}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(segment.key);
            }}
          >
            <span className="editor-clip-caption">
              {segment.caption.replace(/\n/g, " ")}
            </span>
          </div>
        ) : null,
      )}
    </div>
  </div>
);

/** 重なる物を段に分ける(前から順に、空いている一番上の段へ)。 */
export const packRows = (
  items: { id: string; start: number; end: number }[],
  maxRows: number,
) => {
  const rowEnds: number[] = [];
  const rowOf = new Map<string, number>();
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    let row = rowEnds.findIndex((end) => end <= item.start + 1e-3);
    if (row === -1)
      row =
        rowEnds.length < maxRows
          ? rowEnds.length
          : rowEnds.indexOf(Math.min(...rowEnds));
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
  /** 出す秒を変えた時(start・end は動画の先頭からの秒。end が null の物は最後まで出る)。 */
  onChangeTiming?: (
    item: ObjectItem,
    start: number,
    end: number | null,
  ) => void;
  /** ドラッグで動かし始めた時に1回だけ(元に戻すの履歴を、ドラッグ1回で1つにするため)。 */
  onEditBegin?: () => void;
  snap?: SnapProvider;
  locked?: boolean;
  onToggleLock?: () => void;
};

const ROW_PX = 18;
const MAX_ROWS = 3;

export const ObjectTrack: React.FC<ObjectTrackProps> = ({
  items,
  pixelsPerSecond,
  totalDurationSeconds,
  selectedId,
  onSelect,
  onChangeTiming,
  onEditBegin,
  snap,
  locked,
  onToggleLock,
}) => {
  const spans = items.map((item) => ({
    id: item.id,
    start: item.startSeconds,
    end: item.endSeconds ?? totalDurationSeconds,
    item,
  }));
  const { rowOf, rows } = packRows(spans, MAX_ROWS);

  /** 動かす(mode が move)・端で長さを変える(start/end)。押しただけ(動かさない)なら選ぶだけ。 */
  const startDrag = (
    e: React.PointerEvent<HTMLElement>,
    item: ObjectItem,
    mode: "move" | "start" | "end",
  ) => {
    e.stopPropagation();
    if (!onChangeTiming) {
      onSelect(item.id);
      return;
    }
    const original = { start: item.startSeconds, end: item.endSeconds };
    const limits = objectLimitsOf(item, totalDurationSeconds);
    let begun = false;
    beginPointerDrag(e, {
      touchHoldMs: TOUCH_HOLD_MS,
      onMove: (dx) => {
        if (!begun) {
          if (dx === 0) return;
          begun = true;
          onEditBegin?.();
          onSelect(item.id);
        }
        const delta = pixelsToSeconds(dx, pixelsPerSecond);
        const snapping = snap?.(item.id) ?? null;
        const next =
          mode === "move" || original.end === null
            ? moveSpan(original, delta, limits, snapping)
            : trimSpan(
                { start: original.start, end: original.end },
                mode,
                delta,
                limits,
                snapping,
              );
        onChangeTiming(item, next.start, next.end);
      },
      onClick: () => onSelect(item.id),
      onCancel: () => {
        if (begun) onChangeTiming(item, original.start, original.end);
      },
    });
  };

  return (
    <div
      className={`editor-track editor-track-object${locked ? " locked" : ""}`}
      style={{ height: rows * ROW_PX + 6 }}
    >
      <TrackLabel
        id="V2"
        name="オブジェクト"
        title="オブジェクト(画面に出す文字・画像・枠)"
        locked={locked}
        onToggleLock={onToggleLock}
      />
      <div
        className="editor-lane"
        style={{
          width: secondsToPixels(totalDurationSeconds, pixelsPerSecond),
        }}
      >
        {spans.map(({ id, start, end, item }) => {
          const widthPx = Math.max(
            4,
            secondsToPixels(end - start, pixelsPerSecond) - 1,
          );
          // 短い物(幅18px未満)は、端のつまみで全体が埋まって動かせなくなるので、つまみを出さない(右の欄で秒を直す)
          const showEdges = Boolean(onChangeTiming) && widthPx >= 18;
          return (
            <div
              key={id}
              className={`editor-clip-block object kind-${item.ref.kind}${selectedId === id ? " selected" : ""}`}
              style={{
                left: secondsToPixels(start, pixelsPerSecond),
                width: widthPx,
                top: 3 + (rowOf.get(id) ?? 0) * ROW_PX,
                height: ROW_PX - 3,
              }}
              title={
                onChangeTiming
                  ? `${item.label}(ドラッグで出す秒を動かす・左右の端で長さを変える)`
                  : item.label
              }
              onPointerDown={(e) => startDrag(e, item, "move")}
            >
              <span className="editor-clip-caption">{item.label}</span>
              {showEdges ? (
                <>
                  <span
                    className="pp-object-edge start"
                    onPointerDown={(e) => startDrag(e, item, "start")}
                  />
                  {item.endSeconds !== null ? (
                    <span
                      className="pp-object-edge end"
                      onPointerDown={(e) => startDrag(e, item, "end")}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};
