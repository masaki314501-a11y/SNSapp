/**
 * 手本の再現テスト(2026-12-14)で使う、画素の測り方。AIは使わない。
 * 型どおりに無地の上へ描いた絵から「字の所」と「縁の所」を取り出し、それを手本の画面の上で少しずつずらし・大きさを変えて重ね、
 * 一番よく重なる所を探す。重なった所の、ずれ・大きさ・色・縁の太さを数字で返す。
 */
export type Raster = { pixels: Uint8Array; width: number; height: number };
export type Rgb = [number, number, number];
export type PxBox = { x0: number; y0: number; x1: number; y1: number };

export const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
export const hexOf = (rgb: Rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
export const colorGapRgb = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 縁の外をどこまで見るか(px。横1080の時)。 */
const REACH = 36;

/**
 * 描いた側の縁の太さ(縁の色で終わりが見つからない時だけ): 字から外へ1画素ずつ見て、縁の無い同じ地の絵と色が違う所が半分より多く続く所まで。
 * 縁の色で探すと、縁の色が地の色(暗い紺)に近い時に終わりが見つからず、上限の36pxになっていた(12/16 日韓のタイトル2行目・ランキングの番号)。
 */
const drawnEdgeWidth = <P extends { d: number }>(around: P[], differs: (p: P) => boolean): number | null => {
  const rings = new Map<number, { all: number; hit: number }>();
  for (const p of around) {
    const d = Math.round(p.d);
    const ring = rings.get(d) ?? { all: 0, hit: 0 };
    ring.all++;
    if (differs(p)) ring.hit++;
    rings.set(d, ring);
  }
  let width = 0;
  for (let d = 1; d <= REACH; d++) {
    const ring = rings.get(d);
    if (!ring || ring.all === 0 || ring.hit / ring.all <= 0.5) break;
    width = d;
  }
  return width > 0 ? width + 0.5 : null;
};

/** 描いた絵から取り出した、1つの字のかたまり。 */
export type Glyphs = {
  /** 字の所の外枠(px)。 */
  box: PxBox;
  ink: [number, number][];
  /** 字の外側の点と、字からの距離(px)。 */
  around: { x: number; y: number; d: number }[];
  /** 描いた縁の太さ(px)。縁が無ければ0。 */
  edgeWidth: number;
  edgeColor: Rgb | null;
  inkColor: Rgb;
};

const at = ({ pixels, width }: Raster, x: number, y: number): Rgb => {
  const i = (y * width + x) * 3;
  return [pixels[i], pixels[i + 1], pixels[i + 2]];
};
const medianRgb = (values: Rgb[]): Rgb =>
  [0, 1, 2].map((c) => {
    const sorted = values.map((v) => v[c]).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }) as Rgb;
/** 多すぎる点を、均等に間引く。 */
const thin = <T,>(items: T[], max: number): T[] => (items.length <= max ? items : Array.from({ length: max }, (_, i) => items[Math.floor((i * items.length) / max)]));

/**
 * 無地の上に描いた絵(drawn)と、何も描いていない絵(blank)の違う所のうち、fill の色の所を「字」、そのまわりを「縁・外側」として取り出す。
 * 字が見つからなければ null。
 */
/** fill: 字の色。言葉ごとに色を変える行は、全部の色を渡す(どれかに近い画素を字とする)。 */
export const glyphsOf = (drawn: Raster, blank: Raster, area: PxBox, fill: string | string[]): Glyphs | null => {
  const { width, height } = drawn;
  const x0 = Math.max(0, Math.floor(area.x0 - REACH));
  const y0 = Math.max(0, Math.floor(area.y0 - REACH));
  const x1 = Math.min(width, Math.ceil(area.x1 + REACH));
  const y1 = Math.min(height, Math.ceil(area.y1 + REACH));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 4 || h < 4) return null;
  const targets = (Array.isArray(fill) ? fill : [fill]).map(rgbOf);
  const far = 1e6;
  const dist = new Float32Array(w * h).fill(far);
  const ink: [number, number][] = [];
  const box: PxBox = { x0: x1, y0: y1, x1: 0, y1: 0 };
  for (let y = Math.max(y0, Math.floor(area.y0)); y < Math.min(y1, area.y1); y++)
    for (let x = Math.max(x0, Math.floor(area.x0)); x < Math.min(x1, area.x1); x++) {
      const rgb = at(drawn, x, y);
      if (targets.every((target) => colorGapRgb(rgb, target) > 40) || colorGapRgb(rgb, at(blank, x, y)) < 12) continue;
      dist[(y - y0) * w + x - x0] = 0;
      ink.push([x, y]);
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x + 1);
      box.y1 = Math.max(box.y1, y + 1);
    }
  if (ink.length < 60) return null;
  // 字からの距離(縦横1・斜め1.41の足し算)
  const relax = (k: number, other: number, step: number) => {
    if (dist[other] + step < dist[k]) dist[k] = dist[other] + step;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (x > 0) relax(k, k - 1, 1);
      if (y > 0) relax(k, k - w, 1);
      if (x > 0 && y > 0) relax(k, k - w - 1, 1.414);
      if (x < w - 1 && y > 0) relax(k, k - w + 1, 1.414);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const k = y * w + x;
      if (x < w - 1) relax(k, k + 1, 1);
      if (y < h - 1) relax(k, k + w, 1);
      if (x < w - 1 && y < h - 1) relax(k, k + w + 1, 1.414);
      if (x > 0 && y < h - 1) relax(k, k + w - 1, 1.414);
    }
  const around: Glyphs["around"] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = dist[y * w + x];
      if (d > 0 && d <= REACH) around.push({ x: x + x0, y: y + y0, d });
    }
  const edgePoints = around.filter((p) => p.d >= 2 && p.d <= 4);
  const edgeShare = edgePoints.filter((p) => colorGapRgb(at(drawn, p.x, p.y), at(blank, p.x, p.y)) > 12).length / Math.max(1, edgePoints.length);
  const edgeColor = edgeShare > 0.5 ? medianRgb(edgePoints.map((p) => at(drawn, p.x, p.y))) : null;
  return {
    box,
    ink,
    around,
    inkColor: medianRgb(thin(ink, 3000).map(([x, y]) => at(drawn, x, y))),
    edgeColor,
    edgeWidth: edgeColor ? (widthOfEdge(around.map((p) => ({ d: p.d, rgb: at(drawn, p.x, p.y) })), edgeColor) ?? drawnEdgeWidth(around, (p) => colorGapRgb(at(drawn, p.x, p.y), at(blank, p.x, p.y)) > 12) ?? REACH) : 0,
  };
};

/** 字からの距離ごとに、縁の色の所が半分を切る距離(=縁の太さ)。外までずっと縁の色なら null(白い板の上など、測れない)。 */
const widthOfEdge = (points: { d: number; rgb: Rgb }[], edge: Rgb): number | null => {
  const total = new Array<number>(REACH + 1).fill(0);
  const hit = new Array<number>(REACH + 1).fill(0);
  for (const { d, rgb } of points) {
    const k = Math.min(REACH, Math.round(d));
    total[k]++;
    if (colorGapRgb(rgb, edge) < 70) hit[k]++;
  }
  for (let d = 2; d <= REACH; d++) if (total[d] > 0 && hit[d] / total[d] < 0.5) return d - 0.5;
  return null;
};

/** 重ね方: 字の外枠の中心のまわりに横 sx 倍・縦 sy 倍し、(dx, dy) px ずらす。score は重なりの良さ(0〜1)。 */
export type Placement = { sx: number; sy: number; dx: number; dy: number; score: number };

/** 絵を 1/n に縮める(平均)。 */
const shrink = (raster: Raster, n: number): Raster => {
  const width = Math.floor(raster.width / n);
  const height = Math.floor(raster.height / n);
  const pixels = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) sum += raster.pixels[((y * n + v) * raster.width + x * n + u) * 3 + c];
        pixels[(y * width + x) * 3 + c] = sum / (n * n);
      }
  return { pixels, width, height };
};

type Sample = { x: number; y: number; on: 0 | 1 };
/** 字の点と、すぐ外側(縁)の点を、同じ数ずつ。 */
const samplesOf = (glyphs: Glyphs, count: number): Sample[] => {
  const limit = glyphs.edgeWidth >= 3 ? Math.min(glyphs.edgeWidth - 0.5, 7) : 5;
  const outside = glyphs.around.filter((p) => p.d >= 2 && p.d <= limit);
  return [
    ...thin(glyphs.ink, count).map(([x, y]) => ({ x, y, on: 1 as const })),
    ...thin(outside, count).map(({ x, y }) => ({ x, y, on: 0 as const })),
  ];
};

/** 点を、速く読める形にしたもの(xs・ys・on は samples と同じ順)。 */
type PreparedSamples = { xs: Float64Array; ys: Float64Array; on: Uint8Array; length: number };
const prepareSamples = (samples: Sample[]): PreparedSamples => ({
  xs: Float64Array.from(samples, (s) => s.x),
  ys: Float64Array.from(samples, (s) => s.y),
  on: Uint8Array.from(samples, (s) => s.on),
  length: samples.length,
});

/**
 * 字の所と縁の所で、手本の色がどれだけはっきり分かれるか(赤・緑・青それぞれの相関の、一番高い値)。
 * 12/15 速度: 再現テストの時間の7割がここだった。式と計算の順は前と同じまま、配列を作り直さず、
 * 同じ大きさで何度も重ねる時は (点 - 中心) × 倍率 を先に計算して使う(tx・ty)。答えは前と1ビットも変わらない
 * (画素の値は整数なので、足し算の結果も同じ。reproMeasure.test.ts で前の作りと比べている)。
 */
export const overlapScore = (
  reference: Raster,
  scale: number,
  samples: PreparedSamples,
  cx: number,
  cy: number,
  p: Omit<Placement, "score">,
  tx?: Float64Array,
  ty?: Float64Array
): number => {
  const { pixels, width, height } = reference;
  const { xs, ys, on: onOf, length } = samples;
  const half = 0.5 / scale;
  let sum0 = 0, sum1 = 0, sum2 = 0, sq0 = 0, sq1 = 0, sq2 = 0, on0 = 0, on1 = 0, on2 = 0;
  let on = 0;
  let n = 0;
  for (let k = 0; k < length; k++) {
    const ax = tx ? tx[k] : (xs[k] - cx) * p.sx;
    const ay = ty ? ty[k] : (ys[k] - cy) * p.sy;
    const x = Math.round((cx + ax + p.dx) / scale - 0.5 + half);
    const y = Math.round((cy + ay + p.dy) / scale - 0.5 + half);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const i = (y * width + x) * 3;
    n++;
    const v0 = pixels[i], v1 = pixels[i + 1], v2 = pixels[i + 2];
    sum0 += v0; sum1 += v1; sum2 += v2;
    sq0 += v0 * v0; sq1 += v1 * v1; sq2 += v2 * v2;
    if (onOf[k]) { on++; on0 += v0; on1 += v1; on2 += v2; }
  }
  if (n < length * 0.9 || on === 0 || on === n) return 0;
  const varOn = on * (1 - on / n);
  let best = 0;
  const channel = (sum: number, square: number, sumOn: number) => {
    const variance = square - (sum * sum) / n;
    // ほとんど同じ色の所(壁など)で、わずかな差を「重なった」としない
    if (variance / n < 120) return;
    best = Math.max(best, Math.abs(sumOn - (sum * on) / n) / Math.sqrt(variance * varOn));
  };
  channel(sum0, sq0, on0);
  channel(sum1, sq1, on1);
  channel(sum2, sq2, on2);
  return best;
};

/** 前の作りの overlapScore(試験で、速くした物と答えが同じか比べるために残す)。 */
export const overlapScoreReference = (reference: Raster, scale: number, samples: Sample[], cx: number, cy: number, p: Omit<Placement, "score">): number => {
  const { pixels, width, height } = reference;
  const sum = [0, 0, 0];
  const sumOn = [0, 0, 0];
  const square = [0, 0, 0];
  let on = 0;
  let n = 0;
  for (const s of samples) {
    const x = Math.round((cx + (s.x - cx) * p.sx + p.dx) / scale - 0.5 + 0.5 / scale);
    const y = Math.round((cy + (s.y - cy) * p.sy + p.dy) / scale - 0.5 + 0.5 / scale);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const i = (y * width + x) * 3;
    n++;
    on += s.on;
    for (let c = 0; c < 3; c++) {
      const v = pixels[i + c];
      sum[c] += v;
      square[c] += v * v;
      if (s.on) sumOn[c] += v;
    }
  }
  if (n < samples.length * 0.9 || on === 0 || on === n) return 0;
  const varOn = on * (1 - on / n);
  let best = 0;
  for (let c = 0; c < 3; c++) {
    const variance = square[c] - (sum[c] * sum[c]) / n;
    if (variance / n < 120) continue;
    best = Math.max(best, Math.abs(sumOn[c] - (sum[c] * on) / n) / Math.sqrt(variance * varOn));
  }
  return best;
};
export { prepareSamples };
export type { Sample, PreparedSamples };

/** 描いた字を手本の画面に重ねて、一番よく重なる所を探す。 */
export const alignGlyphs = (
  reference: Raster,
  glyphs: Glyphs,
  range: { x: number; y: number; minScale?: number; maxScale?: number; /** 探し始める所(今の場所からのずれ。px)。 */ centers?: { dx: number; dy: number }[] } = { x: 90, y: 110 }
): Placement => {
  const cx = (glyphs.box.x0 + glyphs.box.x1) / 2;
  const cy = (glyphs.box.y0 + glyphs.box.y1) / 2;
  const small = shrink(reference, 4);
  const few = prepareSamples(samplesOf(glyphs, 260));
  const tries: Placement[] = [];
  for (const center of range.centers ?? [{ dx: 0, dy: 0 }])
  for (let s = range.minScale ?? 0.65; s <= (range.maxScale ?? 1.55); s *= 1.025) {
    // この大きさの間は (点 - 中心) × 倍率 が同じなので、先に計算しておく
    const tx = few.xs.map((x) => (x - cx) * s);
    const ty = few.ys.map((y) => (y - cy) * s);
    for (let dy = center.dy - range.y; dy <= center.dy + range.y; dy += 5)
      for (let dx = center.dx - range.x; dx <= center.dx + range.x; dx += 5) {
        const place = { sx: s, sy: s, dx, dy };
        const score = overlapScore(small, 4, few, cx, cy, place, tx, ty);
        if (tries.length < 12 || score > tries[tries.length - 1].score) {
          tries.push({ ...place, score });
          tries.sort((a, b) => b.score - a.score);
          if (tries.length > 12) tries.pop();
        }
      }
  }
  const many = prepareSamples(samplesOf(glyphs, 1500));
  const refine = (start: Placement): Placement => {
    let best = { ...start, score: overlapScore(reference, 1, many, cx, cy, start) };
    for (let step = 1; step >= 0.06; step /= 2) {
      let moved = true;
      for (let turn = 0; moved && turn < 12; turn++) {
        moved = false;
        for (const [a, b, c, d] of [[1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 1], [0, 0, -1, -1], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1]]) {
          const next = { dx: best.dx + a * 4 * step, dy: best.dy + b * 4 * step, sx: best.sx * (1 + c * 0.016 * step), sy: best.sy * (1 + d * 0.016 * step) };
          // 縦と横の比が大きく崩れる重ね方はしない(字の形が変わってしまう)
          if (next.sx / next.sy > 1.2 || next.sy / next.sx > 1.2) continue;
          const score = overlapScore(reference, 1, many, cx, cy, next);
          if (score > best.score + 0.0005) {
            best = { ...next, score };
            moved = true;
          }
        }
      }
    }
    return best;
  };
  return tries.map(refine).reduce((a, b) => (b.score > a.score ? b : a));
};

/** 重ねた所の、手本の字の色・縁の色・縁の太さ。 */
export const lookAt = (
  reference: Raster,
  glyphs: Glyphs,
  place: Placement
): { ink: Rgb; edge: Rgb | null; edgeWidth: number | null; below: number | null; /** 字のすぐ外側の真ん中の色(縁が無いと見た時も)。 */ ring: Rgb | null; /** 字の中の明るさの幅(上から1割と9割の差。上下で色の変わる字は大きい)。 */ inkSpread: number; /** 字の上3割・下3割の色。 */ inkTop: Rgb | null; inkBottom: Rgb | null; /** 字の画素のうち、縁から3画素より内の画素の割合(線の太さの目安)。 */ innerShare: number } => {
  const cx = (glyphs.box.x0 + glyphs.box.x1) / 2;
  const cy = (glyphs.box.y0 + glyphs.box.y1) / 2;
  const pick = (x: number, y: number): Rgb | null => {
    const px = Math.round(cx + (x - cx) * place.sx + place.dx);
    const py = Math.round(cy + (y - cy) * place.sy + place.dy);
    return px < 0 || py < 0 || px >= reference.width || py >= reference.height ? null : at(reference, px, py);
  };
  const keys = new Set(glyphs.ink.map(([x, y]) => y * 10000 + x));
  const inside = glyphs.ink.filter(([x, y]) => [[3, 0], [-3, 0], [0, 3], [0, -3]].every(([u, v]) => keys.has((y + v) * 10000 + x + u)));
  const inkValues = thin(inside.length >= 60 ? inside : glyphs.ink, 4000).flatMap(([x, y]) => pick(x, y) ?? []);
  const toRgb = (flat: number[]): Rgb[] => Array.from({ length: flat.length / 3 }, (_, i) => [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]]);
  const ink = medianRgb(toRgb(inkValues as number[]));
  const lights = toRgb(inkValues as number[]).map((rgb) => (rgb[0] + rgb[1] + rgb[2]) / 3).sort((a, b) => a - b);
  const inner = inside.length >= 60 ? inside : glyphs.ink;
  const span = Math.max(1, glyphs.box.y1 - glyphs.box.y0);
  const inkSpread = lights.length > 20 ? Math.round(lights[Math.floor(lights.length * 0.9)] - lights[Math.floor(lights.length * 0.1)]) : 0;
  const scale = (place.sx + place.sy) / 2;
  const points = glyphs.around.flatMap((p) => {
    const rgb = pick(p.x, p.y);
    return rgb ? [{ ...p, d: p.d * scale, rgb }] : [];
  });
  // 細い縁(4〜5px)でも縁の中だけを見るよう、字のすぐ外側にする
  const near = points.filter((p) => p.d >= 1.8 && p.d <= 4);
  const center = near.length > 20 ? medianRgb(near.map((p) => p.rgb)) : null;
  // 字のすぐ外側が、半分より多くそろった色の時だけ「縁がある」とする(縁の無い字では、後ろの映像の色がばらばら)
  const edge = center && near.filter((p) => colorGapRgb(p.rgb, center) < 70).length / near.length >= 0.45 && colorGapRgb(center, ink) > 50 ? center : null;
  const edgeWidth = edge ? widthOfEdge(points, edge) : null;
  // 字の上3割・下3割の色。手本の書体が少し違うと、字の形の外(縁)の画素も拾うので、縁の色に近い画素は除く
  // (12/16 有名人のタイトル2行目: 白い縁の黒い字で、白い縁の画素が混ざり、上#8B8C8B・下#2F2F2Fの塗りを入れていた。手本の画では黒一色)
  const band = (from: number, to: number) => {
    const values = toRgb(thin(inner.filter(([, y]) => (y - glyphs.box.y0) / span >= from && (y - glyphs.box.y0) / span <= to), 1500).flatMap(([x, y]) => pick(x, y) ?? []) as number[]).filter((rgb) => !edge || colorGapRgb(rgb, edge) > 60);
    return values.length >= 10 ? medianRgb(values) : null;
  };
  const inkTop = band(0, 0.3);
  const inkBottom = band(0.7, 1);
  // 影: 字の下側の、縁のすぐ外の明るさ − もっと外の明るさ(マイナスなら暗い影)
  const light = (from: number, to: number) => {
    const values = points.filter((p) => p.y > glyphs.box.y1 - (glyphs.box.y1 - glyphs.box.y0) * 0.15 && p.d >= from && p.d < to).map((p) => (p.rgb[0] + p.rgb[1] + p.rgb[2]) / 3);
    return values.length > 10 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const w = edgeWidth ?? 0;
  const close = light(w + 3, w + 8);
  const away = light(w + 16, REACH);
  return { ink, edge, edgeWidth, below: close !== null && away !== null ? Math.round(close - away) : null, ring: center, inkSpread, inkTop, inkBottom, innerShare: Math.round((inside.length / Math.max(1, glyphs.ink.length)) * 100) / 100 };
};

/** 四角(板・帯・カード・枠)の1辺: 何枚かの絵を平均し、辺の方向に色が変わる強さを、辺の前後 reach px で並べる。 */
export const edgeProfile = (
  shots: Raster[],
  side: { along: "x" | "y"; at: number; from: number; to: number; skip?: { from: number; to: number }[] },
  reach: number
): number[] => {
  const { width, height } = shots[0];
  const size = side.along === "y" ? width : height;
  const mean = (pos: number, along: number, c: number) => {
    const p = Math.min(size - 1, Math.max(0, pos));
    const i = (side.along === "y" ? along * width + p : p * width + along) * 3 + c;
    return shots.reduce((sum, shot) => sum + shot.pixels[i], 0) / shots.length;
  };
  return Array.from({ length: reach * 2 + 1 }, (_, k) => {
    const pos = Math.round(side.at) + k - reach;
    const values: number[] = [];
    for (let along = Math.max(0, Math.round(side.from)); along < Math.min(side.along === "y" ? height : width, side.to); along += 6) {
      // 辺の上に字が載っている所は数えない(字の縁を辺と取り違えるため)
      if (side.skip?.some((range) => along >= range.from && along <= range.to)) continue;
      values.push([0, 1, 2].reduce((sum, c) => sum + Math.abs(mean(pos + 1, along, c) - mean(pos - 2, along, c)), 0) / 3);
    }
    values.sort((a, b) => a - b);
    // 真ん中より少し下の値: 辺の長さの大半で色が変わっている所だけを「辺」とする
    return values.length > 0 ? values[Math.floor(values.length * 0.4)] : 0;
  });
};

/** 手本の辺が、描いた辺から何pxずれているか。はっきりした辺が無ければ null。 */
export const edgeShift = (reference: number[], drawn: number[], reach: number): number | null => {
  const peak = Math.max(...drawn);
  if (peak < 4) return null;
  const weights = drawn.map((v, k) => ({ k: k - reach, v })).filter(({ v }) => v > peak * 0.35);
  const total = weights.reduce((sum, { v }) => sum + v, 0);
  let best: { shift: number; value: number } | null = null;
  const values: number[] = [];
  for (let shift = -reach; shift <= reach; shift++) {
    let sum = 0;
    for (const { k, v } of weights) sum += (reference[k + shift + reach] ?? 0) * v;
    const value = sum / total;
    values.push(value);
    // 同じくらいの強さなら、今の位置に近い方
    if (!best || value > best.value * 1.15 || (value > best.value && Math.abs(shift) <= Math.abs(best.shift))) best = { shift, value };
  }
  const sorted = [...values].sort((a, b) => a - b);
  return best && best.value >= 6 && best.value > sorted[Math.floor(sorted.length / 2)] * 2.5 ? best.shift : null;
};

/**
 * 1行の字を、字と字のすき間で2〜5個のかたまりに分ける(左から順)。「・」の幅や字の詰め方だけが手本と違う行を、かたまりごとに重ねるため。
 * 分けられなければ空。
 */
export const splitGlyphs = (glyphs: Glyphs): Glyphs[] => {
  const { box } = glyphs;
  const width = box.x1 - box.x0;
  const count = Math.min(5, Math.max(2, Math.round(width / Math.max(1, box.y1 - box.y0) / 2.8)));
  const used = new Uint8Array(width);
  for (const [x] of glyphs.ink) used[x - box.x0] = 1;
  const gaps: { at: number; size: number }[] = [];
  for (let x = 0; x < width; x++) {
    let end = x;
    while (end < width && !used[end]) end++;
    if (end - x >= 3) gaps.push({ at: box.x0 + (x + end) / 2, size: end - x });
    x = Math.max(x, end);
  }
  const step = width / count;
  const cuts = [...new Set(Array.from({ length: count - 1 }, (_, i) => {
    const want = box.x0 + step * (i + 1);
    const near = gaps.filter((gap) => Math.abs(gap.at - want) < step * 0.45);
    // 広いすき間を優先し、同じくらいなら目安の近く
    return near.sort((a, b) => b.size - Math.abs(b.at - want) * 0.1 - (a.size - Math.abs(a.at - want) * 0.1))[0]?.at;
  }).filter((at): at is number => at !== undefined))];
  const edges = [-Infinity, ...cuts, Infinity];
  const parts = edges.slice(0, -1).map((from, i): Glyphs => {
    const inside = (x: number) => x >= from && x < edges[i + 1];
    const ink = glyphs.ink.filter(([x]) => inside(x));
    const own: PxBox = { x0: Infinity, y0: Infinity, x1: 0, y1: 0 };
    for (const [x, y] of ink) {
      own.x0 = Math.min(own.x0, x);
      own.y0 = Math.min(own.y0, y);
      own.x1 = Math.max(own.x1, x + 1);
      own.y1 = Math.max(own.y1, y + 1);
    }
    return { ...glyphs, ink, around: glyphs.around.filter((p) => inside(p.x)), box: own };
  });
  return parts.length >= 2 && parts.every((part) => part.ink.length >= 200) ? parts : [];
};
