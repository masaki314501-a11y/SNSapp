"use client";

import { TemplateProgressLine } from "@/components/TemplateProgressLine";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { StandardVideo } from "@video/templates/standard/StandardVideo";
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import { CAPTION_FONT_FAMILY_OPTIONS, CAPTION_FONT_SIZE_OPTIONS } from "@video/shared/schema";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { propsFor, type Material } from "@/lib/exactCopy/templateScene";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";
import { TemplateIssuesPanel } from "./TemplateIssuesPanel";
import { BOXES_OF_GROUP, fieldGuide, type BoxHandle } from "./templateBoxes";
import styles from "./template.module.css";

/**
 * 型のプレビューと、手で直す画面(2026-12-16 内藤さん。2026-12-22 作り直し)。
 * - プレビュー: 手本の動画の上に、型どおりに描いた物を重ねる。見方は「重ねる」「並べる(手本と型を左右に)」「手本だけ」。
 *   スマホでは上に貼り付け、PCでは左の列に貼り付けて、下・右の欄を直す間も見える
 * - 選んだタブの物は、プレビューの上に黄色の箱で出し、つかんで動かす・右下の丸で大きさを変える(templateBoxes.ts)
 * - 数字の欄には説明を付け、位置の欄にさわるとプレビューのその位置に水色の線を出す
 * 直すとすぐプレビューに映る。「型として保存」で、この後の生成に使う(手で直した型も使ってよい。内藤さん)。
 */

type Path = (string | number)[];
type Field =
  | { label: string; path: Path; kind: "number"; min: number; max: number; step: number; unit?: string }
  | { label: string; path: Path; kind: "color" }
  | { label: string; path: Path; kind: "font" }
  | { label: string; path: Path; kind: "captionSize" };
type Group = { id: string; label: string; fields: Field[] };

const pct = (label: string, path: Path, min = 0, max = 100): Field => ({ label, path, kind: "number", min, max, step: 0.5, unit: "%" });
const px = (label: string, path: Path, min: number, max: number): Field => ({ label, path, kind: "number", min, max, step: 1, unit: "px" });
const color = (label: string, path: Path): Field => ({ label, path, kind: "color" });
const lookFields = (name: string, path: Path): Field[] => [
  color(`${name}の色`, [...path, "color"]),
  color(`${name}の縁の色`, [...path, "strokeColor"]),
  color(`${name}の帯の色`, [...path, "bandColor"]),
  { label: `${name}の書体`, path: [...path, "fontFamily"], kind: "font" },
];

const groupsOf = (template: ReferenceTemplate): Group[] => [
  {
    id: "title",
    label: "サブタイトル",
    fields: [
      pct("横の位置", ["title", "xPercent"]),
      pct("縦の位置", ["title", "yPercent"]),
      px("字の大きさ", ["title", "fontSizePx"], 16, 220),
      pct("1行の幅の上限", ["title", "maxWidthPercent"], 20, 100),
      ...template.title.lines.flatMap((_, i) => lookFields(template.title.lines.length > 1 ? `${i + 1}行目` : "文字", ["title", "lines", i])),
      color("後ろの帯の色", ["title", "band", "color"]),
      pct("帯の上の端", ["title", "band", "topPercent"]),
      pct("帯の高さ", ["title", "band", "heightPercent"]),
    ],
  },
  {
    id: "caption",
    label: "字幕",
    fields: [
      pct("上の端", ["caption", "topPercent"]),
      pct("下の端", ["caption", "bottomPercent"]),
      pct("横の位置", ["caption", "xPercent"]),
      pct("幅の上限", ["caption", "maxWidthPercent"], 20, 100),
      { label: "大きさ", path: ["caption", "fontSize"], kind: "captionSize" },
      { label: "大きさの倍率", path: ["caption", "sizeScale"], kind: "number", min: 0.4, max: 2.5, step: 0.05, unit: "倍" },
      { label: "書体", path: ["caption", "fontFamily"], kind: "font" },
      // 2026-12-29 MASAKIさんの決め: 字幕の色は話す人ごとの色固定(縁は白)。型には字幕の色を含めないので、欄を出さない
      // (型の色のデータは消さずに残す)。板の上の字幕だけは、板ごと手本のまま描く決まり(12/15)なので、色の欄を残す
      ...(template.caption.style === "pill" ? [color("字の色", ["caption", "textColor"]), color("板の色", ["caption", "accentColor"])] : []),
    ],
  },
  ...(template.frames
    ? [
        {
          id: "frames",
          label: "枠",
          fields: [
            pct("横の位置", ["frames", "xPercent"]),
            pct("幅", ["frames", "widthPercent"], 5, 100),
            pct("上の端", ["frames", "topPercent"]),
            pct("下の端", ["frames", "bottomPercent"]),
            pct("すき間", ["frames", "gapPercent"], 0, 20),
            color("線の色", ["frames", "shape", "borderColor"]),
            px("線の太さ", ["frames", "shape", "borderWidthPx"], 0, 30),
            color("塗りの色", ["frames", "shape", "fillColor"]),
            px("角の丸み", ["frames", "shape", "cornerRadiusPx"], 0, 120),
            color("話している枠の線の色", ["frames", "activeBorderColor"]),
            px("番号の字の大きさ", ["frames", "number", "fontSizePx"], 12, 200),
            ...lookFields("番号", ["frames", "number", "looks", 0]),
            px("項目名の字の大きさ", ["frames", "label", "fontSizePx"], 12, 160),
            ...lookFields("項目名", ["frames", "label", "look"]),
          ],
        },
      ]
    : []),
  ...(template.compare
    ? [
        {
          id: "compare",
          label: "カード",
          fields: [
            pct("縦の位置", ["compare", "row", "yPercent"]),
            pct("高さ", ["compare", "row", "heightPercent"], 5, 100),
            pct("左の端", ["compare", "row", "leftPercent"]),
            pct("右の端", ["compare", "row", "rightPercent"]),
            pct("すき間", ["compare", "row", "gapPercent"], 0, 30),
            color("線の色", ["compare", "shape", "borderColor"]),
            px("線の太さ", ["compare", "shape", "borderWidthPx"], 0, 30),
            color("塗りの色", ["compare", "shape", "fillColor"]),
            px("角の丸み", ["compare", "shape", "cornerRadiusPx"], 0, 120),
            px("名前の字の大きさ", ["compare", "name", "fontSizePx"], 12, 160),
            ...lookFields("名前", ["compare", "name", "look"]),
            pct("見出しの縦の位置", ["compare", "topic", "yPercent"]),
            px("見出しの字の大きさ", ["compare", "topic", "fontSizePx"], 12, 160),
            ...lookFields("見出し", ["compare", "topic", "look"]),
          ],
        },
      ]
    : []),
  {
    id: "face",
    label: "顔",
    fields: [pct("顔の横の位置", ["face", "xPercent"]), pct("顔の縦の位置", ["face", "yPercent"]), pct("顔の高さ", ["face", "heightPercent"], 3, 80)],
  },
  {
    id: "more",
    label: "写真・締め",
    fields: [
      pct("写真の横の位置", ["photo", "xPercent"]),
      pct("写真の縦の位置", ["photo", "yPercent"]),
      pct("写真の幅", ["photo", "widthPercent"], 5, 100),
      pct("写真の高さ", ["photo", "heightPercent"], 5, 100),
      pct("締めの横の位置", ["cta", "xPercent"]),
      pct("締めの縦の位置", ["cta", "yPercent"]),
      px("締めの字の大きさ", ["cta", "fontSizePx"], 16, 200),
      ...lookFields("締め", ["cta", "look"]),
    ],
  },
];

const getAt = (value: unknown, path: Path): unknown => path.reduce<unknown>((at, key) => (at && typeof at === "object" ? (at as Record<string | number, unknown>)[key] : undefined), value);
const setAt = <T,>(value: T, path: Path, next: unknown): T => {
  const copy = structuredClone(value) as Record<string | number, unknown>;
  let at = copy;
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>;
  at[path[path.length - 1]] = next;
  return copy as T;
};
const isHex = (text: string) => /^#[0-9A-Fa-f]{6}$/.test(text);

type Loaded = {
  base: ReferenceTemplate;
  edited: { template: ReferenceTemplate; savedAt: string; baseChanged: boolean } | null;
  material: Material | null;
  note: string;
  /** 再現テストが合っていない時の、残った違い(画面の上に短く出す。直す画面はいつもどおり出す)。 */
  mismatch?: { count: number; rounds: number; list: string[] } | null;
};

const call = async (method: "POST" | "PUT" | "DELETE", body: object) => {
  const response = await fetch("/api/template-preview", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await response.json().catch(() => null)) as ({ error?: string; cause?: string; advice?: string } & Record<string, unknown>) | null;
  if (!response.ok) throw new Error([json?.error ?? json?.cause ?? `返事の番号 ${response.status}`, json?.advice].filter(Boolean).join("。"));
  return json ?? {};
};

type View = "overlay" | "side" | "reference";

const previewProps = (
  template: ReferenceTemplate | null,
  loaded: Loaded | null,
  shot: Material["shots"][number] | undefined,
  referencePath: string,
  layer: "all" | "none"
) => {
  if (!template || !loaded?.material || !shot) return null;
  try {
    return propsFor(template, loaded.material, shot, referencePath, layer);
  } catch (caught) {
    console.warn("[型のプレビュー] 描けませんでした", caught);
    return null;
  }
};

/** プレビューの上の、動かせる箱と、さわっている欄の線。 */
const BoxLayer: React.FC<{
  template: ReferenceTemplate;
  boxes: BoxHandle[];
  line: { at: number; direction: "horizontal" | "vertical" } | null;
  onStart: () => void;
  onChange: (template: ReferenceTemplate) => void;
}> = ({ template, boxes, line, onStart, onChange }) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; base: ReferenceTemplate; box: BoxHandle; mode: "move" | "resize" } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const start = (event: React.PointerEvent, box: BoxHandle, mode: "move" | "resize") => {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, base: template, box, mode };
    setDragging(box.id);
    onStart();
  };
  const move = (event: React.PointerEvent) => {
    const current = drag.current;
    const rect = layerRef.current?.getBoundingClientRect();
    if (!current || !rect) return;
    const dx = ((event.clientX - current.x) / rect.width) * 100;
    const dy = ((event.clientY - current.y) / rect.height) * 100;
    const next = current.mode === "resize" && current.box.resize ? current.box.resize(current.base, dx, dy) : current.box.move(current.base, dx, dy);
    onChange(next);
  };
  const end = () => {
    drag.current = null;
    setDragging(null);
  };

  return (
    <div ref={layerRef} className={styles.boxLayer}>
      {boxes.map((box) => {
        const at = box.get(template);
        if (!at) return null;
        return (
          <div
            key={box.id}
            className={styles.box}
            data-dragging={dragging === box.id}
            data-round={box.id === "face"}
            data-label-right={box.id === "title-band"}
            style={{ left: `${at.left}%`, top: `${at.top}%`, width: `${at.width}%`, height: `${at.height}%` }}
            onPointerDown={(event) => start(event, box, "move")}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            title={`${box.label}: つかんで動かす${box.resize ? "・右下の丸で大きさを変える" : ""}`}
          >
            <span className={styles.boxLabel}>{box.label}</span>
            {box.resize ? (
              <span className={styles.handle} onPointerDown={(event) => start(event, box, "resize")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
            ) : null}
          </div>
        );
      })}
      {line ? (
        <div
          className={styles.guideLine}
          style={line.direction === "horizontal" ? { left: 0, right: 0, top: `${line.at}%`, height: 2 } : { top: 0, bottom: 0, left: `${line.at}%`, width: 2 }}
        />
      ) : null}
    </div>
  );
};

/** 型ができるまでの待ちの表示(何をしているか・経った時間)。 */
const Waiting: React.FC<{ text: string; referencePath: string }> = ({ text, referencePath }) => {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className={styles.status} role="status">
      <strong>型を用意しています({Math.floor(seconds / 60)}分{String(seconds % 60).padStart(2, "0")}秒)</strong>
      <span>{text}</span>
      <TemplateProgressLine referencePath={referencePath} />
      <span className={styles.fieldHint}>保存してある型があればすぐ出ます。初めての手本は、測って確かめるので数分かかります。この画面を閉じても、型づくりは続きます</span>
    </div>
  );
};

export const TemplateEditor: React.FC<{
  referencePath: string;
  /** 2026-12-30「作る画面を1画面1つに」: 3の画面で、出来た型を手本と並べて見るだけの形(直す欄・保存のボタンは出さない)。 */
  compareOnly?: boolean;
  /** 直した後に戻る先(戻るボタンの行き先と言葉)。 */
  backHref?: string;
  backLabel?: string;
}> = ({ referencePath, compareOnly = false, backHref = "/", backLabel = "3 型を作る に戻る" }) => {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [template, setTemplate] = useState<ReferenceTemplate | null>(null);
  const [history, setHistory] = useState<ReferenceTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(referencePath ? "手本から型を読み込んでいます" : null);
  const [message, setMessage] = useState<string | null>(null);
  const [shotIndex, setShotIndex] = useState(0);
  const [groupId, setGroupId] = useState("title");
  const [view, setView] = useState<View>(compareOnly ? "side" : "overlay");
  const [playing, setPlaying] = useState(false);
  const [activePath, setActivePath] = useState<string | null>(null);
  const overlayRef = useRef<PlayerRef>(null);
  const referenceRef = useRef<PlayerRef>(null);

  useEffect(() => {
    if (!referencePath) return;
    let alive = true;
    call("POST", { referencePath })
      .then((json) => {
        if (!alive) return;
        const data = json as unknown as Loaded;
        setLoaded(data);
        setTemplate(data.edited?.template ?? data.base);
      })
      .catch((caught: unknown) => alive && setError(toFriendlyErrorMessage(caught, "型を読み込めませんでした")))
      .finally(() => alive && setBusy(null));
    return () => {
      alive = false;
    };
  }, [referencePath]);

  const shots = useMemo(() => loaded?.material?.shots ?? [], [loaded]);
  const shot = shots[Math.min(shotIndex, Math.max(0, shots.length - 1))];
  // 画面の内側の線に寄せる決まりは外して、手本と同じ所に描く(再現テストと同じ。重ねた手本とずれないように)
  const overlayProps = useMemo(() => previewProps(template, loaded, shot, referencePath, "all"), [template, loaded, shot, referencePath]);
  // 手本だけの方は、型を直しても描き直さない(型の物を描かないので、読み込んだ型で足りる)
  const referenceProps = useMemo(() => previewProps(loaded?.base ?? null, loaded, shot, referencePath, "none"), [loaded, shot, referencePath]);
  const durationInFrames = Math.max(1, Math.round((loaded?.material?.duration ?? 1) * VIDEO_FPS));

  const frame = shot ? Math.min(durationInFrames - 1, Math.round(shot.seconds * VIDEO_FPS)) : 0;
  // 場面を選んだら、手本のその時刻へ動かす(左右に並べた時は両方)
  useEffect(() => {
    for (const player of [overlayRef.current, referenceRef.current]) {
      if (!player) continue;
      player.pause();
      player.seekTo(frame);
    }
  }, [frame, view]);
  const pickShot = (index: number) => {
    setPlaying(false);
    setShotIndex(index);
  };
  const pickView = (next: View) => {
    setPlaying(false);
    setView(next);
  };
  const togglePlay = () => {
    for (const player of [overlayRef.current, referenceRef.current]) {
      if (!player) continue;
      if (playing) player.pause();
      else player.play();
    }
    setPlaying(!playing);
  };

  const groups = useMemo(() => (template ? groupsOf(template) : []), [template]);
  const group = groups.find((item) => item.id === groupId) ?? groups[0];
  const fields = (group?.fields ?? []).filter((field) => template && getAt(template, field.path) !== undefined && getAt(template, field.path.slice(0, -1)) !== undefined);
  const dirty = Boolean(template && loaded && JSON.stringify(template) !== JSON.stringify(loaded.edited?.template ?? loaded.base));
  const remember = () => template && setHistory((items) => [...items.slice(-49), template]);
  const change = (path: Path, value: unknown) => setTemplate((current) => (current ? setAt(current, path, value) : current));
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((items) => items.slice(0, -1));
    setTemplate(last);
  };

  const save = async () => {
    if (!template) return;
    setBusy("保存中…");
    setMessage(null);
    try {
      const json = await call("PUT", { referencePath, template });
      const savedAt = String(json.savedAt ?? new Date().toISOString());
      setLoaded((current) => current && { ...current, edited: { template, savedAt, baseChanged: false } });
      setMessage(`型として保存しました(${new Date(savedAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })})。「${backLabel}」で戻ると、この型で作ります`);
    } catch (caught) {
      setMessage(toFriendlyErrorMessage(caught, "保存できませんでした"));
    } finally {
      setBusy(null);
    }
  };
  const backToAuto = async () => {
    if (!loaded) return;
    setBusy("自動の型に戻し中…");
    setMessage(null);
    try {
      await call("DELETE", { referencePath });
      setLoaded({ ...loaded, edited: null });
      remember();
      setTemplate(loaded.base);
      setMessage("直した型をやめて、手本から自動で測った型に戻しました");
    } catch (caught) {
      setMessage(toFriendlyErrorMessage(caught, "戻せませんでした"));
    } finally {
      setBusy(null);
    }
  };

  if (!referencePath) return <p className="p-4 text-sm">手本動画が選ばれていません。作る画面の「2 手本動画」で入れてから開いてください</p>;
  if (error) return <p className="p-4 text-sm" style={{ color: "var(--danger-text)" }}>{error}</p>;
  if (!template || !loaded)
    return (
      <div className={styles.layout}>
        <Waiting text={busy ?? "手本から型を読み込んでいます"} referencePath={referencePath} />
      </div>
    );

  // さわっている位置の欄の線(プレビューの、その数字の所)
  const activeField = fields.find((field) => field.path.join(".") === activePath);
  const activeGuide = activeField ? fieldGuide(activeField.path) : null;
  const activeValue = activeField ? getAt(template, activeField.path) : undefined;
  const line =
    activeGuide?.line && typeof activeValue === "number" ? { at: activeValue, direction: activeGuide.line } : null;
  const boxes = BOXES_OF_GROUP[group?.id ?? ""] ?? [];

  const stage = (kind: "overlay" | "reference", label?: string) => {
    const props = kind === "overlay" ? overlayProps : referenceProps;
    return (
      <div className={styles.stageWrap} key={kind}>
        {label ? <span className={styles.stageLabel}>{label}</span> : null}
        <div className={styles.stage}>
          {props ? (
            <Player
              ref={kind === "overlay" ? overlayRef : referenceRef}
              component={StandardVideo}
              inputProps={props}
              durationInFrames={durationInFrames}
              initialFrame={frame}
              fps={VIDEO_FPS}
              compositionWidth={VIDEO_WIDTH}
              compositionHeight={VIDEO_HEIGHT}
              style={{ width: "100%", height: "100%" }}
              loop
            />
          ) : null}
          {kind === "overlay" && !compareOnly ? (
            <BoxLayer template={template} boxes={boxes} line={line} onStart={remember} onChange={setTemplate} />
          ) : null}
        </div>
      </div>
    );
  };

  const previewBlock = (
      <div className={styles.preview}>
        <div className={styles.toolbar}>
          <div className={styles.segmented} role="group" aria-label="見方">
            {(
              [
                ["overlay", "重ねる"],
                ["side", "並べる"],
                ["reference", "手本だけ"],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={view === value} onClick={() => pickView(value)}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="btn-outline px-2 py-1 text-xs" disabled={shotIndex <= 0} onClick={() => pickShot(Math.max(0, shotIndex - 1))} aria-label="前の場面">
            ◀
          </button>
          <select className="field-input text-xs" style={{ width: 128, minHeight: 0, padding: "4px 6px" }} value={shotIndex} onChange={(event) => pickShot(Number(event.target.value))} aria-label="場面">
            {shots.map((item, index) => (
              <option key={`${item.seconds}-${index}`} value={index}>
                {item.seconds.toFixed(1)}秒 {item.caption.replace(/\n/g, "").slice(0, 10)}
              </option>
            ))}
          </select>
          <button type="button" className="btn-outline px-2 py-1 text-xs" disabled={shotIndex >= shots.length - 1} onClick={() => pickShot(Math.min(shots.length - 1, shotIndex + 1))} aria-label="次の場面">
            ▶
          </button>
          <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={togglePlay}>
            {playing ? "止める" : "再生"}
          </button>
        </div>

        {overlayProps || referenceProps ? (
          <div className={styles.stages} data-side={view === "side"}>
            {view === "side" ? [stage("reference", "手本"), stage("overlay", "型(手本に重ねた物)")] : view === "reference" ? stage("reference") : stage("overlay")}
          </div>
        ) : (
          <p className="text-sm">手本の場面の文言がまだ無いので、プレビューを描けません(再現テストを一度通すと出ます)</p>
        )}
        {compareOnly ? null : (
          <p className={styles.hint}>
            {view === "reference"
              ? "手本だけを出しています。「重ねる」か「並べる」で型を出すと、黄色の箱で直せます"
              : boxes.length > 0
                ? "黄色の箱をつかんで動かす・右下の丸で大きさを変える。水色の線は、さわっている数字の欄の位置"
                : "このタブの物は、欄の数字で直します"}
          </p>
        )}
      </div>
  );
  if (compareOnly) return previewBlock;

  return (
    <>
    {loaded.mismatch ? (
      <details className={styles.mismatch} role="status">
        <summary>
          再現テストで手本と違う所が{loaded.mismatch.count}つ残っています({loaded.mismatch.rounds}回試した型を表示中)。ここで直して保存できます
        </summary>
        <ul>
          {loaded.mismatch.list.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </details>
    ) : null}
    <div className={styles.layout}>
      {/* 左(スマホでは上に貼り付け): プレビュー */}
      {previewBlock}

      {/* 右(スマホでは下): 直す欄 */}
      <div className={styles.controls}>
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          {loaded.edited ? `手で直して保存した型を表示中(${new Date(loaded.edited.savedAt).toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })} 保存)` : "手本から自動で測った型を表示中"}
          {loaded.edited?.baseChanged ? "。保存の後に、自動の型の作り方が変わりました(直した型をそのまま使います)" : ""}
          {loaded.note ? `。${loaded.note}` : ""}
        </p>

        {/* 直っていない悪い所を、最初に目に入る所へ(全部の一覧と書き足しは下) */}
        <TemplateIssuesPanel referencePath={referencePath} compact />

        {/* 直す物のタブ */}
        <div className="flex flex-wrap gap-1" role="tablist">
          {groups.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.id === group?.id}
              className={item.id === group?.id ? "btn-primary px-3 py-1.5 text-sm" : "btn-outline px-3 py-1.5 text-sm"}
              onClick={() => setGroupId(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className={styles.fieldHint}>
          %の数字は、画面の幅・高さを100とした割合(上端・左端が0)。px は縦1920の画面での大きさ。欄にさわると、プレビューにその位置の線が出ます
        </p>

        {/* 選んだ物の数字と色(直すとすぐプレビューに映る) */}
        <div className="flex flex-col gap-1">
          {fields.length === 0 ? <p className="text-sm">この型には、ここで直せる物がありません</p> : null}
          {group?.id === "caption" ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>
              {template.caption.style === "pill" ? "板の上の字幕は、手本の板と字の色で描きます" : "字幕の色は、話す人ごとに決まります"}
            </p>
          ) : null}
          {fields.map((field) => {
            const key = field.path.join(".");
            const value = getAt(template, field.path);
            const guide = fieldGuide(field.path);
            const activate = {
              onMouseEnter: () => setActivePath(key),
              onFocus: () => setActivePath(key),
              "data-active": activePath === key,
            };
            if (field.kind === "number") {
              const number = typeof value === "number" ? value : 0;
              return (
                <label key={key} className={styles.field} {...activate}>
                  <span className="flex justify-between">
                    <span>{field.label}</span>
                    <span>
                      <input
                        type="number"
                        className="field-input text-right text-sm"
                        style={{ width: 84 }}
                        value={Math.round(number * 100) / 100}
                        step={field.step}
                        onFocus={remember}
                        onChange={(event) => Number.isFinite(event.target.valueAsNumber) && change(field.path, event.target.valueAsNumber)}
                      />
                      {field.unit}
                    </span>
                  </span>
                  {guide ? <span className={styles.fieldHint}>{guide.hint}</span> : null}
                  <input
                    type="range"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={number}
                    onPointerDown={remember}
                    onChange={(event) => change(field.path, Number(event.target.value))}
                  />
                </label>
              );
            }
            if (field.kind === "color") {
              const text = typeof value === "string" ? value : "";
              return (
                <label key={key} className={`${styles.field} ${styles.fieldRow}`} {...activate}>
                  <span>{field.label}</span>
                  <span className="flex items-center gap-2">
                    <input
                      type="color"
                      value={isHex(text) ? text : "#000000"}
                      onFocus={remember}
                      onChange={(event) => change(field.path, event.target.value.toUpperCase())}
                      style={{ width: 44, height: 32 }}
                    />
                    <input
                      className="field-input text-sm"
                      style={{ width: 96 }}
                      defaultValue={text}
                      key={text}
                      onBlur={(event) => {
                        const next = event.target.value.trim().toUpperCase();
                        if (isHex(next) && next !== text) {
                          remember();
                          change(field.path, next);
                        }
                      }}
                    />
                  </span>
                </label>
              );
            }
            const options = field.kind === "font" ? CAPTION_FONT_FAMILY_OPTIONS : CAPTION_FONT_SIZE_OPTIONS;
            return (
              <label key={key} className={`${styles.field} ${styles.fieldRow}`} {...activate}>
                <span>{field.label}</span>
                <select
                  className="field-input text-sm"
                  value={String(value ?? "")}
                  onChange={(event) => {
                    remember();
                    change(field.path, event.target.value);
                  }}
                >
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>

        {/* 型ごとの悪い所リスト(人が見つけた物。直るまで残す) */}
        <TemplateIssuesPanel referencePath={referencePath} />
      </div>

      {/* 一番下: 保存と戻す(押しやすいよう、画面の下に固定) */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap justify-center gap-2 p-3" style={{ background: "var(--background)", borderTop: "1px solid var(--border)" }}>
        {/* 2026-12-22 内藤さん「型として保存おしたけど」: 保存できたかが見えなかった(文が右の欄の途中に出ていた)ので、ボタンの並びに出す */}
        {message ? (
          <p className="w-full text-center text-sm" role="status" style={{ fontWeight: 600 }}>
            {message}
          </p>
        ) : null}
        <button type="button" className="btn-outline px-3 py-2 text-sm" disabled={history.length === 0 || Boolean(busy)} onClick={undo}>
          1つ戻す
        </button>
        <button
          type="button"
          className="btn-outline px-3 py-2 text-sm"
          disabled={!dirty || Boolean(busy)}
          onClick={() => {
            remember();
            setTemplate(loaded.edited?.template ?? loaded.base);
          }}
        >
          直す前に戻す
        </button>
        {loaded.edited ? (
          <button type="button" className="btn-outline px-3 py-2 text-sm" disabled={Boolean(busy)} onClick={() => void backToAuto()}>
            自動の型に戻す
          </button>
        ) : null}
        <button type="button" className="btn-primary px-4 py-2 text-sm" disabled={!dirty || Boolean(busy)} onClick={() => void save()}>
          {busy ?? "型として保存"}
        </button>
        {/* 2026-12-22 内藤さん「直した後生成に戻れんくない?」: 作る画面の「3 型を作る」へ戻る(入れた動画と、今の段は作る画面が覚えている) */}
        <Link
          href={backHref}
          className="btn-outline px-3 py-2 text-sm"
          onClick={(event) => {
            if (dirty && !window.confirm("まだ保存していない直しがあります。保存せずに戻りますか?")) event.preventDefault();
          }}
        >
          {backLabel}
        </Link>
      </div>
    </div>
    </>
  );
};
