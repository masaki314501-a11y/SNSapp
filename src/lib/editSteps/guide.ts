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

/**
 * 横幅の広い飾り(タイトルの後ろの帯など)。横は動かさず縦だけ寄せる。
 * 枠と同じ大きさの飾り(話している枠の赤い線)は、枠と一緒に横も動かす
 * (12/17 見比べ: このワードで、黒い枠だけ右へ寄り、赤い枠が左に残って二重に見えた)。
 */
const isWideDecoration = (shape: ShapeOverlay) => Boolean(shape.decorative) && shape.widthPercent >= 60;

const boxesOf = ({ texts, shapes, images }: Lists): BoxPercent[] => [
  ...texts.filter((text) => text.text.trim().length > 0).flatMap((text) => [
    estimateOverlayBox(text),
    ...(text.moveFrom ? [estimateOverlayBox({ ...text, ...text.moveFrom })] : []),
  ]),
  // 画面の端から端までの飾り(タイトルの後ろの帯)は、横は数えない(縦だけ数える)
  ...shapes.flatMap((shape) => {
    const box = shapeBox(shape);
    return isWideDecoration(shape) ? [{ ...box, left: 50, right: 50 }] : [box];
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
export const guideFitFor = (boxes: BoxPercent[], avoid?: Band, pivotedOnly = false): Fit | null => {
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
    const axis = (low: number, high: number, min: number, max: number, vertical: boolean) => {
      const span = Math.max(0.01, high - low);
      const center = { pivot: (low + high) / 2, need: Math.min(1, (max - min) / span) };
      if (!pivoted || (low >= min && high <= max)) return center;
      // 縦だけを、はみ出していない側を基に縮める(横はずらすだけ。ぶつかるのはたいてい上下の物どうし)
      if (!vertical) return center;
      if (low >= min) return { pivot: low, need: (max - low) / span };
      if (high <= max) return { pivot: high, need: (high - min) / span };
      return center;
    };
    const x = axis(left, right, minX, maxX, false);
    const y = axis(top, bottom, minY, maxY, true);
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
  if (pivotedOnly) return build(true);
  const shifted = build(false);
  if (!avoid || overlaps({ top, bottom }, avoid)) return shifted;
  const after = { top: shifted.cy + (top - shifted.cy) * shifted.s + shifted.dy, bottom: shifted.cy + (bottom - shifted.cy) * shifted.s + shifted.dy };
  return overlaps(after, avoid) ? build(true) : shifted;
};

const mapX = (fit: Fit, x: number) => round2(Math.min(100, Math.max(0, fit.cx + (x - fit.cx) * fit.s + fit.dx)));
const mapY = (fit: Fit, y: number) => round2(Math.min(100, Math.max(0, fit.cy + (y - fit.cy) * fit.s + fit.dy)));
const size = (fit: Fit, value: number, min: number) => round2(Math.max(min, value * fit.s));

const fitText = (fit: Fit, text: TextOverlay, from: Fit = fit): TextOverlay => ({
  ...text,
  xPercent: mapX(fit, text.xPercent),
  yPercent: mapY(fit, text.yPercent),
  fontSizePx: Math.round(Math.max(20, text.fontSizePx * fit.s)),
  ...(text.strokeWidthPx !== undefined ? { strokeWidthPx: Math.max(1, round2(text.strokeWidthPx * fit.s)) } : {}),
  ...(text.moveFrom
    ? {
        moveFrom: {
          xPercent: mapX(from, text.moveFrom.xPercent),
          yPercent: mapY(from, text.moveFrom.yPercent),
          fontSizePx: Math.round(Math.max(20, text.moveFrom.fontSizePx * from.s)),
        },
      }
    : {}),
});

const fitShape = (fit: Fit, shape: ShapeOverlay): ShapeOverlay =>
  isWideDecoration(shape)
    ? { ...shape, yPercent: mapY(fit, shape.yPercent), heightPercent: size(fit, shape.heightPercent, 1) }
    : {
        ...shape,
        xPercent: mapX(fit, shape.xPercent),
        yPercent: mapY(fit, shape.yPercent),
        widthPercent: size(fit, shape.widthPercent, 1),
        heightPercent: size(fit, shape.heightPercent, 1),
      };

const fitImage = (fit: Fit, image: ImageOverlay, from: Fit = fit): ImageOverlay => ({
  ...image,
  xPercent: mapX(fit, image.xPercent),
  yPercent: mapY(fit, image.yPercent),
  widthPercent: size(fit, image.widthPercent, 5),
  ...(image.heightPercent !== undefined ? { heightPercent: size(fit, image.heightPercent, 2) } : {}),
  ...(image.moveFrom
    ? {
        moveFrom: {
          ...image.moveFrom,
          xPercent: mapX(from, image.moveFrom.xPercent),
          yPercent: mapY(from, image.moveFrom.yPercent),
          widthPercent: size(from, image.moveFrom.widthPercent, 5),
          ...(image.moveFrom.heightPercent !== undefined ? { heightPercent: size(from, image.moveFrom.heightPercent, 2) } : {}),
        },
      }
    : {}),
});

/** 寄せる物(動画全体の物と、クリップごとの物)。 */
export type GuideItems = {
  globalOverlays?: TextOverlay[];
  globalShapes?: ShapeOverlay[];
  globalImages?: ImageOverlay[];
  clips: { overlays?: TextOverlay[]; images?: ImageOverlay[]; durationInSeconds?: number }[];
};

/** 出ている時刻(動画の頭からの秒)。 */
type Span = { from: number; to: number };
type Entry = { id: string; boxes: BoxPercent[]; time: Span };

const timeOf = (item: { startOffsetSeconds?: number; durationInSeconds?: number }, offset: number, clipEnd: number): Span => {
  const from = offset + (item.startOffsetSeconds ?? 0);
  return { from, to: item.durationInSeconds !== undefined ? from + item.durationInSeconds : clipEnd };
};
const sameTime = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

/**
 * 寄せる物を、置いた位置(id)と動き出す前の位置(id + ":from")に分けて並べる。
 * 動いてくる物(冒頭に真ん中へ大きく出したタイトル、大きく出した写真が枠へ入る等)は、動く前と後で別のまとまりに入れる
 * (1つにすると、上のタイトルや左の枠が、真ん中や右の物とつながって一緒に縮んだ)。
 */
export const entriesOf = (items: GuideItems): Entry[] => {
  const entries: Entry[] = [];
  const addText = (id: string, text: TextOverlay, time: Span) => {
    if (text.text.trim().length === 0) return;
    entries.push({ id, boxes: [estimateOverlayBox(text)], time });
    if (text.moveFrom) entries.push({ id: `${id}:from`, boxes: [estimateOverlayBox({ ...text, ...text.moveFrom })], time });
  };
  const addImage = (id: string, image: ImageOverlay, time: Span) => {
    entries.push({ id, boxes: [imageBox(image)], time });
    if (image.moveFrom) entries.push({ id: `${id}:from`, boxes: [imageBox({ ...image, ...image.moveFrom })], time });
  };
  const forever = Number.POSITIVE_INFINITY;
  (items.globalOverlays ?? []).forEach((text, i) => addText(`go${i}`, text, timeOf(text, 0, forever)));
  (items.globalShapes ?? []).forEach((shape, i) =>
    entries.push({ id: `gs${i}`, boxes: boxesOf({ texts: [], shapes: [shape], images: [] }), time: timeOf(shape, 0, forever) })
  );
  (items.globalImages ?? []).forEach((image, i) => addImage(`gi${i}`, image, timeOf(image, 0, forever)));
  let offset = 0;
  items.clips.forEach((clip, j) => {
    const end = clip.durationInSeconds !== undefined ? offset + clip.durationInSeconds : forever;
    (clip.overlays ?? []).forEach((text, i) => addText(`c${j}o${i}`, text, timeOf(text, offset, end)));
    (clip.images ?? []).forEach((image, i) => addImage(`c${j}i${i}`, image, timeOf(image, offset, end)));
    // 長さの分からないクリップの後は、時刻で分けない(全部同じ時に出るものとして扱う)
    offset = Number.isFinite(end) ? end : 0;
  });
  return entries;
};

const spanOf = (boxes: BoxPercent[]) => ({ top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) });
const boundsOf = (boxes: BoxPercent[]): BoxPercent => ({
  left: Math.min(...boxes.map((b) => b.left)),
  right: Math.max(...boxes.map((b) => b.right)),
  ...spanOf(boxes),
});
const mapBox = (fit: Fit, box: BoxPercent): BoxPercent => ({
  left: fit.cx + (box.left - fit.cx) * fit.s + fit.dx,
  right: fit.cx + (box.right - fit.cx) * fit.s + fit.dx,
  top: fit.cy + (box.top - fit.cy) * fit.s + fit.dy,
  bottom: fit.cy + (box.bottom - fit.cy) * fit.s + fit.dy,
});
const touches = (a: BoxPercent, b: BoxPercent, margin = 0) =>
  a.left < b.right + margin && b.left < a.right + margin && a.top < b.bottom + margin && b.top < a.bottom + margin;

/** 近くにある物(縦も横も、間が2.5%より近い)どうしのまとまり。 */
const GROUP_MARGIN = 2.5;
export const groupsOf = (entries: Entry[]): Entry[][] => {
  const parent = entries.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const bounds = entries.map((entry) => boundsOf(entry.boxes));
  // 動く前の位置(":from")は一瞬しか出ないので、ほかの物とつなげない(冒頭に真ん中へ大きく出すタイトルが、左の枠と
  // つながって一緒に縮んだ)。ただし、ほかの物とぴったり同じ所(大きく出した写真から枠へ動く写真)は、その物と同じまとまりにする
  const isFrom = entries.map((entry) => entry.id.endsWith(":from"));
  const same = (a: BoxPercent, b: BoxPercent) =>
    Math.abs(a.left - b.left) < 0.5 && Math.abs(a.right - b.right) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.bottom - b.bottom) < 0.5;
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      // 同じ時に画面に出ない物はつなげない(締めの文字と、途中の写真の名前など)
      if (!sameTime(entries[i].time, entries[j].time)) continue;
      const linked = isFrom[i] || isFrom[j] ? same(bounds[i], bounds[j]) : touches(bounds[i], bounds[j], GROUP_MARGIN);
      if (linked) parent[root(i)] = root(j);
    }
  }
  const groups = new Map<number, Entry[]>();
  entries.forEach((entry, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), entry]));
  return [...groups.values()];
};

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
  return mergeRows(clusters.map((cluster) => cluster.entries));
};

/** 同じ大きさで縦か横に並ぶ箱(ランキングの枠の列・比べるカードの行)。 */
const inRow = (a: BoxPercent, b: BoxPercent) => {
  const near = (x: number, y: number) => Math.abs(x - y) < 0.5;
  return (
    near(a.right - a.left, b.right - b.left) &&
    near(a.bottom - a.top, b.bottom - b.top) &&
    ((near(a.left, b.left) && near(a.right, b.right)) || (near(a.top, b.top) && near(a.bottom, b.bottom)))
  );
};

/**
 * 同じ大きさで並ぶ物(箱が1つだけの物)が別々のまとまりに分かれていたら、そのまとまりどうしを1つにする。
 * (12/1 ランキングいつもの②: 縦に重なる物でまとめると、下の3つの枠だけが右の大きな写真と同じまとまりになり、
 *  下の3つだけ細くなった)
 */
export const mergeRows = <E extends { id: string; boxes: BoxPercent[] }>(groups: E[][]): E[][] => {
  const parent = groups.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const singles = groups.flatMap((group, g) =>
    group.filter((entry) => entry.boxes.length === 1 && !entry.id.endsWith(":from")).map((entry) => ({ g, box: entry.boxes[0] }))
  );
  for (let i = 0; i < singles.length; i++)
    for (let j = i + 1; j < singles.length; j++)
      if (singles[i].g !== singles[j].g && inRow(singles[i].box, singles[j].box)) parent[root(singles[i].g)] = root(singles[j].g);
  const merged = new Map<number, E[]>();
  groups.forEach((group, g) => merged.set(root(g), [...(merged.get(root(g)) ?? []), ...group]));
  return [...merged.values()];
};

const NONE: Fit = { s: 1, cx: 50, cy: 50, dx: 0, dy: 0 };

/**
 * まとまりごとに寄せる。寄せた後に、同じ時に出る物どうしが、前は離れていたのにぶつかる時は、ぶつかったまとまりを
 * 「はみ出していない側を動かさずに縮める」寄せ方に変えて試し直す(左の枠を上へずらすと、上のタイトルにぶつかった)。
 * それでもぶつかるなら null。
 */
const fitGroups = (groups: Entry[][], avoid?: Band): Map<string, Fit> | null => {
  const pivoted = new Set<number>();
  for (let round = 0; round <= groups.length; round++) {
    const fits = groups.map((group, g) => guideFitFor(group.flatMap((entry) => entry.boxes), avoid, pivoted.has(g)) ?? NONE);
    const moved = groups.flatMap((group, g) =>
      group.map((entry) => {
        const before = boundsOf(entry.boxes);
        return { group: g, time: entry.time, before, after: mapBox(fits[g], before) };
      })
    );
    const clash = (() => {
      for (let i = 0; i < moved.length; i++) {
        for (let j = i + 1; j < moved.length; j++) {
          const a = moved[i];
          const b = moved[j];
          if (a.group !== b.group && sameTime(a.time, b.time) && !touches(a.before, b.before) && touches(a.after, b.after)) return [a.group, b.group];
        }
      }
      return null;
    })();
    if (!clash) {
      const result = new Map<string, Fit>();
      groups.forEach((group, g) => group.forEach((entry) => result.set(entry.id, fits[g])));
      return result;
    }
    // ぶつかった2つのうち、大きい方から寄せ方を変える
    const area = (g: number) => {
      const b = boundsOf(groups[g].flatMap((entry) => entry.boxes));
      return (b.right - b.left) * (b.bottom - b.top);
    };
    const next = clash.filter((g) => !pivoted.has(g)).sort((a, b) => area(b) - area(a))[0];
    if (next === undefined) return null;
    pivoted.add(next);
  }
  return null;
};

/**
 * 寄せ方(id → 寄せ方)。次の順に試し、まとまりどうしがぶつからない最初の物を使う。
 * 1. 近くにある物ごとのまとまり(左の枠と右の写真は別々にずらすだけ。縮めない)
 * 2. 縦に重なる物ごとのまとまり
 * 3. 全部を1つとして寄せる
 */
const fitsFor = (entries: Entry[], avoid?: Band): Map<string, Fit> | null => {
  const all = guideFitFor(entries.flatMap((entry) => entry.boxes), avoid);
  if (!all) return null;
  return fitGroups(groupsOf(entries), avoid) ?? fitGroups(clustersOf(entries), avoid) ?? new Map(entries.map((entry) => [entry.id, all]));
};

/**
 * 字幕以外の画面に置く物(タイトル・項目名・枠・カード・写真・丸・図)を、内側の線の中へ収める。
 * 1つずつ寄せるとランキングの枠と順位の数字・写真の並びがずれるので、近くにある物はひとまとまりにし、
 * まとまりの外側の範囲が線に入るよう、同じ倍率で縮めて同じだけずらす(並び方・大きさの比は手本のまま)。
 * 離れたまとまり(上のタイトルと下のカード、左の枠と右の写真等)は別々に寄せ、入る物はずらすだけで縮めない。
 * ずらしてまとまりどうしがぶつかる時は、縦に重なる物ごと、それでもだめなら全部を1つとして寄せる。もう線の中なら何も変えない。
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
    const pick = (id: string) => fits.get(id) ?? NONE;
    const text = (id: string, t: TextOverlay) => fitText(pick(id), t, fits.get(`${id}:from`) ?? pick(id));
    const shape = (id: string, s: ShapeOverlay) => fitShape(pick(id), s);
    const image = (id: string, i: ImageOverlay) => fitImage(pick(id), i, fits.get(`${id}:from`) ?? pick(id));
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
