/**
 * 編集画面の「オブジェクト」タブ(2026-12-22 内藤さん「最後の編集画面 オブジェクト操作できる画面欲しい」「考えうるもの全部」)。
 * 画面に出す物(文字・画像・枠やカードなどの図形)の一覧づくりと、動かす・大きさを変える・複製・重なり順の計算。
 * 位置は画面の幅・高さを100とした%(中心)。箱(Box)は左上と幅・高さ。
 * 描く時は内側の線の中へ寄せる(fitIntoGuide)ので、箱は寄せた後の位置(画面に見えている所)で出し、
 * 動かした分だけ保存している数字を動かす(並びの順は寄せても変わらない)。
 */
import { VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import { estimateOverlayBox } from "@video/shared/textWrap";
import type { ImageOverlay, ShapeOverlay, TextOverlay } from "@video/shared/schema";

export type ObjectKind = "text" | "image" | "shape";
/** どの物か。scope=global は動画全体に出す物、clip はその場面だけに出す物(図形は動画全体だけ)。 */
export type ObjectRef = { scope: "global"; kind: ObjectKind; index: number } | { scope: "clip"; clipKey: string; kind: "text" | "image"; index: number };
export type AnyObject = TextOverlay | ImageOverlay | ShapeOverlay;
export type Box = { left: number; top: number; width: number; height: number };

export type ObjectItem = {
  ref: ObjectRef;
  id: string;
  label: string;
  /** 画面に見えている所(寄せた後)。 */
  box: Box;
  raw: AnyObject;
  /** 動画の先頭から何秒で出るか・消えるか(null は最後まで)。 */
  startSeconds: number;
  endSeconds: number | null;
};

export const refId = (ref: ObjectRef) => (ref.scope === "global" ? `g-${ref.kind}-${ref.index}` : `c-${ref.clipKey}-${ref.kind}-${ref.index}`);

const r2 = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 画像の高さ(%)。高さを決めていない画像は、正方形の絵として見積もる。 */
const imageHeight = (image: ImageOverlay) => image.heightPercent ?? (image.widthPercent * VIDEO_WIDTH) / VIDEO_HEIGHT;
/** 丸は widthPercent を直径として描く(高さも同じ長さ)。 */
const shapeHeight = (shape: ShapeOverlay) => (shape.kind === "circle" ? (shape.widthPercent * VIDEO_WIDTH) / VIDEO_HEIGHT : shape.heightPercent);

export const boxOf = (kind: ObjectKind, item: AnyObject): Box => {
  if (kind === "text") {
    const box = estimateOverlayBox(item as TextOverlay);
    return { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top };
  }
  if (kind === "image") {
    const image = item as ImageOverlay;
    const height = imageHeight(image);
    return { left: image.xPercent - image.widthPercent / 2, top: image.yPercent - height / 2, width: image.widthPercent, height };
  }
  const shape = item as ShapeOverlay;
  const height = shapeHeight(shape);
  return { left: shape.xPercent - shape.widthPercent / 2, top: shape.yPercent - height / 2, width: shape.widthPercent, height };
};

export const labelOf = (kind: ObjectKind, item: AnyObject): string => {
  if (kind === "text") return `文字「${(item as TextOverlay).text.replace(/\n/g, " ").slice(0, 14)}」`;
  if (kind === "image") return "画像";
  const shape = item as ShapeOverlay;
  if (shape.kind === "circle") return "丸";
  return shape.decorative ? "帯" : shape.fillColor && !shape.borderColor ? "四角(塗り)" : "枠";
};

type Globals = { globalOverlays?: TextOverlay[] | null; globalImages?: ImageOverlay[] | null; globalShapes?: ShapeOverlay[] | null };
type ClipLike = { key: string; durationInSeconds: number; overlays?: TextOverlay[]; images?: ImageOverlay[] };

/**
 * 一覧を作る。raw は保存している物、shown は描く時に渡した物(寄せた後。同じ並び)。
 * 場面の物は、その場面の始まりの秒を足して、動画の先頭からの秒にする。
 */
export const listObjects = (params: {
  raw: Globals;
  shown: Globals;
  clips: ClipLike[];
  shownClips: { overlays?: TextOverlay[]; images?: ImageOverlay[] }[];
}): ObjectItem[] => {
  const items: ObjectItem[] = [];
  const push = (ref: ObjectRef, raw: AnyObject, shown: AnyObject | undefined, offset: number) => {
    const end = raw.durationInSeconds === undefined ? null : offset + raw.startOffsetSeconds + raw.durationInSeconds;
    items.push({ ref, id: refId(ref), label: labelOf(ref.kind, raw), box: boxOf(ref.kind, shown ?? raw), raw, startSeconds: offset + raw.startOffsetSeconds, endSeconds: end });
  };
  // 重なりの下から(描く順): 図形 → 画像 → 文字
  params.raw.globalShapes?.forEach((item, index) => push({ scope: "global", kind: "shape", index }, item, params.shown.globalShapes?.[index], 0));
  params.raw.globalImages?.forEach((item, index) => push({ scope: "global", kind: "image", index }, item, params.shown.globalImages?.[index], 0));
  params.raw.globalOverlays?.forEach((item, index) => push({ scope: "global", kind: "text", index }, item, params.shown.globalOverlays?.[index], 0));
  let start = 0;
  params.clips.forEach((clip, j) => {
    clip.images?.forEach((item, index) => push({ scope: "clip", clipKey: clip.key, kind: "image", index }, item, params.shownClips[j]?.images?.[index], start));
    clip.overlays?.forEach((item, index) => push({ scope: "clip", clipKey: clip.key, kind: "text", index }, item, params.shownClips[j]?.overlays?.[index], start));
    start += clip.durationInSeconds;
  });
  return items;
};

export const isShownAt = (item: Pick<ObjectItem, "startSeconds" | "endSeconds">, seconds: number) =>
  seconds >= item.startSeconds && (item.endSeconds === null || seconds < item.endSeconds);

/** 動かす(dx・dy は%)。 */
export const moveObject = <T extends AnyObject>(item: T, dx: number, dy: number): T => ({
  ...item,
  xPercent: r2(clamp(item.xPercent + dx, 0, 100)),
  yPercent: r2(clamp(item.yPercent + dy, 0, 100)),
});

/** 右下の角で大きさを変える(左上は動かさない)。文字は字の大きさを、高さの変わり方に合わせて変える。 */
export const resizeObject = <T extends AnyObject>(kind: ObjectKind, item: T, dw: number, dh: number): T => {
  const box = boxOf(kind, item);
  if (kind === "text") {
    const text = item as TextOverlay;
    const ratio = Math.max(0.1, (box.height + dh) / Math.max(0.5, box.height));
    const fontSizePx = Math.round(clamp(text.fontSizePx * ratio, 20, 220));
    const next = { ...text, fontSizePx };
    const after = boxOf("text", next);
    return { ...next, xPercent: r2(clamp(text.xPercent + (after.width - box.width) / 2, 0, 100)), yPercent: r2(clamp(text.yPercent + (after.height - box.height) / 2, 0, 100)) } as T;
  }
  if (kind === "image") {
    const image = item as ImageOverlay;
    const width = clamp(image.widthPercent + dw, 5, 100);
    const height = image.heightPercent === undefined ? undefined : clamp(image.heightPercent + dh, 2, 100);
    const after = boxOf("image", { ...image, widthPercent: width, heightPercent: height });
    return {
      ...image,
      widthPercent: r2(width),
      ...(height === undefined ? {} : { heightPercent: r2(height) }),
      xPercent: r2(clamp(box.left + after.width / 2, 0, 100)),
      yPercent: r2(clamp(box.top + after.height / 2, 0, 100)),
    } as T;
  }
  const shape = item as ShapeOverlay;
  const width = clamp(shape.widthPercent + dw, 1, 100);
  const height = clamp(shape.heightPercent + dh, 1, 100);
  const after = boxOf("shape", { ...shape, widthPercent: width, heightPercent: height });
  return {
    ...shape,
    widthPercent: r2(width),
    heightPercent: r2(height),
    xPercent: r2(clamp(box.left + after.width / 2, 0, 100)),
    yPercent: r2(clamp(box.top + after.height / 2, 0, 100)),
  } as T;
};

/** 複製は、少し右下にずらして置く(元と重なって見分けられないのを避ける)。 */
export const duplicateOf = <T extends AnyObject>(item: T): T => moveObject(item, 3, 3);

/** 重なり順を1つ動かす(配列の後ろほど上に描く)。 */
export const reorder = <T>(items: T[], index: number, direction: "front" | "back"): { items: T[]; index: number } => {
  const to = direction === "front" ? index + 1 : index - 1;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return { items, index };
  const next = [...items];
  [next[index], next[to]] = [next[to], next[index]];
  return { items: next, index: to };
};

/** 新しく足す物(今の秒から3秒出す)。 */
export const newObject = (kind: "text" | "rect" | "circle", atSeconds: number): AnyObject => {
  const timing = { startOffsetSeconds: r2(Math.max(0, atSeconds)), durationInSeconds: 3 };
  if (kind === "text")
    return { text: "文字", xPercent: 50, yPercent: 40, fontSizePx: 90, color: "#FFFFFF", strokeColor: "#000000", rotationDeg: 0, animation: "pop", ...timing } as TextOverlay;
  return {
    kind: kind === "circle" ? "circle" : "rect",
    xPercent: 50,
    yPercent: 45,
    widthPercent: kind === "circle" ? 30 : 60,
    heightPercent: 12,
    borderColor: "#FF4B4B",
    borderWidthPx: 10,
    fillOpacity: 1,
    cornerRadiusPx: kind === "circle" ? 0 : 24,
    animation: "pop",
    ...timing,
  } as ShapeOverlay;
};
