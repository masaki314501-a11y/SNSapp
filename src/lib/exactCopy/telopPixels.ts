import { findTitleLayers, stableImageOf } from "./stableTitle";

/**
 * 字幕・強調・締めのテロップの色を、テロップの画素そのものから測る(2026-12-02 内藤さんの見立て・鈴木さんの②)。
 * 以前は、AIの答えた色を、字幕の箱の中で多い色のうち近い色に寄せていた。箱には背景や服の色も入るため、
 * 手本に無い色(ランキングの手本のピンク #E480E4)が型に入り、手本にある色(赤い字・白い縁)が抜けた。
 *
 * 測り方(タイトルの stableTitle.ts と同じ):
 * 1. その秒の前後(±0.12秒)の3枚の、テロップの箱のまわりだけを切り抜き、3枚とも同じ色の画素だけを残す(動く人は消える)
 * 2. 箱の外側から、色がなだらかにつながる所を背景として塗る(くっきりした字の縁で止まる)
 * 3. 残った字のかたまりを、背景から何段目かで分け、一番奥を字の色、その外を縁(か帯)の色とする
 * AIの答えた色は使わない(AIからは、テロップのある秒と箱だけを使う)。
 */

export type Box = { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number };
export type TelopLayers = { fill: string; edge: string | null; outer: string | null };

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const l1 = (a: string, b: string) => {
  const x = rgbOf(a);
  const y = rgbOf(b);
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]);
};

/** 箱のまわり(横は箱の幅の15%、縦は箱の高さの35%を足す)を、画面(RGB)から切り抜く。 */
export const cropAround = (frame: Uint8Array, width: number, height: number, box: Box) => {
  const marginX = Math.max(1.5, box.widthPercent * 0.15);
  const marginY = Math.max(1, box.heightPercent * 0.35);
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2 - marginX) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2 + marginX) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent / 2 - marginY) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent / 2 + marginY) / 100) * height));
  const w = Math.max(0, x1 - x0);
  const h = Math.max(0, y1 - y0);
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) out.set(frame.subarray(((y + y0) * width + x0) * 3, ((y + y0) * width + x1) * 3), y * w * 3);
  return { pixels: out, width: w, height: h };
};

/** 1つの秒の3枚(同じ大きさの画面)から、箱の中のテロップの字・縁・外側の線の色を測る。測れなければ null。 */
export const measureTelopAt = (frames: Uint8Array[], width: number, height: number, box: Box): TelopLayers | null => {
  if (frames.length < 2) return null;
  const crops = frames.map((frame) => cropAround(frame, width, height, box));
  const { width: w, height: h } = crops[0];
  if (w < 20 || h < 10) return null;
  const image = stableImageOf(
    crops.map((crop) => crop.pixels),
    w,
    h,
    0.99
  );
  const lines = findTitleLayers(image, { top: 0, bottom: 100 }, 1);
  if (!lines) return null;
  // 字の色と縁の色の組ごとに、横の幅を足し、一番広い組をそのテロップの色とする
  const tally = new Map<string, { fill: string; edge: string | null; outer: string | null; width: number }>();
  for (const line of lines)
    for (const segment of line.segments) {
      const key = `${segment.fill}|${segment.stroke ?? ""}`;
      const entry = tally.get(key) ?? { fill: segment.fill, edge: segment.stroke, outer: segment.outer, width: 0 };
      entry.width += segment.right - segment.left;
      tally.set(key, entry);
    }
  const best = [...tally.values()].sort((a, b) => b.width - a.width)[0];
  if (!best) return null;
  // 縁を層として分けられなかった時(縁が細くぼけている・字が縁より明るい白など)は、字の色の画素のすぐ外側の輪で縁の色を測る
  const edge = best.edge ?? ringColor(image.color, image.stable, w, h, best.fill);
  return { fill: best.fill, edge, outer: best.outer };
};

/**
 * 字の色(fill。差60以内)の画素を、外へ1〜6画素(1080幅)広げた輪の中で、どの3枚でも同じだった画素の色を近い色どうしでまとめ、
 * 一番多い色を縁とする。字の色に近い色・輪の4割に満たない色は縁としない(背景が写っているだけの時)。測れなければ null。
 */
export const ringColor = (color: Uint8Array, stable: Uint8Array, w: number, h: number, fill: string): string | null => {
  const target = rgbOf(fill);
  const isFill = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++)
    isFill[i] = Math.abs(color[i * 3] - target[0]) + Math.abs(color[i * 3 + 1] - target[1]) + Math.abs(color[i * 3 + 2] - target[2]) <= 60 ? 1 : 0;
  // 字の色の画素から何画素離れているか(4方向の距離)
  const far = new Int32Array(w * h).fill(1 << 20);
  const queue: number[] = [];
  for (let i = 0; i < w * h; i++)
    if (isFill[i]) {
      far[i] = 0;
      queue.push(i);
    }
  if (queue.length < 50) return null;
  for (let head = 0; head < queue.length; head++) {
    const p = queue[head];
    if (far[p] >= 6) continue;
    const x = p % w;
    const y = (p / w) | 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const q = ny * w + nx;
      if (far[q] > far[p] + 1) {
        far[q] = far[p] + 1;
        queue.push(q);
      }
    }
  }
  const groups: { seed: number[]; sum: number[]; n: number }[] = [];
  let total = 0;
  for (let i = 0; i < w * h; i++) {
    if (far[i] < 1 || far[i] > 6 || !stable[i]) continue;
    const c = [color[i * 3], color[i * 3 + 1], color[i * 3 + 2]];
    if (Math.abs(c[0] - target[0]) + Math.abs(c[1] - target[1]) + Math.abs(c[2] - target[2]) <= 90) continue;
    total++;
    const group = groups.find((g) => Math.abs(g.seed[0] - c[0]) + Math.abs(g.seed[1] - c[1]) + Math.abs(g.seed[2] - c[2]) < 60);
    if (group) {
      group.sum = group.sum.map((v, k) => v + c[k]);
      group.n++;
    } else groups.push({ seed: c, sum: [...c], n: 1 });
  }
  const top = groups.sort((a, b) => b.n - a.n)[0];
  if (!top || total === 0 || top.n < total * 0.4) return null;
  return `#${top.sum.map((v) => Math.round(v / top.n).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
};

/**
 * 何秒かで測った結果を、近い色の組(字・縁とも差60以内)でまとめ、一番多い組を返す。
 * 字と縁が逆に測れた秒(白い字・青い縁 ⇔ 青い字・白い縁)も同じ組に数え、向きは組の中で多い方にする
 * (縁がぼけていると、秒によって層の順番が逆に測れることがある。日韓の手本の12.5秒)。
 * 測れた秒が1つも無ければ null。count は一番多い組の秒の数、total は測れた秒の数。
 */
export const commonTelop = (results: (TelopLayers | null)[]): (TelopLayers & { count: number; total: number }) | null => {
  const found = results.filter((result): result is TelopLayers => result !== null);
  if (found.length === 0) return null;
  const near = (a: string | null, b: string | null) => (!a || !b ? a === b : l1(a, b) <= 60);
  const groups: { members: TelopLayers[]; flipped: number }[] = [];
  for (const result of found) {
    const same = groups.find((g) => near(g.members[0].fill, result.fill) && near(g.members[0].edge, result.edge));
    if (same) {
      same.members.push(result);
      continue;
    }
    const reversed = result.edge ? groups.find((g) => near(g.members[0].fill, result.edge) && near(g.members[0].edge, result.fill)) : undefined;
    if (reversed) {
      reversed.members.push({ fill: result.edge!, edge: result.fill, outer: result.outer });
      reversed.flipped++;
      continue;
    }
    groups.push({ members: [result], flipped: 0 });
  }
  const best = groups.sort((a, b) => b.members.length - a.members.length)[0];
  const lead = best.members[0];
  // 逆に測れた秒の方が多ければ、向きを逆にする
  const flip = best.flipped * 2 > best.members.length && lead.edge;
  return { ...(flip ? { fill: lead.edge!, edge: lead.fill, outer: lead.outer } : lead), count: best.members.length, total: found.length };
};

/** 画面(RGB)を縦横半分にする(2×2の画素の平均)。 */
export const halfSize = (frame: Uint8Array, width: number, height: number): Uint8Array => {
  const w = width >> 1;
  const h = height >> 1;
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        const a = ((2 * y) * width + 2 * x) * 3 + c;
        const b = ((2 * y + 1) * width + 2 * x) * 3 + c;
        out[(y * w + x) * 3 + c] = (frame[a] + frame[a + 3] + frame[b] + frame[b + 3] + 2) >> 2;
      }
  return out;
};

/**
 * 1つの秒の3枚(1080×1920など)から測る。縁がぼけて層に分かれないことがあり、分かれ方は大きさで変わるので
 * (日韓の手本の白い字・青い縁は半分の大きさだけで分かれた)、半分の大きさで先に測り、縁が取れなければ元の大きさで測る。
 */
export const measureTelopBothSizes = (frames: Uint8Array[], width: number, height: number, box: Box): TelopLayers | null => {
  const half = measureTelopAt(
    frames.map((frame) => halfSize(frame, width, height)),
    width >> 1,
    height >> 1,
    box
  );
  if (half?.edge) return half;
  const full = measureTelopAt(frames, width, height, box);
  return full?.edge ? full : (half ?? full);
};

/**
 * テロップらしい色か: 白に近い(どの色も200以上)・黒に近い(どの色も60以下)・鮮やか(一番明るい色が150以上で、彩りが35%以上)。
 * 茶色・灰色は、顔・髪・服を拾った時の色なので、テロップの色として数えない(ランキングの手本の「明らかにお綺麗」で、
 * 前後の秒の顔と髪を測り、灰色がかった白・茶色になった)。
 */
export const isTelopColor = (hex: string): boolean => {
  const [r, g, b] = rgbOf(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return min >= 200 || max <= 60 || (max >= 150 && (max - min) / max >= 0.35);
};

/** 字と縁(縁が無ければ字だけ)が、どちらもテロップらしい色か。 */
export const isTelopLook = (look: TelopLayers): boolean => isTelopColor(look.fill) && (!look.edge || isTelopColor(look.edge));
