import type { ReferenceTemplate, TemplateBox } from "@/lib/editSteps/template";
import { dominantColors, plateAround } from "./extract";
import type { ReferenceTexts } from "./reproTest";
import type { Raster, Rgb } from "./reproMeasure";

/**
 * 箱を縦に積む手本(看護師の「医療用語 変換チャレンジ」: 赤い札「一般用語」の白い箱と、青い札「医療用語」の白い箱が上下に並び、
 * 左上に「1/8問」の番号が出る)を、型の比べるカード(compare)の縦積みとして足す(2026-12-16 内藤さん「型に足りない場所を足す」)。
 * 手本の文言を読んだ記録(再現テストの文言。AIはこれを読む時に1回だけ使った)で、札・箱の言葉・番号のおよその所を見つけ、
 * 箱・札・字の色と大きさは手本の画素から測る(AIは使わない)。測った後の細かい合わせは、再現テストの回でする。
 */

type Item = ReferenceTexts[number];
type Found = { label: string; xPercent: number; yPercent: number; seconds: number[] };

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
const hex = (rgb: Rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const gap = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
/** 色の鮮やかさ(一番大きい値と小さい値の差)。 */
const vivid = (rgb: Rgb) => Math.max(...rgb) - Math.min(...rgb);

/** 同じ文言の物を1つにまとめ、3場面以上に出ている物だけ返す。 */
const groupsOf = (items: Item[]): Found[] => {
  const map = new Map<string, Item[]>();
  for (const item of items) map.set(item.text.replace(/\s/g, ""), [...(map.get(item.text.replace(/\s/g, "")) ?? []), item]);
  return [...map.entries()]
    .map(([label, list]) => ({ label, xPercent: median(list.map((i) => i.xPercent)), yPercent: median(list.map((i) => i.yPercent)), seconds: [...new Set(list.map((i) => i.seconds))] }))
    .filter((group) => group.seconds.length >= 3);
};

export type StackedLayout = {
  names: Found[];
  /** 名前ごとの、箱の中の言葉のおよその所(名前と同じ順)。 */
  contents: { xPercent: number; yPercent: number; seconds: number[] }[];
  counter: (Found & { format: string }) | null;
  /** 札が手本の最後の場面に出ていない(最後の話題の後に箱が消える)。 */
  leaveBeforeEnd: boolean;
  /** 札が出ている場面に、ふつうの字幕が1つも無い(箱が出ている間は字幕を出さない)。 */
  hideCaptions: boolean;
  /** 箱の言葉に重ねる丸の印(看護師の手本の正解の赤い丸)。丸が出る箱(0から)と、出ている場面。 */
  mark: { boxIndex: number; seconds: number[] } | null;
};

/**
 * 文言の記録が、箱を縦に積む手本の形か。札(cardName)が2つ以上、ほぼ同じ横の位置に縦に並び、
 * それぞれのすぐ下(20%以内)に、場面ごとに変わる言葉(topic)が出ている時。
 */
export const stackedLayoutOf = (texts: ReferenceTexts): StackedLayout | null => {
  const names = groupsOf(texts.filter((item) => item.part === "cardName" && item.text)).sort((a, b) => a.yPercent - b.yPercent);
  if (names.length < 2 || names.length > 4) return null;
  if (Math.max(...names.map((n) => n.xPercent)) - Math.min(...names.map((n) => n.xPercent)) > 8) return null;
  if (names.some((name, i) => i > 0 && name.yPercent - names[i - 1].yPercent < 8)) return null;
  // 箱の中の言葉は、読み取りで「その他」になることがある(2027-01-01 看護師: 「白い箱(文字なし・一般用語の欄)・転んだなど」)。番号と丸は除く
  const topics = texts.filter((item) => (item.part === "topic" || (item.part === "other" && !/^\s*\d+\s*[/／]\s*\d+|丸|円|○/.test(item.text))) && item.text);
  const contents = names.map((name, i) => {
    const below = names[i + 1]?.yPercent ?? name.yPercent + 20;
    const list = topics.filter((item) => item.yPercent > name.yPercent && item.yPercent < Math.min(below, name.yPercent + 20));
    return list.length >= 2 ? { xPercent: median(list.map((x) => x.xPercent)), yPercent: median(list.map((x) => x.yPercent)), seconds: [...new Set(list.map((x) => x.seconds))] } : null;
  });
  if (contents.some((c) => c === null)) return null;
  // 番号(「1/8問」): 場面ごとに数字が変わるので、数字を除いた形でまとめる
  const numbered = texts.filter((item) => (item.part === "frameNumber" || item.part === "topic" || item.part === "other") && /^\s*\d+\s*[/／]\s*\d+/.test(item.text));
  const counter =
    numbered.length >= 3
      ? {
          label: numbered[0].text,
          xPercent: median(numbered.map((i) => i.xPercent)),
          yPercent: median(numbered.map((i) => i.yPercent)),
          seconds: [...new Set(numbered.map((i) => i.seconds))],
          format: numbered[0].text.trim().replace(/^\d+/, "{n}").replace(/([/／]\s*)\d+/, "$1{total}"),
        }
      : null;
  const lastShot = Math.max(...texts.map((item) => item.seconds));
  const leaveBeforeEnd = names.every((name) => !name.seconds.includes(lastShot));
  const boxShots = new Set(names.flatMap((name) => name.seconds));
  const hideCaptions = !texts.some((item) => item.part === "caption" && item.text && boxShots.has(item.seconds));
  // 丸の印: 「丸」と読まれた物が、どれかの箱の言葉の所(縦4%以内)に3場面以上
  const circles = texts.filter((item) => item.part === "other" && /丸|円|○/.test(item.text));
  const boxIndex = (contents as StackedLayout["contents"]).findIndex((c) => circles.filter((item) => Math.abs(item.yPercent - c.yPercent) < 4).length >= 3);
  const mark = boxIndex >= 0 ? { boxIndex, seconds: [...new Set(circles.filter((item) => Math.abs(item.yPercent - contents[boxIndex]!.yPercent) < 4).map((item) => item.seconds))] } : null;
  return { names, contents: contents as StackedLayout["contents"], counter, leaveBeforeEnd, hideCaptions, mark };
};

/** 箱の中で、その色に近い画素がある行の、上の端から下の端までの高さ(px)と、左の端(px)。 */
const inkOf = (raster: Raster, box: TemplateBox, color: Rgb, limit = 60) => {
  const { pixels, width, height } = raster;
  const x0 = Math.max(0, Math.round(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width - 1, Math.round(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.round(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height - 1, Math.round(((box.yPercent + box.heightPercent / 2) / 100) * height));
  let top = -1;
  let bottom = -1;
  let left = width;
  for (let y = y0; y <= y1; y++) {
    let n = 0;
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 3;
      if (gap([pixels[i], pixels[i + 1], pixels[i + 2]], color) < limit) {
        n++;
        left = Math.min(left, x);
      }
    }
    if (n >= 2) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  return top < 0 ? null : { heightPx: bottom - top + 1, centerYPercent: (((top + bottom) / 2) / height) * 100, leftPercent: (left / width) * 100 };
};

/** 箱の中で、その色に近い画素が広がる範囲(%)。無ければ null。 */
const extentOf = (raster: Raster, box: TemplateBox, color: Rgb, limit = 50): TemplateBox | null => {
  const { pixels, width, height } = raster;
  const x0 = Math.max(0, Math.round(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width - 1, Math.round(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.round(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height - 1, Math.round(((box.yPercent + box.heightPercent / 2) / 100) * height));
  const rows: number[] = [];
  const cols: number[] = [];
  for (let y = y0; y <= y1; y++) {
    let n = 0;
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 3;
      if (gap([pixels[i], pixels[i + 1], pixels[i + 2]], color) < limit) n++;
    }
    // 札の板の行: 板の色が、横に10px以上ある行
    if (n >= 10) rows.push(y);
  }
  if (rows.length < 8) return null;
  const top = rows[0];
  const bottom = rows[rows.length - 1];
  for (let x = x0; x <= x1; x++) {
    let n = 0;
    for (let y = top; y <= bottom; y++) {
      const i = (y * width + x) * 3;
      if (gap([pixels[i], pixels[i + 1], pixels[i + 2]], color) < limit) n++;
    }
    if (n >= (bottom - top + 1) * 0.3) cols.push(x);
  }
  if (cols.length < 8) return null;
  const left = cols[0];
  const right = cols[cols.length - 1];
  return { xPercent: (((left + right) / 2) / width) * 100, yPercent: (((top + bottom) / 2) / height) * 100, widthPercent: ((right - left + 1) / width) * 100, heightPercent: ((bottom - top + 1) / height) * 100 };
};

/** 箱の中の鮮やかな画素(赤・青の札など)だけの、真ん中の色。鮮やかな画素が少なければ null。 */
const vividColorIn = (raster: Raster, box: TemplateBox): Rgb | null => {
  const { pixels, width, height } = raster;
  const x0 = Math.max(0, Math.round(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width - 1, Math.round(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.round(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height - 1, Math.round(((box.yPercent + box.heightPercent / 2) / 100) * height));
  const list: Rgb[] = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 3;
      const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (vivid(rgb) > 100) list.push(rgb);
    }
  if (list.length < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.1) return null;
  return [0, 1, 2].map((c) => median(list.map((rgb) => rgb[c]))) as Rgb;
};

/** 字の高さ(px)から、文字の大きさ(px)。漢字・かなは文字の大きさの約88%の高さに描かれる。 */
const fontPxOf = (inkPx: number) => Math.round(Math.min(140, Math.max(24, inkPx / 0.88)));

/**
 * 手本の画素から、縦に積んだ箱の型(compare)を測る。測れない所があれば null(型は今のまま)。
 * frameAt は手本のその秒の絵(横1080×縦1920)。
 */
export const measureStackedCards = async (
  layout: StackedLayout,
  frameAt: (seconds: number) => Promise<Raster>
): Promise<NonNullable<ReferenceTemplate["compare"]> | null> => {
  const boxes: TemplateBox[] = [];
  const cards: NonNullable<NonNullable<ReferenceTemplate["compare"]>["cards"]> = [];
  let plateColor: Rgb | null = null;
  let nameSize = 0;
  let nameColor: Rgb | null = null;
  let contentColor: Rgb | null = null;
  let contentSize = 0;
  const at: { dxPercent: number; dyPercent: number }[] = [];
  for (const [i, name] of layout.names.entries()) {
    const content = layout.contents[i];
    // 箱の中の言葉と札の両方が出ている場面(無ければ札の場面)
    // 2027-01-01 看護師: 最初の場面では箱が空のことがある(言葉の色が測れず、箱を足せなかった)。言葉の色が見つかる場面を順に探す
    const around = { xPercent: content.xPercent, yPercent: content.yPercent, widthPercent: 50, heightPercent: 4 };
    const candidates = [...content.seconds.filter((s) => name.seconds.includes(s)), ...(content.seconds.some((s) => name.seconds.includes(s)) ? [] : [name.seconds[0]])];
    let raster = await frameAt(candidates[0]);
    let colors = dominantColors(raster.pixels, raster.width, raster.height, around);
    for (const seconds of candidates) {
      const tried = await frameAt(seconds);
      const found = dominantColors(tried.pixels, tried.width, tried.height, around);
      if (found.length > 0 && found.some((c) => gap(c, found[0]) > 80)) {
        raster = tried;
        colors = found;
        break;
      }
    }
    if (colors.length === 0) return null;
    const plate = colors[0];
    const rect = plateAround(raster.pixels, raster.width, raster.height, { ...around, widthPercent: 60, heightPercent: 8 }, hex(plate));
    if (!rect) return null;
    const box = { xPercent: round2((rect.leftPercent + rect.rightPercent) / 2), yPercent: round2(rect.topPercent + rect.heightPercent / 2), widthPercent: round2(rect.rightPercent - rect.leftPercent), heightPercent: round2(rect.heightPercent) };
    boxes.push(box);
    plateColor ??= plate;
    // 箱の中の言葉の色と大きさ: 箱の色ではない色のうち一番多い物
    const textColor = colors.find((c) => gap(c, plate) > 80);
    if (textColor) {
      contentColor ??= textColor;
      // 言葉の高さのまわりだけ(箱の上の辺に重なる札を入れない)
      const ink = inkOf(raster, { xPercent: box.xPercent, yPercent: content.yPercent, widthPercent: box.widthPercent * 0.8, heightPercent: Math.min(box.heightPercent * 0.6, 7) }, textColor);
      if (ink) contentSize = Math.max(contentSize, fontPxOf(ink.heightPx));
    }
    // 札: 名前の辺りで一番鮮やかな色が札の板(白い箱の上の辺に重なっているので、一番多い色は箱の白のことがある)。字は板の上の、板と違う色
    const tagArea = { xPercent: name.xPercent, yPercent: name.yPercent, widthPercent: 12, heightPercent: 2.4 };
    const band = vividColorIn(raster, { ...tagArea, widthPercent: 20, heightPercent: 3 });
    if (!band) return null;
    const tagPlate = extentOf(raster, { ...tagArea, widthPercent: 30, heightPercent: 5 }, band);
    if (!tagPlate) return null;
    const ink = dominantColors(raster.pixels, raster.width, raster.height, tagPlate, 0.03).find((c) => gap(c, band) > 100);
    if (!ink) return null;
    const nameInk = inkOf(raster, { ...tagPlate, widthPercent: tagPlate.widthPercent * 0.9, heightPercent: tagPlate.heightPercent * 0.9 }, ink);
    if (nameInk) nameSize = Math.max(nameSize, fontPxOf(nameInk.heightPx));
    nameColor ??= ink;
    cards.push({ nameBand: hex(band) });
    const tagX = tagPlate.xPercent;
    const tagY = tagPlate.yPercent;
    at.push({ dxPercent: round2(tagX - (box.xPercent - box.widthPercent / 2)), dyPercent: round2(tagY - (box.yPercent - box.heightPercent / 2)) });
  }
  if (!plateColor || !nameColor || !contentColor || nameSize === 0 || contentSize === 0) return null;
  // 番号: 鮮やかな色(黄色など)の字。左端と高さを測る
  let topic: NonNullable<ReferenceTemplate["compare"]>["topic"];
  if (layout.counter) {
    const raster = await frameAt(layout.counter.seconds[0]);
    const area = { xPercent: layout.counter.xPercent, yPercent: layout.counter.yPercent, widthPercent: 14, heightPercent: 3 };
    const colors = dominantColors(raster.pixels, raster.width, raster.height, area, 0.02);
    const fill = [...colors].sort((a, b) => vivid(b) - vivid(a))[0];
    const ink = fill ? inkOf(raster, area, fill) : null;
    if (fill && ink)
      topic = {
        xPercent: round2(ink.leftPercent),
        yPercent: round2(ink.centerYPercent),
        fontSizePx: fontPxOf(ink.heightPx),
        look: { fontFamily: "Noto Sans JP", color: hex(fill) },
        format: layout.counter.format,
      };
  }
  // 丸の印: 箱の真ん中のまわりの鮮やかな赤い画素の広がりから、直径・高さ・太さを測る
  let marker: NonNullable<ReferenceTemplate["compare"]>["marker"];
  if (layout.mark) {
    const box = boxes[layout.mark.boxIndex];
    const raster = await frameAt(layout.mark.seconds[0]);
    if (box) marker = measureCircle(raster, box, layout.mark.boxIndex);
  }
  const left = Math.min(...boxes.map((b) => b.xPercent - b.widthPercent / 2));
  const right = Math.max(...boxes.map((b) => b.xPercent + b.widthPercent / 2));
  return {
    row: { yPercent: round2((boxes[0].yPercent + boxes[boxes.length - 1].yPercent) / 2), heightPercent: boxes[0].heightPercent, leftPercent: round1(left), rightPercent: round1(right), gapPercent: 0 },
    boxes,
    tagWords: layout.names.map((name) => name.label),
    ...(layout.leaveBeforeEnd ? { leaveBeforeEnd: true } : {}),
    ...(layout.hideCaptions ? { hideCaptions: true } : {}),
    shape: { fillColor: hex(plateColor), fillOpacity: 1, borderWidthPx: 0, cornerRadiusPx: 0 },
    content: "text",
    name: { fontSizePx: nameSize, look: { fontFamily: "Noto Sans JP", color: hex(nameColor) }, fromBottomPercent: 0, at: { dxPercent: median(at.map((a) => a.dxPercent)), dyPercent: median(at.map((a) => a.dyPercent)) } },
    cards,
    contentText: { fontSizePx: contentSize, look: { fontFamily: "Noto Sans JP", color: hex(contentColor) } },
    ...(topic ? { topic } : {}),
    ...(marker ? { marker } : {}),
  };
};

/** 箱の真ん中のまわりの赤い丸を測る(箱の左の札の青・赤を入れないよう、真ん中の、箱の高さの1.6倍の幅だけを見る)。 */
const measureCircle = (raster: Raster, box: TemplateBox, boxIndex: number): NonNullable<NonNullable<ReferenceTemplate["compare"]>["marker"]> | undefined => {
  const { pixels, width, height } = raster;
  const boxHpx = (box.heightPercent / 100) * height;
  const cx = (box.xPercent / 100) * width;
  const cy = (box.yPercent / 100) * height;
  const half = boxHpx * 0.8;
  const reds: [number, number][] = [];
  const colors: Rgb[] = [];
  for (let y = Math.max(0, Math.round(cy - half)); y <= Math.min(height - 1, Math.round(cy + half)); y++)
    for (let x = Math.max(0, Math.round(cx - half)); x <= Math.min(width - 1, Math.round(cx + half)); x++) {
      const i = (y * width + x) * 3;
      const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (vivid(rgb) > 100 && rgb[0] > rgb[1] + 60 && rgb[0] > rgb[2] + 60) {
        reds.push([x, y]);
        colors.push(rgb);
      }
    }
  if (reds.length < 200) return undefined;
  const xs = reds.map(([x]) => x).sort((a, b) => a - b);
  const ys = reds.map(([, y]) => y).sort((a, b) => a - b);
  // 端の数画素(にじみ)を除いた広がり
  const lo = (list: number[]) => list[Math.floor(list.length * 0.01)];
  const hi = (list: number[]) => list[Math.ceil(list.length * 0.99) - 1];
  const left = lo(xs);
  const right = hi(xs);
  const top = lo(ys);
  const bottom = hi(ys);
  const diameter = (right - left + bottom - top) / 2;
  // 太さ: 丸の真ん中の高さの行で、左の端から赤が続く長さ
  const midY = Math.round((top + bottom) / 2);
  const row = new Set(reds.filter(([, y]) => Math.abs(y - midY) <= 1).map(([x]) => x));
  let run = 0;
  for (let x = left; x < right && (row.has(x) || row.has(x + 1)); x++) run++;
  const boxWpx = (box.widthPercent / 100) * width;
  const boxTop = cy - boxHpx / 2;
  return {
    color: hex([0, 1, 2].map((c) => median(colors.map((rgb) => rgb[c]))) as Rgb),
    strokeWidthPx: Math.max(2, Math.round(run)),
    diameterRatio: round2(diameter / boxWpx),
    centerFromTopRatio: round2(((top + bottom) / 2 - boxTop) / boxHpx),
    boxIndex,
    delaySeconds: 0.5,
  };
};
