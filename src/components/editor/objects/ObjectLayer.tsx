"use client";

import { useEffect, useRef, useState } from "react";
import { moveObject, resizeObject, type AnyObject, type ObjectItem, type ObjectRef } from "./objectModel";

/**
 * 「オブジェクト」タブで、プレビューの上に重ねる箱(2026-12-22 内藤さん)。
 * 今の秒に出ている物を箱で出し、タップで選ぶ・つかんで動かす・右下の丸で大きさを変える。
 * 指でもマウスでも動かせるよう Pointer Events を使う。更新は1描画につき1回にまとめる(重くならないように)。
 */
export const ObjectLayer: React.FC<{
  items: ObjectItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** つかみ始めた時(1つ戻すための覚え)。 */
  onStart: () => void;
  onChange: (ref: ObjectRef, next: AnyObject) => void;
}> = ({ items, selectedId, onSelect, onStart, onChange }) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; item: ObjectItem; mode: "move" | "resize" } | null>(null);
  const pending = useRef<{ ref: ObjectRef; next: AnyObject } | null>(null);
  const frame = useRef<number | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  const start = (event: React.PointerEvent, item: ObjectItem, mode: "move" | "resize") => {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    onSelect(item.id);
    drag.current = { x: event.clientX, y: event.clientY, item, mode };
    setDragging(item.id);
    onStart();
  };
  const move = (event: React.PointerEvent) => {
    const current = drag.current;
    const rect = layerRef.current?.getBoundingClientRect();
    if (!current || !rect) return;
    const dx = ((event.clientX - current.x) / rect.width) * 100;
    const dy = ((event.clientY - current.y) / rect.height) * 100;
    const base = current.item.raw;
    const next = current.mode === "resize" ? resizeObject(current.item.ref.kind, base, dx, dy) : moveObject(base, dx, dy);
    pending.current = { ref: current.item.ref, next };
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (pending.current) onChange(pending.current.ref, pending.current.next);
    });
  };
  const end = () => {
    drag.current = null;
    setDragging(null);
  };

  return (
    // 箱の無い所を押したら、選ぶのをやめる
    <div ref={layerRef} className="object-layer" onPointerDown={() => onSelect(null)}>
      {items.map((item) => {
        const selected = item.id === selectedId;
        return (
          <div
            key={item.id}
            className={`object-box${selected ? " selected" : ""}${dragging === item.id ? " dragging" : ""}${item.ref.kind === "shape" && "kind" in item.raw && item.raw.kind === "circle" ? " round" : ""}`}
            style={{ left: `${item.box.left}%`, top: `${item.box.top}%`, width: `${item.box.width}%`, height: `${item.box.height}%` }}
            onPointerDown={(event) => start(event, item, "move")}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            title={`${item.label}: つかんで動かす・右下の丸で大きさ`}
          >
            {selected ? <span className="object-box-label">{item.label}</span> : null}
            {selected ? (
              <span
                className="object-box-handle"
                onPointerDown={(event) => start(event, item, "resize")}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
};
