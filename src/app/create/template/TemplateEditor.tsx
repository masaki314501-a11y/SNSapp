"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { StandardVideo } from "@video/templates/standard/StandardVideo";
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import { CAPTION_FONT_FAMILY_OPTIONS, CAPTION_FONT_SIZE_OPTIONS } from "@video/shared/schema";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { propsFor, type Material } from "@/lib/exactCopy/templateScene";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";
import { TemplateIssuesPanel } from "./TemplateIssuesPanel";

/**
 * 型のプレビューと、手で直す画面(2026-12-16 内藤さん。スマホ優先・縦1列)。
 * 上: 手本の動画の上に、型どおりに描いた物を重ねる(場面を選べる)。中: 直す物のタブ。下: 選んだ物の数字と色。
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
    label: "タイトル",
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
      color("字の色", ["caption", "textColor"]),
      color(template.caption.style === "pill" ? "板の色" : "縁の色", ["caption", "accentColor"]),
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

type Loaded = { base: ReferenceTemplate; edited: { template: ReferenceTemplate; savedAt: string; baseChanged: boolean } | null; material: Material | null; note: string };

const call = async (method: "POST" | "PUT" | "DELETE", body: object) => {
  const response = await fetch("/api/template-preview", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await response.json().catch(() => null)) as ({ error?: string; cause?: string; advice?: string } & Record<string, unknown>) | null;
  if (!response.ok) throw new Error([json?.error ?? json?.cause ?? `返事の番号 ${response.status}`, json?.advice].filter(Boolean).join("。"));
  return json ?? {};
};

export const TemplateEditor: React.FC<{ referencePath: string }> = ({ referencePath }) => {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [template, setTemplate] = useState<ReferenceTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(referencePath ? "型を読み込み中…(型がまだ無い時は、測って確かめるので数分かかります)" : null);
  const [message, setMessage] = useState<string | null>(null);
  const [shotIndex, setShotIndex] = useState(0);
  const [groupId, setGroupId] = useState("title");
  const [overlay, setOverlay] = useState(true);
  const playerRef = useRef<PlayerRef>(null);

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
  const props = useMemo(() => {
    if (!template || !loaded?.material || !shot) return null;
    try {
      // 画面の内側の線に寄せる決まりは外して、手本と同じ所に描く(再現テストと同じ。重ねた手本とずれないように)
      return propsFor(template, loaded.material, shot, referencePath, overlay ? "all" : "none");
    } catch (caught) {
      console.warn("[型のプレビュー] 描けませんでした", caught);
      return null;
    }
  }, [template, loaded, shot, referencePath, overlay]);
  const durationInFrames = Math.max(1, Math.round((loaded?.material?.duration ?? 1) * VIDEO_FPS));

  const frame = shot ? Math.min(durationInFrames - 1, Math.round(shot.seconds * VIDEO_FPS)) : 0;
  // 場面を選んだら、手本のその時刻へ動かす(読み込み直後は initialFrame で、その後は seekTo)
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.pause();
    player.seekTo(frame);
  }, [frame]);

  const groups = useMemo(() => (template ? groupsOf(template) : []), [template]);
  const group = groups.find((item) => item.id === groupId) ?? groups[0];
  const fields = (group?.fields ?? []).filter((field) => template && getAt(template, field.path) !== undefined && getAt(template, field.path.slice(0, -1)) !== undefined);
  const dirty = Boolean(template && loaded && JSON.stringify(template) !== JSON.stringify(loaded.edited?.template ?? loaded.base));
  const change = (path: Path, value: unknown) => setTemplate((current) => (current ? setAt(current, path, value) : current));

  const save = async () => {
    if (!template) return;
    setBusy("保存中…");
    setMessage(null);
    try {
      const json = await call("PUT", { referencePath, template });
      const savedAt = String(json.savedAt ?? new Date().toISOString());
      setLoaded((current) => current && { ...current, edited: { template, savedAt, baseChanged: false } });
      setMessage("型として保存しました。この手本で作る次の動画から、この型を使います");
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
      setTemplate(loaded.base);
      setMessage("直した型をやめて、手本から自動で測った型に戻しました");
    } catch (caught) {
      setMessage(toFriendlyErrorMessage(caught, "戻せませんでした"));
    } finally {
      setBusy(null);
    }
  };

  if (!referencePath) return <p className="text-sm">見た目の手本が選ばれていません。入れる画面で手本動画を入れてから開いてください</p>;
  if (error) return <p className="text-sm" style={{ color: "var(--danger-text)" }}>{error}</p>;
  if (!template || !loaded) return <p className="text-sm">{busy}</p>;

  const face = template.face;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3 pb-24">
      <p className="text-xs" style={{ color: "var(--muted)" }}>
        {loaded.edited ? `手で直して保存した型を表示中(${loaded.edited.savedAt.slice(0, 16).replace("T", " ")} 保存)` : "手本から自動で測った型を表示中"}
        {loaded.edited?.baseChanged ? "。保存の後に、自動の型の作り方が変わりました(直した型をそのまま使います)" : ""}
        {loaded.note ? `。${loaded.note}` : ""}
      </p>

      {/* 直っていない悪い所を、最初に目に入る所へ(全部の一覧と書き足しは下) */}
      <TemplateIssuesPanel referencePath={referencePath} compact />

      {/* 上: プレビュー(手本の動画の上に型を重ねる。顔の印は画面の上だけ) */}
      {props ? (
        <div className="step-stage" style={{ position: "relative" }}>
          <Player
            ref={playerRef}
            component={StandardVideo}
            inputProps={props}
            durationInFrames={durationInFrames}
            initialFrame={frame}
            fps={VIDEO_FPS}
            compositionWidth={VIDEO_WIDTH}
            compositionHeight={VIDEO_HEIGHT}
            style={{ width: "100%", height: "100%" }}
            controls
          />
          {groupId === "face" && face ? (
            <div
              aria-hidden
              style={{
                position: "absolute",
                left: `${face.xPercent}%`,
                top: `${face.yPercent}%`,
                height: `${face.heightPercent}%`,
                aspectRatio: `${0.8 * (VIDEO_HEIGHT / VIDEO_WIDTH)} / 1`,
                transform: "translate(-50%, -50%)",
                border: "3px dashed #FFD400",
                borderRadius: "50%",
                pointerEvents: "none",
              }}
            />
          ) : null}
        </div>
      ) : (
        <p className="text-sm">手本の場面の文言がまだ無いので、プレビューを描けません(再現テストを一度通すと出ます)</p>
      )}

      {/* 場面と、重ねる・手本だけの切り替え */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs">
          場面
          <select className="field-input ml-1 text-sm" value={shotIndex} onChange={(event) => setShotIndex(Number(event.target.value))}>
            {shots.map((item, index) => (
              <option key={`${item.seconds}-${index}`} value={index}>
                {item.seconds.toFixed(1)}秒 {item.caption.replace(/\n/g, "").slice(0, 12)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-outline px-3 py-1 text-sm" onClick={() => setOverlay((value) => !value)}>
          {overlay ? "手本だけを見る" : "型を重ねる"}
        </button>
      </div>

      {/* 中: 直す物のタブ */}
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

      {/* 下: 選んだ物の数字と色(直すとすぐ上に映る) */}
      <div className="flex flex-col gap-3">
        {fields.length === 0 ? <p className="text-sm">この型には、ここで直せる物がありません</p> : null}
        {fields.map((field) => {
          const key = field.path.join(".");
          const value = getAt(template, field.path);
          if (field.kind === "number") {
            const number = typeof value === "number" ? value : 0;
            return (
              <label key={key} className="flex flex-col gap-1 text-sm">
                <span className="flex justify-between">
                  <span>{field.label}</span>
                  <span>
                    <input
                      type="number"
                      className="field-input text-right text-sm"
                      style={{ width: 84 }}
                      value={Math.round(number * 100) / 100}
                      step={field.step}
                      onChange={(event) => Number.isFinite(event.target.valueAsNumber) && change(field.path, event.target.valueAsNumber)}
                    />
                    {field.unit}
                  </span>
                </span>
                <input type="range" min={field.min} max={field.max} step={field.step} value={number} onChange={(event) => change(field.path, Number(event.target.value))} />
              </label>
            );
          }
          if (field.kind === "color") {
            const text = typeof value === "string" ? value : "";
            return (
              <label key={key} className="flex items-center justify-between gap-2 text-sm">
                <span>{field.label}</span>
                <span className="flex items-center gap-2">
                  <input type="color" value={isHex(text) ? text : "#000000"} onChange={(event) => change(field.path, event.target.value.toUpperCase())} style={{ width: 44, height: 32 }} />
                  <input
                    className="field-input text-sm"
                    style={{ width: 96 }}
                    defaultValue={text}
                    key={text}
                    onBlur={(event) => isHex(event.target.value.trim()) && change(field.path, event.target.value.trim().toUpperCase())}
                  />
                </span>
              </label>
            );
          }
          const options = field.kind === "font" ? CAPTION_FONT_FAMILY_OPTIONS : CAPTION_FONT_SIZE_OPTIONS;
          return (
            <label key={key} className="flex items-center justify-between gap-2 text-sm">
              <span>{field.label}</span>
              <select className="field-input text-sm" value={String(value ?? "")} onChange={(event) => change(field.path, event.target.value)}>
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

      {message ? <p className="text-sm">{message}</p> : null}

      {/* 型ごとの悪い所リスト(人が見つけた物。直るまで残す) */}
      <TemplateIssuesPanel referencePath={referencePath} />

      {/* 一番下: 保存と戻す(スマホで押しやすいよう、画面の下に固定) */}
      <div className="fixed inset-x-0 bottom-0 flex justify-center gap-2 p-3" style={{ background: "var(--background)", borderTop: "1px solid var(--border)" }}>
        <button type="button" className="btn-outline px-3 py-2 text-sm" disabled={!dirty || Boolean(busy)} onClick={() => setTemplate(loaded.edited?.template ?? loaded.base)}>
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
      </div>
    </div>
  );
};
