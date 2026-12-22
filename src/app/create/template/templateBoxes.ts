/**
 * 型の画面で、プレビューの上に出す「動かせる箱」(2026-12-22 内藤さん「画面の上で直接動かしたい」)。
 * 箱は画面の幅・高さを100とした%(left/top は左上)。動かす(move)と、右下の角で大きさを変える(resize)を、
 * 型の数字に戻す。大きさを変える時は、左上を動かさない(角が指に付いてくる)。
 */
import { VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import type { ReferenceTemplate } from "@/lib/editSteps/template";

export type Box = { left: number; top: number; width: number; height: number };
export type BoxHandle = {
  id: string;
  label: string;
  get: (template: ReferenceTemplate) => Box | null;
  move: (template: ReferenceTemplate, dx: number, dy: number) => ReferenceTemplate;
  resize?: (template: ReferenceTemplate, dw: number, dh: number) => ReferenceTemplate;
};

const r2 = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** 型を写して、写した物を書き換える(元の型は変えない)。 */
const edit = (template: ReferenceTemplate, change: (copy: ReferenceTemplate) => void): ReferenceTemplate => {
  const copy = structuredClone(template);
  change(copy);
  return copy;
};
/** 字の大きさ(縦1920の画面のpx)を、画面の高さの%にする。 */
const pxToHeight = (px: number) => (px / VIDEO_HEIGHT) * 100;

const titleText: BoxHandle = {
  id: "title-text",
  label: "サブタイトルの文字",
  get: (t) => {
    const height = pxToHeight(t.title.fontSizePx * 1.25 * Math.max(1, t.title.lineCount));
    const width = t.title.maxWidthPercent;
    const left = t.title.align === "left" ? t.title.xPercent : t.title.xPercent - width / 2;
    return { left, top: t.title.yPercent - height / 2, width, height };
  },
  move: (t, dx, dy) =>
    edit(t, (c) => {
      c.title.xPercent = r2(c.title.xPercent + dx);
      c.title.yPercent = r2(c.title.yPercent + dy);
      // 帯は文字といっしょに動かす(文字と帯の間を変えない)
      if (c.title.band) c.title.band.topPercent = r2(c.title.band.topPercent + dy);
    }),
  resize: (t, dw, dh) =>
    edit(t, (c) => {
      const box = titleText.get(t)!;
      const nextHeight = Math.max(1, box.height + dh);
      c.title.fontSizePx = Math.round(clamp(c.title.fontSizePx * (nextHeight / box.height), 16, 220));
      c.title.maxWidthPercent = r2(clamp(c.title.maxWidthPercent + dw, 20, 100));
      if (c.title.align !== "left") c.title.xPercent = r2(c.title.xPercent + dw / 2);
      c.title.yPercent = r2(box.top + pxToHeight(c.title.fontSizePx * 1.25 * Math.max(1, c.title.lineCount)) / 2);
    }),
};

const titleBand: BoxHandle = {
  id: "title-band",
  label: "サブタイトルの帯",
  get: (t) => {
    const band = t.title.band;
    if (!band) return null;
    const width = band.widthPercent ?? 100;
    return { left: (band.xPercent ?? 50) - width / 2, top: band.topPercent, width, height: band.heightPercent };
  },
  move: (t, _dx, dy) =>
    edit(t, (c) => {
      if (c.title.band) c.title.band.topPercent = r2(c.title.band.topPercent + dy);
    }),
  resize: (t, _dw, dh) =>
    edit(t, (c) => {
      if (c.title.band) c.title.band.heightPercent = r2(clamp(c.title.band.heightPercent + dh, 1, 100));
    }),
};

const caption: BoxHandle = {
  id: "caption",
  label: "字幕",
  get: (t) => {
    const top = t.caption.topPercent;
    const bottom = t.caption.bottomPercent ?? top + 8;
    const width = t.caption.maxWidthPercent;
    return { left: t.caption.xPercent - width / 2, top, width, height: Math.max(1, bottom - top) };
  },
  move: (t, dx, dy) =>
    edit(t, (c) => {
      c.caption.xPercent = r2(c.caption.xPercent + dx);
      c.caption.topPercent = r2(c.caption.topPercent + dy);
      if (c.caption.bottomPercent !== undefined) c.caption.bottomPercent = r2(c.caption.bottomPercent + dy);
    }),
  resize: (t, dw, dh) =>
    edit(t, (c) => {
      c.caption.maxWidthPercent = r2(clamp(c.caption.maxWidthPercent + dw, 20, 100));
      c.caption.xPercent = r2(c.caption.xPercent + dw / 2);
      if (c.caption.bottomPercent !== undefined) c.caption.bottomPercent = r2(Math.max(c.caption.topPercent + 1, c.caption.bottomPercent + dh));
    }),
};

const frames: BoxHandle = {
  id: "frames",
  label: "枠(全部)",
  get: (t) => {
    const f = t.frames;
    if (!f) return null;
    return { left: f.xPercent - f.widthPercent / 2, top: f.topPercent, width: f.widthPercent, height: Math.max(1, f.bottomPercent - f.topPercent) };
  },
  move: (t, dx, dy) =>
    edit(t, (c) => {
      if (!c.frames) return;
      c.frames.xPercent = r2(c.frames.xPercent + dx);
      c.frames.topPercent = r2(c.frames.topPercent + dy);
      c.frames.bottomPercent = r2(c.frames.bottomPercent + dy);
    }),
  resize: (t, dw, dh) =>
    edit(t, (c) => {
      if (!c.frames) return;
      c.frames.widthPercent = r2(clamp(c.frames.widthPercent + dw, 5, 100));
      c.frames.xPercent = r2(c.frames.xPercent + dw / 2);
      c.frames.bottomPercent = r2(Math.max(c.frames.topPercent + 2, c.frames.bottomPercent + dh));
    }),
};

const compareRow: BoxHandle = {
  id: "compare",
  label: "カード(並び全部)",
  get: (t) => {
    const row = t.compare?.row;
    if (!row) return null;
    return { left: row.leftPercent, top: row.yPercent - row.heightPercent / 2, width: row.rightPercent - row.leftPercent, height: row.heightPercent };
  },
  move: (t, dx, dy) =>
    edit(t, (c) => {
      const row = c.compare?.row;
      if (!row) return;
      row.leftPercent = r2(row.leftPercent + dx);
      row.rightPercent = r2(row.rightPercent + dx);
      row.yPercent = r2(row.yPercent + dy);
    }),
  resize: (t, dw, dh) =>
    edit(t, (c) => {
      const row = c.compare?.row;
      if (!row) return;
      row.rightPercent = r2(Math.max(row.leftPercent + 5, row.rightPercent + dw));
      const height = clamp(row.heightPercent + dh, 5, 100);
      row.yPercent = r2(row.yPercent + (height - row.heightPercent) / 2);
      row.heightPercent = r2(height);
    }),
};

/** 顔の楕円の幅(画面の幅の%)。高さ(画面の高さの%)の0.8倍の長さ。 */
export const faceWidthPercent = (heightPercent: number) => heightPercent * 0.8 * (VIDEO_HEIGHT / VIDEO_WIDTH);

const face: BoxHandle = {
  id: "face",
  label: "顔",
  get: (t) => {
    const f = t.face;
    if (!f) return null;
    const width = faceWidthPercent(f.heightPercent);
    return { left: f.xPercent - width / 2, top: f.yPercent - f.heightPercent / 2, width, height: f.heightPercent };
  },
  move: (t, dx, dy) =>
    edit(t, (c) => {
      if (!c.face) return;
      c.face.xPercent = r2(c.face.xPercent + dx);
      c.face.yPercent = r2(c.face.yPercent + dy);
    }),
  resize: (t, _dw, dh) =>
    edit(t, (c) => {
      if (!c.face) return;
      const height = clamp(c.face.heightPercent + dh, 3, 80);
      c.face.yPercent = r2(c.face.yPercent + (height - c.face.heightPercent) / 2);
      c.face.xPercent = r2(c.face.xPercent + (faceWidthPercent(height) - faceWidthPercent(c.face.heightPercent)) / 2);
      c.face.heightPercent = r2(height);
    }),
};

const photo: BoxHandle = {
  id: "photo",
  label: "写真",
  get: (t) => {
    const p = t.photo;
    if (!p) return null;
    return { left: p.xPercent - p.widthPercent / 2, top: p.yPercent - p.heightPercent / 2, width: p.widthPercent, height: p.heightPercent };
  },
  move: (t, dx, dy) =>
    edit(t, (c) => {
      if (!c.photo) return;
      c.photo.xPercent = r2(c.photo.xPercent + dx);
      c.photo.yPercent = r2(c.photo.yPercent + dy);
    }),
  resize: (t, dw, dh) =>
    edit(t, (c) => {
      if (!c.photo) return;
      const width = clamp(c.photo.widthPercent + dw, 5, 100);
      const height = clamp(c.photo.heightPercent + dh, 5, 100);
      c.photo.xPercent = r2(c.photo.xPercent + (width - c.photo.widthPercent) / 2);
      c.photo.yPercent = r2(c.photo.yPercent + (height - c.photo.heightPercent) / 2);
      c.photo.widthPercent = r2(width);
      c.photo.heightPercent = r2(height);
    }),
};

const cta: BoxHandle = {
  id: "cta",
  label: "締めの文字",
  get: (t) => {
    const c = t.cta;
    if (!c) return null;
    const height = pxToHeight(c.fontSizePx * 1.25 * 2);
    const width = c.maxWidthPercent;
    return { left: c.xPercent - width / 2, top: c.yPercent - height / 2, width, height };
  },
  move: (t, dx, dy) =>
    edit(t, (c) => {
      if (!c.cta) return;
      c.cta.xPercent = r2(c.cta.xPercent + dx);
      c.cta.yPercent = r2(c.cta.yPercent + dy);
    }),
};

/** 直す物のタブごとの、動かせる箱。 */
export const BOXES_OF_GROUP: Record<string, BoxHandle[]> = {
  title: [titleBand, titleText],
  caption: [caption],
  frames: [frames],
  compare: [compareRow],
  face: [face],
  more: [photo, cta],
};

/**
 * 数字の欄の説明と、プレビューに引く線(2026-12-22 内藤さん「どの数字が何か分からない」)。
 * 位置の数字は、欄にさわるとプレビューのその位置に線を出す。
 */
export type FieldGuide = { hint: string; line?: "horizontal" | "vertical" };
export const fieldGuide = (path: (string | number)[]): FieldGuide | null => {
  const key = String(path[path.length - 1]);
  const parent = String(path[path.length - 2] ?? "");
  switch (key) {
    case "xPercent":
      return {
        hint: parent === "title" ? "横の位置(左寄せなら文字の左端、中央寄せなら真ん中)。画面の左端が0、右端が100" : "横の位置(真ん中)。画面の左端が0、右端が100",
        line: "vertical",
      };
    case "yPercent":
      return { hint: "縦の位置(真ん中)。画面の上端が0、下端が100", line: "horizontal" };
    case "topPercent":
      return { hint: "上の端。画面の上端が0、下端が100", line: "horizontal" };
    case "bottomPercent":
      return { hint: "下の端。画面の上端が0、下端が100", line: "horizontal" };
    case "leftPercent":
      return { hint: "左の端。画面の左端が0、右端が100", line: "vertical" };
    case "rightPercent":
      return { hint: "右の端。画面の左端が0、右端が100", line: "vertical" };
    case "widthPercent":
      return { hint: "幅。画面の幅を100とした大きさ" };
    case "maxWidthPercent":
      return { hint: "1行の幅の上限。長い時はここに収まるまで字を小さくする(画面の幅を100とした大きさ)" };
    case "heightPercent":
      return { hint: "高さ。画面の高さを100とした大きさ" };
    case "gapPercent":
      return { hint: "並べた物どうしのすき間(画面の高さ・幅を100とした大きさ)" };
    case "fontSizePx":
      return { hint: "字の大きさ。縦1920の画面での大きさ(px)" };
    case "borderWidthPx":
      return { hint: "線の太さ(px)。0で線なし" };
    case "cornerRadiusPx":
      return { hint: "角の丸み(px)。0で四角" };
    case "sizeScale":
      return { hint: "字幕の大きさに掛ける倍率。1で、選んだ大きさのまま" };
    default:
      return null;
  }
};
