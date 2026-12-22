"use client";

import { useState } from "react";
import type { ImageOverlay, ShapeOverlay, TextOverlay } from "@video/shared/schema";
import { isShownAt, type AnyObject, type ObjectItem, type ObjectRef } from "./objectModel";

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** 数字の欄(つまみと数字)。 */
const NumberField: React.FC<{ label: string; hint?: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (value: number) => void }> = ({
  label,
  hint,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}) => (
  <label className="object-field">
    <span className="object-field-row">
      <span>{label}</span>
      <span>
        <input
          type="number"
          className="field-input text-right text-sm"
          style={{ width: 78 }}
          value={Math.round(value * 100) / 100}
          step={step}
          onChange={(event) => Number.isFinite(event.target.valueAsNumber) && onChange(Math.min(max, Math.max(min, event.target.valueAsNumber)))}
        />
        {unit}
      </span>
    </span>
    {hint ? <span className="object-field-hint">{hint}</span> : null}
    <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
  </label>
);

/** 色の欄。optional の時は「なし」も選べる。 */
const ColorField: React.FC<{ label: string; value: string | undefined; optional?: boolean; onChange: (value: string | undefined) => void }> = ({ label, value, optional, onChange }) => (
  <label className="object-field object-field-row">
    <span>{label}</span>
    <span className="flex items-center gap-2">
      {optional ? (
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={value === undefined} onChange={(event) => onChange(event.target.checked ? undefined : "#FFFFFF")} />
          なし
        </label>
      ) : null}
      {value !== undefined || !optional ? (
        <input type="color" value={value && HEX.test(value) ? value : "#000000"} onChange={(event) => onChange(event.target.value.toUpperCase())} style={{ width: 40, height: 28 }} />
      ) : null}
    </span>
  </label>
);

/**
 * 「オブジェクト」タブの枠(2026-12-22 内藤さん)。
 * 上: 足す(文字・四角・丸・画像)と1つ戻す。中: 物の一覧(今の秒に出ている物/全部)。下: 選んだ物の欄と、消す・複製・重なり順。
 */
export const ObjectPanel: React.FC<{
  items: ObjectItem[];
  currentSeconds: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** 欄を直し始めた時(1つ戻すための覚え)。 */
  onStart: () => void;
  onChange: (ref: ObjectRef, next: AnyObject) => void;
  onRemove: (ref: ObjectRef) => void;
  onDuplicate: (ref: ObjectRef) => void;
  onReorder: (ref: ObjectRef, direction: "front" | "back") => void;
  onAdd: (kind: "text" | "rect" | "circle") => void;
  onAddImage: (file: File) => void;
  imageUploading: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onSeek: (seconds: number) => void;
}> = ({ items, currentSeconds, selectedId, onSelect, onStart, onChange, onRemove, onDuplicate, onReorder, onAdd, onAddImage, imageUploading, canUndo, onUndo, onSeek }) => {
  const [showAll, setShowAll] = useState(false);
  const listed = showAll ? items : items.filter((item) => isShownAt(item, currentSeconds) || item.id === selectedId);
  const selected = items.find((item) => item.id === selectedId) ?? null;
  // 上に描く物を一覧の上に出す
  const ordered = [...listed].reverse();

  const set = (patch: Partial<TextOverlay & ImageOverlay & ShapeOverlay>) => {
    if (!selected) return;
    onChange(selected.ref, { ...selected.raw, ...patch } as AnyObject);
  };
  const raw = selected?.raw;
  const kind = selected?.ref.kind;

  return (
    <div className="object-panel" onFocusCapture={onStart}>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs" style={{ color: "var(--muted)" }}>
          足す:
        </span>
        <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => onAdd("text")}>
          文字
        </button>
        <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => onAdd("rect")}>
          四角
        </button>
        <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => onAdd("circle")}>
          丸
        </button>
        <label className="btn-outline px-2 py-1 text-xs" style={{ cursor: "pointer" }}>
          {imageUploading ? "読み込み中…" : "画像"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onAddImage(file);
            }}
          />
        </label>
        <button type="button" className="btn-outline ml-auto px-2 py-1 text-xs" disabled={!canUndo} onClick={onUndo}>
          1つ戻す
        </button>
      </div>
      <p className="object-field-hint">
        プレビューの上の物をタップで選び、つかんで動かす・右下の丸で大きさを変えます(再生を止めている時)。位置・大きさは、画面の幅・高さを100とした%です
      </p>

      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">{showAll ? `全部の物(${items.length})` : `今(${currentSeconds.toFixed(1)}秒)出ている物`}</span>
        <button type="button" className="btn-outline px-2 py-0.5 text-xs" onClick={() => setShowAll((value) => !value)}>
          {showAll ? "今出ている物だけ" : "全部を見る"}
        </button>
      </div>
      <ul className="object-list">
        {ordered.length === 0 ? <li className="object-field-hint">この秒に出ている物はありません(「全部を見る」で全部を出せます)</li> : null}
        {ordered.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={`object-list-item${item.id === selectedId ? " selected" : ""}`}
              onClick={() => {
                onSelect(item.id);
                if (!isShownAt(item, currentSeconds)) onSeek(item.startSeconds + 0.05);
              }}
            >
              <span>{item.label}</span>
              <span className="object-field-hint">
                {item.ref.scope === "clip" ? "場面の物・" : ""}
                {item.startSeconds.toFixed(1)}秒〜{item.endSeconds === null ? "最後" : `${item.endSeconds.toFixed(1)}秒`}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {selected && raw && kind ? (
        <div className="object-detail">
          <div className="flex flex-wrap gap-1">
            <span className="text-sm font-semibold">{selected.label}</span>
            <span className="ml-auto flex flex-wrap gap-1">
              <button type="button" className="btn-outline px-2 py-0.5 text-xs" onClick={() => onReorder(selected.ref, "front")}>
                前に出す
              </button>
              <button type="button" className="btn-outline px-2 py-0.5 text-xs" onClick={() => onReorder(selected.ref, "back")}>
                後ろに下げる
              </button>
              <button type="button" className="btn-outline px-2 py-0.5 text-xs" onClick={() => onDuplicate(selected.ref)}>
                複製
              </button>
              <button type="button" className="btn-outline px-2 py-0.5 text-xs" style={{ color: "var(--danger-text)" }} onClick={() => onRemove(selected.ref)}>
                消す
              </button>
            </span>
          </div>
          <p className="object-field-hint">重なり順は、同じ種類の物(文字どうし・画像どうし・図形どうし)の中で変わります。図形の上に画像、その上に文字が描かれます</p>

          {kind === "text" ? (
            <>
              <label className="object-field">
                <span>文言(改行もできます)</span>
                <textarea className="field-input text-sm" rows={2} value={(raw as TextOverlay).text} onChange={(event) => set({ text: event.target.value })} />
              </label>
              <NumberField label="字の大きさ" hint="縦1920の画面での大きさ(px)" value={(raw as TextOverlay).fontSizePx} min={20} max={220} step={1} unit="px" onChange={(value) => set({ fontSizePx: value })} />
              <ColorField label="字の色" value={(raw as TextOverlay).color} onChange={(value) => set({ color: value ?? "#FFFFFF" })} />
              <ColorField label="縁の色" optional value={(raw as TextOverlay).strokeColor} onChange={(value) => set({ strokeColor: value })} />
              <ColorField label="帯の色" optional value={(raw as TextOverlay).backgroundColor} onChange={(value) => set({ backgroundColor: value })} />
              <NumberField label="傾き" value={(raw as TextOverlay).rotationDeg} min={-30} max={30} step={1} unit="度" onChange={(value) => set({ rotationDeg: value })} />
            </>
          ) : null}
          {kind === "image" ? (
            <>
              <NumberField label="幅" hint="画面の幅を100とした大きさ" value={(raw as ImageOverlay).widthPercent} min={5} max={100} step={0.5} unit="%" onChange={(value) => set({ widthPercent: value })} />
              {(raw as ImageOverlay).heightPercent !== undefined ? (
                <NumberField label="高さ" hint="画面の高さを100とした大きさ" value={(raw as ImageOverlay).heightPercent!} min={2} max={100} step={0.5} unit="%" onChange={(value) => set({ heightPercent: value })} />
              ) : null}
              <NumberField label="角の丸み" value={(raw as ImageOverlay).cornerRadiusPx} min={0} max={200} step={1} unit="px" onChange={(value) => set({ cornerRadiusPx: value })} />
              <NumberField label="傾き" value={(raw as ImageOverlay).rotationDeg} min={-45} max={45} step={1} unit="度" onChange={(value) => set({ rotationDeg: value })} />
            </>
          ) : null}
          {kind === "shape" ? (
            <>
              <label className="object-field object-field-row">
                <span>形</span>
                <select className="field-input text-sm" value={(raw as ShapeOverlay).kind} onChange={(event) => set({ kind: event.target.value as "rect" | "circle" })}>
                  <option value="rect">四角</option>
                  <option value="circle">丸</option>
                </select>
              </label>
              <NumberField label={(raw as ShapeOverlay).kind === "circle" ? "直径" : "幅"} hint="画面の幅を100とした大きさ" value={(raw as ShapeOverlay).widthPercent} min={1} max={100} step={0.5} unit="%" onChange={(value) => set({ widthPercent: value })} />
              {(raw as ShapeOverlay).kind !== "circle" ? (
                <NumberField label="高さ" hint="画面の高さを100とした大きさ" value={(raw as ShapeOverlay).heightPercent} min={1} max={100} step={0.5} unit="%" onChange={(value) => set({ heightPercent: value })} />
              ) : null}
              <ColorField label="線の色" optional value={(raw as ShapeOverlay).borderColor} onChange={(value) => set({ borderColor: value })} />
              <NumberField label="線の太さ" value={(raw as ShapeOverlay).borderWidthPx} min={0} max={40} step={1} unit="px" onChange={(value) => set({ borderWidthPx: value })} />
              <ColorField label="塗りの色" optional value={(raw as ShapeOverlay).fillColor} onChange={(value) => set({ fillColor: value })} />
              <NumberField label="塗りの濃さ" hint="0で透明、1でくっきり" value={(raw as ShapeOverlay).fillOpacity} min={0} max={1} step={0.05} onChange={(value) => set({ fillOpacity: value })} />
              <NumberField label="角の丸み" value={(raw as ShapeOverlay).cornerRadiusPx} min={0} max={200} step={1} unit="px" onChange={(value) => set({ cornerRadiusPx: value })} />
            </>
          ) : null}

          <NumberField label="横の位置(真ん中)" hint="左端0・右端100" value={raw.xPercent} min={0} max={100} step={0.5} unit="%" onChange={(value) => set({ xPercent: value })} />
          <NumberField label="縦の位置(真ん中)" hint="上端0・下端100" value={raw.yPercent} min={0} max={100} step={0.5} unit="%" onChange={(value) => set({ yPercent: value })} />
          <NumberField
            label="出る秒"
            hint={selected.ref.scope === "clip" ? "その場面の始まりからの秒" : "動画の始まりからの秒"}
            value={raw.startOffsetSeconds}
            min={0}
            max={600}
            step={0.1}
            unit="秒"
            onChange={(value) => set({ startOffsetSeconds: value })}
          />
          <label className="object-field object-field-row">
            <span>最後まで出す</span>
            <input
              type="checkbox"
              checked={raw.durationInSeconds === undefined}
              onChange={(event) => set({ durationInSeconds: event.target.checked ? undefined : 3 })}
            />
          </label>
          {raw.durationInSeconds !== undefined ? (
            <NumberField label="出している長さ" value={raw.durationInSeconds} min={0.2} max={600} step={0.1} unit="秒" onChange={(value) => set({ durationInSeconds: value })} />
          ) : null}
        </div>
      ) : (
        <p className="object-field-hint">一覧かプレビューの上で物を選ぶと、ここで色・大きさ・秒を直せます</p>
      )}
    </div>
  );
};
