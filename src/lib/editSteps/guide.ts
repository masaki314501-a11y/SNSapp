import { VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import type { ImageOverlay, ShapeOverlay, TextOverlay } from "@video/shared/schema";
import { estimateOverlayBox, type BoxPercent } from "@video/shared/textWrap";

/**
 * 編集画面のガイドの「内側の線」(画面に対する%)。上司の編集画面(プレミアのタイトルセーフ)で測ると、四方から10%内側。
 * テロップ・カード・枠・写真は、この線からはみ出さないように作る(内藤さん 11/30 の指示)。
 */
export const GUIDE_BOX = { left: 10, right: 90, top: 10, bottom: 90 } as const;

/** 線にぴったりだと縁取りの見積もり違いで出ることがあるので、少しだけ内側を狙う(%)。 */
const AIM_MARGIN = 0.5;

const round2 = (value: number) => Math.round(value * 100) / 100;

const shapeBox = (shape: Pick<ShapeOverlay, "kind" | "xPercent" | "yPercent" | "widthPercent" | "heightPercent">): BoxPercent => {
  const heightPercent = shape.kind === "circle" ? (shape.widthPercent * VIDEO_WIDTH) / VIDEO_HEIGHT : shape.heightPercent;
  return {
    left: shape.xPercent - shape.widthPercent / 2,
    right: shape.xPercent + shape.widthPercent / 2,
    top: shape.yPercent - heightPercent / 2,
    bottom: shape.yPercent + heightPercent / 2,
  };
};

/** 画像の範囲。高さを決めていない画像は縦横比が分からないので、正方形として見込む。 */
const imageBox = (image: Pick<ImageOverlay, "xPercent" | "yPercent" | "widthPercent" | "heightPercent">): BoxPercent => {
  const heightPercent = image.heightPercent ?? (image.widthPercent * VIDEO_WIDTH) / VIDEO_HEIGHT;
  return {
    left: image.xPercent - image.widthPercent / 2,
    right: image.xPercent + image.widthPercent / 2,
    top: image.yPercent - heightPercent / 2,
    bottom: image.yPercent + heightPercent / 2,
  };
};

type Lists = {
  texts: TextOverlay[];
  shapes: ShapeOverlay[];
  images: ImageOverlay[];
};

const boxesOf = ({ texts, shapes, images }: Lists): BoxPercent[] => [
  ...texts.filter((text) => text.text.trim().length > 0).flatMap((text) => [
    estimateOverlayBox(text),
    ...(text.moveFrom ? [estimateOverlayBox({ ...text, ...text.moveFrom })] : []),
  ]),
  // 画面の端から端までの飾り(タイトルの後ろの帯)は、横は数えない(縦だけ数える)
  ...shapes.flatMap((shape) => {
    const box = shapeBox(shape);
    return shape.decorative ? [{ ...box, left: 50, right: 50 }] : [box];
  }),
  ...images.flatMap((image) => [imageBox(image), ...(image.moveFrom ? [imageBox({ ...image, ...image.moveFrom })] : [])]),
];

/** 寄せ方: 中心 (cx, cy) のまわりに s 倍し、(dx, dy) だけずらす。 */
type Fit = { s: number; cx: number; cy: number; dx: number; dy: number };

/** 縦の範囲(%)。字幕のある高さなど、寄せた物が入り込んではいけない所。 */
export type Band = { top: number; bottom: number };

const overlaps = (a: Band, b: Band) => a.top < b.bottom && b.top < a.bottom;

/**
 * 全部の範囲が内側の線に入る寄せ方。もう入っていれば null。
 * ふつうは真ん中を基に(要れば)縮めてから、線の中へずらす(小さなタイトルは下へずらすだけ)。
 * ただし、ずらすと字幕の高さ(avoid)に入り込む時は、はみ出していない側の端を動かさずに縮める
 * (下のカードが線を越えた時に全体を上へずらすと、カードの上の見出しが字幕にくっついた)。
 */
export const guideFitFor = (boxes: BoxPercent[], avoid?: Band): Fit | null => {
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((box) => box.left));
  const right = Math.max(...boxes.map((box) => box.right));
  const top = Math.min(...boxes.map((box) => box.top));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  const g = GUIDE_BOX;
  if (left >= g.left && right <= g.right && top >= g.top && bottom <= g.bottom) return null;
  const minX = g.left + AIM_MARGIN;
  const maxX = g.right - AIM_MARGIN;
  const minY = g.top + AIM_MARGIN;
  const maxY = g.bottom - AIM_MARGIN;
  const build = (pivoted: boolean): Fit => {
    const axis = (low: number, high: number, min: number, max: number) => {
      const span = Math.max(0.01, high - low);
      const center = { pivot: (low + high) / 2, need: Math.min(1, (max - min) / span) };
      if (!pivoted || (low >= min && high <= max)) return center;
      if (low >= min) return { pivot: low, need: (max - low) / span };
      if (high <= max) return { pivot: high, need: (high - min) / span };
      return center;
    };
    const x = axis(left, right, minX, maxX);
    const y = axis(top, bottom, minY, maxY);
    const s = Math.max(0.3, Math.min(1, x.need, y.need));
    const shiftInto = (low: number, high: number, pivot: number, min: number, max: number) => {
      const newLow = pivot + (low - pivot) * s;
      const newHigh = pivot + (high - pivot) * s;
      if (newLow < min) return min - newLow;
      if (newHigh > max) return max - newHigh;
      return 0;
    };
    return { s, cx: x.pivot, cy: y.pivot, dx: shiftInto(left, right, x.pivot, minX, maxX), dy: shiftInto(top, bottom, y.pivot, minY, maxY) };
  };
  const shifted = build(false);
  if (!avoid || overlaps({ top, bottom }, avoid)) return shifted;
  const after = { top: shifted.cy + (top - shifted.cy) * shifted.s + shifted.dy, bottom: shifted.cy + (bottom - shifted.cy) * shifted.s + shifted.dy };
  return overlaps(after, avoid) ? build(true) : shifted;
};

const mapX = (fit: Fit, x: number) => round2(Math.min(100, Math.max(0, fit.cx + (x - fit.cx) * fit.s + fit.dx)));
const mapY = (fit: Fit, y: number) => round2(Math.min(100, Math.max(0, fit.cy + (y - fit.cy) * fit.s + fit.dy)));
const size = (fit: Fit, value: number, min: number) => round2(Math.max(min, value * fit.s));

const fitText = (fit: Fit, text: TextOverlay): TextOverlay => ({
  ...text,
  xPercent: mapX(fit, text.xPercent),
  yPercent: mapY(fit, text.yPercent),
  fontSizePx: Math.round(Math.max(20, text.fontSizePx * fit.s)),
  ...(text.strokeWidthPx !== undefined ? { strokeWidthPx: Math.max(1, round2(text.strokeWidthPx * fit.s)) } : {}),
  ...(text.moveFrom
    ? {
        moveFrom: {
          xPercent: mapX(fit, text.moveFrom.xPercent),
          yPercent: mapY(fit, text.moveFrom.yPercent),
          fontSizePx: Math.round(Math.max(20, text.moveFrom.fontSizePx * fit.s)),
        },
      }
    : {}),
});

const fitShape = (fit: Fit, shape: ShapeOverlay): ShapeOverlay =>
  shape.decorative
    ? { ...shape, yPercent: mapY(fit, shape.yPercent), heightPercent: size(fit, shape.heightPercent, 1) }
    : {
        ...shape,
        xPercent: mapX(fit, shape.xPercent),
        yPercent: mapY(fit, shape.yPercent),
        widthPercent: size(fit, shape.widthPercent, 1),
        heightPercent: size(fit, shape.heightPercent, 1),
      };

const fitImage = (fit: Fit, image: ImageOverlay): ImageOverlay => ({
  ...image,
  xPercent: mapX(fit, image.xPercent),
  yPercent: mapY(fit, image.yPercent),
  widthPercent: size(fit, image.widthPercent, 5),
  ...(image.heightPercent !== undefined ? { heightPercent: size(fit, image.heightPercent, 2) } : {}),
  ...(image.moveFrom
    ? {
        moveFrom: {
          ...image.moveFrom,
          xPercent: mapX(fit, image.moveFrom.xPercent),
          yPercent: mapY(fit, image.moveFrom.yPercent),
          widthPercent: size(fit, image.moveFrom.widthPercent, 5),
          ...(image.moveFrom.heightPercent !== undefined ? { heightPercent: size(fit, image.moveFrom.heightPercent, 2) } : {}),
        },
      }
    : {}),
});

/** 寄せる物(動画全体の物と、クリップごとの物)。 */
export type GuideItems = {
  globalOverlays?: TextOverlay[];
  globalShapes?: ShapeOverlay[];
  globalImages?: ImageOverlay[];
  clips: { overlays?: TextOverlay[]; images?: ImageOverlay[] }[];
};

type Entry = { id: string; boxes: BoxPercent[] };

const entriesOf = (items: GuideItems): Entry[] => {
  const entries: Entry[] = [];
  const addText = (id: string, text: TextOverlay) => {
    if (text.text.trim().length > 0) entries.push({ id, boxes: boxesOf({ texts: [text], shapes: [], images: [] }) });
  };
  (items.globalOverlays ?? []).forEach((text, i) => addText(`go${i}`, text));
  (items.globalShapes ?? []).forEach((shape, i) => entries.push({ id: `gs${i}`, boxes: boxesOf({ texts: [], shapes: [shape], images: [] }) }));
  (items.globalImages ?? []).forEach((image, i) => entries.push({ id: `gi${i}`, boxes: boxesOf({ texts: [], shapes: [], images: [image] }) }));
  items.clips.forEach((clip, j) => {
    (clip.overlays ?? []).forEach((text, i) => addText(`c${j}o${i}`, text));
    (clip.images ?? []).forEach((image, i) => entries.push({ id: `c${j}i${i}`, boxes: boxesOf({ texts: [], shapes: [], images: [image] }) }));
  });
  return entries;
};

const spanOf = (boxes: BoxPercent[]) => ({ top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) });

/**
 * 縦に重なる物どうしをひとまとまりにする(上のタイトルと下のカードのように、縦に離れている物は別のまとまり)。
 * まとまりごとに寄せれば、上のタイトルが線より上にあるだけで、下のカードまで縮めなくて済む。
 */
const clustersOf = (entries: Entry[]): Entry[][] => {
  const sorted = entries.map((entry) => ({ entry, ...spanOf(entry.boxes) })).sort((a, b) => a.top - b.top);
  const clusters: { bottom: number; entries: Entry[] }[] = [];
  for (const item of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && item.top < last.bottom) {
      last.entries.push(item.entry);
      last.bottom = Math.max(last.bottom, item.bottom);
    } else clusters.push({ bottom: item.bottom, entries: [item.entry] });
  }
  return clusters.map((cluster) => cluster.entries);
};

/** まとまりごとの寄せ方(id → 寄せ方)。寄せた後にまとまりどうしが縦に重なる時は、全部を1つとして寄せる。 */
const fitsFor = (entries: Entry[], avoid?: Band): Map<string, Fit> | null => {
  const all = guideFitFor(entries.flatMap((entry) => entry.boxes), avoid);
  if (!all) return null;
  const clusters = clustersOf(entries);
  const result = new Map<string, Fit>();
  const spans: { top: number; bottom: number }[] = [];
  const none: Fit = { s: 1, cx: 50, cy: 50, dx: 0, dy: 0 };
  for (const cluster of clusters) {
    const boxes = cluster.flatMap((entry) => entry.boxes);
    const fit = guideFitFor(boxes, avoid) ?? none;
    const span = spanOf(boxes);
    spans.push({ top: fit.cy + (span.top - fit.cy) * fit.s + fit.dy, bottom: fit.cy + (span.bottom - fit.cy) * fit.s + fit.dy });
    for (const entry of cluster) result.set(entry.id, fit);
  }
  const overlapped = spans.some((span, i) => i > 0 && span.top < spans[i - 1].bottom);
  if (overlapped) return new Map(entries.map((entry) => [entry.id, all]));
  return result;
};

/**
 * 字幕以外の画面に置く物(タイトル・項目名・枠・カード・写真・丸・図)を、内側の線の中へ収める。
 * 1つずつ寄せるとランキングの枠と順位の数字・写真の並びがずれるので、縦に重なる物はひとまとまりにし、
 * まとまりの外側の範囲が線に入るよう、同じ倍率で縮めて同じだけずらす(並び方・大きさの比は手本のまま)。
 * 縦に離れたまとまり(上のタイトルと下のカード等)は別々に寄せる。もう線の中なら何も変えない。
 * 保存する編集の状態は手本どおりのまま残し、描画に渡す直前(buildStandardVideoProps)で毎回かける
 * (状態を書き換えると、後の工程で置き直した写真と、寄せ済みの枠が混ざってずれるため)。
 * captionBand(字幕のある高さ)を渡すと、寄せた物を字幕の高さへ入り込ませない。
 * 縮めた後は字の折り返しが変わることがあるので、入るまで3回まで繰り返す。
 */
export const fitIntoGuide = <T extends GuideItems>(items: T, captionBand?: Band): T => {
  let current = items;
  for (let pass = 0; pass < 3; pass++) {
    const fits = fitsFor(entriesOf(current), captionBand);
    if (!fits) return current;
    const pick = (id: string) => fits.get(id);
    const text = (id: string, t: TextOverlay) => (pick(id) ? fitText(pick(id)!, t) : t);
    const shape = (id: string, s: ShapeOverlay) => (pick(id) ? fitShape(pick(id)!, s) : s);
    const image = (id: string, i: ImageOverlay) => (pick(id) ? fitImage(pick(id)!, i) : i);
    current = {
      ...current,
      ...(current.globalOverlays ? { globalOverlays: current.globalOverlays.map((t, i) => text(`go${i}`, t)) } : {}),
      ...(current.globalShapes ? { globalShapes: current.globalShapes.map((s, i) => shape(`gs${i}`, s)) } : {}),
      ...(current.globalImages ? { globalImages: current.globalImages.map((im, i) => image(`gi${i}`, im)) } : {}),
      clips: current.clips.map((clip, j) => ({
        ...clip,
        ...(clip.overlays ? { overlays: clip.overlays.map((t, i) => text(`c${j}o${i}`, t)) } : {}),
        ...(clip.images ? { images: clip.images.map((im, i) => image(`c${j}i${i}`, im)) } : {}),
      })),
    };
  }
  return current;
};
