/**
 * タイトル(サブタイトル)の色を、AIの答えに頼らずに画面の画素だけで測る(2026-11-30 内藤さん「サブタイトルが場所も見た目も手本と違う」)。
 *
 * タイトルは、冒頭の後は動画の終わりまで同じ所に同じ見た目で出ている。そこで:
 * 1. 間の離れた何枚もの場面を重ね、7割以上の場面で同じ色の画素だけを残す(人・字幕・切り替わる物は消える)
 * 2. 探す高さの枠の外側から、色がなだらかにつながる所を背景として塗る(ぼけた壁は塗られ、くっきりした字の縁で止まる)
 * 3. 塗り残った一番大きいかたまりがタイトル。行に分け、行を横に見て、字の色(背景から一番奥の色)が変わる所で言葉に分ける
 * 4. 言葉ごとに、字の色(一番奥)・縁の色(その外)・外側の線(一番外の細い層)を決める
 *
 * 以前はAIに切り抜きを見せて色を答えさせ、それに近い画面の色に寄せていたが、同じ手本でも読むたびに答えが変わり
 * (白い字・赤い縁 ⇔ 赤い字・白い縁)、画面から測る処理もその色を手がかりにしていたため一緒に外れた。
 */

export type Rgb = [number, number, number];

export type StableImage = { width: number; height: number; color: Uint8Array; stable: Uint8Array };

/** 何枚もの場面(RGB・同じ大きさ)から、7割以上の場面で同じ色だった画素と、その色(真ん中の値)を出す。 */
export const stableImageOf = (frames: Uint8Array[], width: number, height: number, share = 0.7): StableImage => {
  const color = new Uint8Array(width * height * 3);
  const stable = new Uint8Array(width * height);
  const values = new Array<number>(frames.length);
  for (let p = 0; p < width * height; p++) {
    for (let c = 0; c < 3; c++) {
      for (let f = 0; f < frames.length; f++) values[f] = frames[f][p * 3 + c];
      values.sort((a, b) => a - b);
      color[p * 3 + c] = values[frames.length >> 1];
    }
    let same = 0;
    for (const frame of frames) {
      const d = Math.abs(frame[p * 3] - color[p * 3]) + Math.abs(frame[p * 3 + 1] - color[p * 3 + 1]) + Math.abs(frame[p * 3 + 2] - color[p * 3 + 2]);
      if (d < 60) same++;
    }
    stable[p] = same >= frames.length * share ? 1 : 0;
  }
  return { width, height, color, stable };
};

export type TitleSegment = {
  /** 横の範囲(画面の幅に対する%) */
  left: number;
  right: number;
  fill: string;
  stroke: string | null;
  /** 縁の外側のもう1本の細い線の色(無ければ null) */
  outer: string | null;
  /** 縁の見える太さ(1080幅のpx) */
  strokeWidthPx: number | null;
  /** 縁の外側の線の見える太さ(1080幅のpx。外側の線が無ければ null) */
  outerWidthPx?: number | null;
};

export type TitleLineLayers = {
  /** 縦と横の範囲(画面に対する%) */
  top: number;
  bottom: number;
  left: number;
  right: number;
  segments: TitleSegment[];
};

const l1 = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
const hex = (c: ArrayLike<number>) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const rgbOf = (value: string): Rgb => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];
const median = (list: Rgb[]): Rgb => {
  const pick = (k: number) => list.map((v) => v[k]).sort((a, b) => a - b)[list.length >> 1];
  return [pick(0), pick(1), pick(2)];
};
/** 色の一覧で一番多い色(近い色をまとめて数え、その真ん中の値)。 */
const dominant = (list: Rgb[], radius = 90): { color: Rgb; share: number } | null => {
  if (list.length === 0) return null;
  const groups: { seed: Rgb; members: Rgb[] }[] = [];
  for (const c of list) {
    const group = groups.find((g) => l1(g.seed, c) < radius);
    if (group) group.members.push(c);
    else groups.push({ seed: c, members: [c] });
  }
  const best = groups.reduce((a, b) => (b.members.length > a.members.length ? b : a));
  return { color: median(best.members), share: best.members.length / list.length };
};

/**
 * 変わらない画素の絵から、タイトルの行と、行ごと・言葉ごとの字・縁・外側の線の色を測る。
 * region は探す高さ(画面の高さに対する%)。lineCount は行の数(AIの答え)。xHint は行ごとの横の真ん中(%)の目安。
 * 測れなければ null。
 */
/** タイトルの後ろの、四角い板(画面の端まで続かない物も含む)。範囲は画面に対する%。 */
export type TitleBox = { color: string; top: number; bottom: number; left: number; right: number };

/** 同じ字の中の濃淡(金色のグラデーションなど)か。白・灰・黒どうしは明るさの近さ、色のある物は色相の近さで見る。 */
export const sameTint = (a: Rgb, b: Rgb): boolean => {
  if (l1(a, b) >= 130) return false;
  const chroma = (c: Rgb) => Math.max(...c) - Math.min(...c);
  const hue = ([r, g, b2]: Rgb) => {
    const max = Math.max(r, g, b2);
    const d = max - Math.min(r, g, b2) || 1;
    const h = max === r ? ((g - b2) / d) % 6 : max === g ? (b2 - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  if (chroma(a) <= 40 && chroma(b) <= 40) return l1(a, b) < 100;
  if (chroma(a) <= 40 || chroma(b) <= 40) return false;
  const gap = Math.abs(hue(a) - hue(b));
  return Math.min(gap, 360 - gap) <= 20;
};

export const findTitleLayers = (
  image: StableImage,
  region: { top: number; bottom: number },
  lineCount: number,
  debug?: (message: string) => void,
  centers?: number[]
): (TitleLineLayers[] & { box?: TitleBox }) | null => {
  const { width: W } = image;
  const Y0 = Math.max(0, Math.round((region.top / 100) * image.height));
  const Y1 = Math.min(image.height, Math.round((region.bottom / 100) * image.height));
  const H = Y1 - Y0;
  if (H < 10 || lineCount < 1) return null;
  // 画素の数の決まりは、幅540の時の値を、画面の大きさに合わせて伸ばす
  const unit = W / 540;
  const at = (x: number, y: number): Rgb => {
    const j = (y + Y0) * W + x;
    return [image.color[j * 3], image.color[j * 3 + 1], image.color[j * 3 + 2]];
  };
  const steady = (x: number, y: number) => image.stable[(y + Y0) * W + x] === 1;
  // 2. 枠の外側から、なだらかにつながる所と変わる画素を、背景として塗る
  const background = new Uint8Array(W * H);
  const queue: number[] = [];
  const seed = (x: number, y: number) => {
    const i = y * W + x;
    if (!background[i]) {
      background[i] = 1;
      queue.push(i);
    }
  };
  for (let x = 0; x < W; x++) {
    seed(x, 0);
    seed(x, H - 1);
  }
  for (let y = 0; y < H; y++) {
    seed(0, y);
    seed(W - 1, y);
  }
  const steps = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const flood = () => {
   while (queue.length > 0) {
    const p = queue.pop()!;
    const x = p % W;
    const y = (p / W) | 0;
    const here = at(x, y);
    for (const [dx, dy] of steps) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const next = ny * W + nx;
      if (background[next]) continue;
      const fx = Math.min(W - 1, Math.max(0, nx + dx * Math.max(0, Math.round(unit) - 1)));
      const fy = Math.min(H - 1, Math.max(0, ny + dy * Math.max(0, Math.round(unit) - 1)));
      // 変わる画素(人など)は通り抜けてよい。ただし塗り始めは枠の外側だけ(縁に囲まれた字の中の変わる画素からは塗らない)
      if (!steady(nx, ny) || (l1(here, at(nx, ny)) < 40 && l1(here, at(fx, fy)) < 40 * Math.min(2, unit))) {
        background[next] = 1;
        queue.push(next);
      }
    }
   }
  };
  flood();
  // 背景からの深さ
  const depth = new Int32Array(W * H);
  const measureDepth = () => {
   depth.fill(1 << 20);
   const order: number[] = [];
   for (let i = 0; i < W * H; i++)
    if (background[i]) {
      depth[i] = 0;
      order.push(i);
    }
  for (let h = 0; h < order.length; h++) {
    const p = order[h];
    const x = p % W;
    const y = (p / W) | 0;
    for (const [dx, dy] of steps) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const next = ny * W + nx;
      if (depth[next] > depth[p] + 1) {
        depth[next] = depth[p] + 1;
        order.push(next);
      }
    }
   }
  };
  measureDepth();
  // 3. 塗り残りのかたまり(8方向)。一番大きい物と、それと同じ高さにある大きめの物(言葉の間が空いている時)をタイトルとする
  const comp = new Int32Array(W * H).fill(-1);
  const comps: { area: number; x0: number; x1: number; y0: number; y1: number; maxDepth: number }[] = [];
  const measureComps = () => {
   comp.fill(-1);
   comps.length = 0;
   for (let i = 0; i < W * H; i++) {
    if (background[i] || comp[i] >= 0) continue;
    const info = { area: 0, x0: W, x1: 0, y0: H, y1: 0, maxDepth: 0 };
    const stack = [i];
    comp[i] = comps.length;
    while (stack.length > 0) {
      const p = stack.pop()!;
      const x = p % W;
      const y = (p / W) | 0;
      info.area++;
      info.x0 = Math.min(info.x0, x);
      info.x1 = Math.max(info.x1, x);
      info.y0 = Math.min(info.y0, y);
      info.y1 = Math.max(info.y1, y);
      info.maxDepth = Math.max(info.maxDepth, depth[p]);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const next = ny * W + nx;
          if (!background[next] && comp[next] < 0) {
            comp[next] = comps.length;
            stack.push(next);
          }
        }
    }
    comps.push(info);
   }
  };
  measureComps();
  if (comps.length === 0) return null;
  let biggest = comps.reduce((a, b) => (b.area > a.area ? b : a));
  if (biggest.area < W * 0.5 || biggest.maxDepth < 3 * unit) return null;
  // 一番大きいかたまりが、すき間の無い四角で、ふちの色が1色なら、字の縁ではなくタイトルの後ろの板。板の色を背景として塗り直してから、字を測る
  // (2026-12-13 マウスピースの手本で、灰色の板 #D8D8D8 を字の縁と測り、白い字に白い縁のタイトルになって読めなかった)
  let box: TitleBox | undefined;
  const boxWidth = biggest.x1 - biggest.x0 + 1;
  const boxHeight = biggest.y1 - biggest.y0 + 1;
  if (biggest.area >= boxWidth * boxHeight * 0.95 && boxWidth >= W * 0.3) {
    const inset = Math.max(2, Math.round(2 * unit));
    const ring: { i: number; c: Rgb }[] = [];
    const push = (x: number, y: number) => ring.push({ i: y * W + x, c: at(x, y) });
    for (let x = biggest.x0 + inset; x <= biggest.x1 - inset; x++) {
      push(x, biggest.y0 + inset);
      push(x, biggest.y1 - inset);
    }
    for (let y = biggest.y0 + inset; y <= biggest.y1 - inset; y++) {
      push(biggest.x0 + inset, y);
      push(biggest.x1 - inset, y);
    }
    const color = median(ring.map((p) => p.c));
    const same = ring.filter((p) => l1(p.c, color) < 60);
    if (same.length >= ring.length * 0.9) {
      const yPercent = (y: number) => Math.round((((y + Y0) / image.height) * 100) * 10) / 10;
      const xPercent = (x: number) => Math.round(((x / W) * 100) * 10) / 10;
      box = { color: hex(color), top: yPercent(biggest.y0), bottom: yPercent(biggest.y1 + 1), left: xPercent(biggest.x0), right: xPercent(biggest.x1 + 1) };
      // 板のふちを塗り、そこからつながる板の色を背景にする
      for (let y = biggest.y0; y <= biggest.y1; y++)
        for (let x = biggest.x0; x <= biggest.x1; x++)
          if (x < biggest.x0 + inset || x > biggest.x1 - inset || y < biggest.y0 + inset || y > biggest.y1 - inset) background[y * W + x] = 1;
      for (const p of same) {
        background[p.i] = 1;
        queue.push(p.i);
      }
      flood();
      measureDepth();
      measureComps();
      if (comps.length === 0) return null;
      biggest = comps.reduce((a, b) => (b.area > a.area ? b : a));
      if (biggest.area < W * 0.1) return null;
    }
  }
  // 一番大きいかたまりと、その上下(一番大きいかたまりの高さの分まで)にある大きめのかたまり(離れた行・言葉)。
  // 入れたかたまりの上下も同じように見て、離れた行までたどる(3行のタイトルで、2行離れた1行目が抜けていた)
  const reach = biggest.y1 - biggest.y0 + 1;
  const isTitle = comps.map((c) => c === biggest);
  const range = { y0: biggest.y0, y1: biggest.y1 };
  for (let grown = true; grown; ) {
    grown = false;
    comps.forEach((c, k) => {
      if (isTitle[k] || c.area < biggest.area * (box ? 0.02 : 0.05) || c.maxDepth < 3 * unit) return;
      if (c.y0 > range.y1 + reach || c.y1 < range.y0 - reach) return;
      isTitle[k] = true;
      range.y0 = Math.min(range.y0, c.y0);
      range.y1 = Math.max(range.y1, c.y1);
      grown = true;
    });
  }
  const inTitle = (i: number) => comp[i] >= 0 && isTitle[comp[i]];
  // 行に分ける: 行ごとのタイトルの画素の数の、谷の所で切る
  const profile = Array.from({ length: H }, (_, y) => {
    let n = 0;
    for (let x = 0; x < W; x++) if (inTitle(y * W + x)) n++;
    return n;
  });
  // 端の、画素の少ない行(額の柄などのかけら)は削る
  const peak = Math.max(...profile);
  if (peak === 0) return null;
  const enough = peak * 0.12;
  const first = profile.findIndex((n) => n >= enough);
  const last = H - 1 - [...profile].reverse().findIndex((n) => n >= enough);
  const smooth = profile.map((_, y) => {
    let sum = 0;
    let count = 0;
    for (let k = -1; k <= 1; k++)
      if (profile[y + k] !== undefined) {
        sum += profile[y + k];
        count++;
      }
    return sum / count;
  });
  const minGap = Math.max(4 * unit, Math.round((last - first + 1) / (lineCount * 2.5)));
  const cuts: number[] = [];
  const candidates = smooth
    .map((value, y) => ({ value, y }))
    .filter(({ y }) => y > first + minGap && y < last - minGap)
    .sort((a, b) => a.value - b.value);
  for (const candidate of candidates) {
    if (cuts.length >= lineCount - 1) break;
    if (cuts.every((cut) => Math.abs(cut - candidate.y) >= minGap * 2)) cuts.push(candidate.y);
  }
  // AIが答えた行ごとの高さの目安がある時は、となりの行の目安の間で一番画素の少ない所で切る
  const hints = (centers ?? []).map((center) => Math.round((center / 100) * image.height) - Y0).sort((a, b) => a - b);
  if (hints.length === lineCount && lineCount >= 2 && hints.every((hint) => hint > first && hint < last)) {
    cuts.length = 0;
    for (let k = 0; k + 1 < hints.length; k++) {
      let best = hints[k] + 1;
      for (let y = hints[k] + 1; y < hints[k + 1]; y++) if (smooth[y] < smooth[best]) best = y;
      cuts.push(best);
    }
  }
  cuts.sort((a, b) => a - b);
  const bounds = [first, ...cuts, last + 1];
  // 色の組: まわりの画素と色がそろっている(にじみでない)画素を、近い色どうしでまとめる
  const flat = (x: number, y: number) => {
    const here = at(x, y);
    return (
      steps.filter(([dx, dy]) => {
        const nx = x + dx;
        const ny = y + dy;
        return nx < 0 || ny < 0 || nx >= W || ny >= H || l1(here, at(nx, ny)) < 80;
      }).length >= 3
    );
  };
  const lines: TitleLineLayers[] = [];
  for (let li = 0; li + 1 < bounds.length; li++) {
    const y0 = bounds[li];
    const y1 = bounds[li + 1];
    const cluster = new Int32Array(W * H).fill(-1);
    const palette: { sum: [number, number, number]; n: number; seed: Rgb }[] = [];
    let left = W;
    let right = -1;
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!inTitle(i)) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        if (!flat(x, y)) continue;
        const c = at(x, y);
        let best = -1;
        let bestDistance = 100;
        palette.forEach((entry, k) => {
          const d = l1(entry.seed, c);
          if (d < bestDistance) {
            bestDistance = d;
            best = k;
          }
        });
        if (best < 0) {
          palette.push({ sum: [0, 0, 0], n: 0, seed: c });
          best = palette.length - 1;
        }
        palette[best].sum = [palette[best].sum[0] + c[0], palette[best].sum[1] + c[1], palette[best].sum[2] + c[2]];
        palette[best].n++;
        cluster[i] = best;
      }
    if (right < 0) continue;
    // 同じ字の中の濃淡(グラデーション・影)は1つの色にまとめる(金色の字が4色に分かれ、字の色が一番暗い色になっていた)
    const root = palette.map((_, k) => k);
    const find = (k: number): number => (root[k] === k ? k : (root[k] = find(root[k])));
    const everyFlat = palette.reduce((sum, entry) => sum + entry.n, 0);
    const meanOf = (k: number): Rgb => [palette[k].sum[0] / palette[k].n, palette[k].sum[1] / palette[k].n, palette[k].sum[2] / palette[k].n];
    const means = palette.map((_, k) => meanOf(k));
    for (let a = 0; a < palette.length; a++)
      for (let b = a + 1; b < palette.length; b++)
        if (palette[a].n >= everyFlat * 0.02 && palette[b].n >= everyFlat * 0.02 && sameTint(means[a], means[b])) root[find(b)] = find(a);
    for (let k = 0; k < palette.length; k++) {
      const to = find(k);
      if (to === k) continue;
      palette[to].sum = [palette[to].sum[0] + palette[k].sum[0], palette[to].sum[1] + palette[k].sum[1], palette[to].sum[2] + palette[k].sum[2]];
      palette[to].n += palette[k].n;
      palette[k].n = 0;
    }
    for (let i = y0 * W; i < y1 * W; i++) if (cluster[i] >= 0) cluster[i] = find(cluster[i]);
    const totalFlat = palette.reduce((sum, entry) => sum + entry.n, 0);
    const colorOf = (k: number): Rgb => [palette[k].sum[0] / palette[k].n, palette[k].sum[1] / palette[k].n, palette[k].sum[2] / palette[k].n];
    const major = palette.map((entry) => entry.n > 0 && entry.n >= totalFlat * 0.02);
    // 同じ色でつながった所(4方向)を1つの島とし、背景に近い島を1段目、それに接する島を2段目…と、背景から何段目かを数える
    const region = new Int32Array(W * H).fill(-1);
    const regions: { cluster: number; level: number; nearBackground: boolean }[] = [];
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < W; x++) {
        const start = y * W + x;
        if (cluster[start] < 0 || region[start] >= 0) continue;
        const id = regions.length;
        const info = { cluster: cluster[start], level: 0, nearBackground: false };
        region[start] = id;
        const stack = [start];
        while (stack.length > 0) {
          const p = stack.pop()!;
          if (depth[p] <= 2 * unit + 1) info.nearBackground = true;
          const px = p % W;
          const py = (p / W) | 0;
          for (const [dx, dy] of steps) {
            const nx = px + dx;
            const ny = py + dy;
            if (nx < 0 || ny < y0 || nx >= W || ny >= y1) continue;
            const q = ny * W + nx;
            if (region[q] < 0 && cluster[q] === info.cluster) {
              region[q] = id;
              stack.push(q);
            }
          }
        }
        regions.push(info);
      }
    // 島どうしのとなり(にじんだ画素をはさんで2画素以内も、となりとする)
    const neighbors = regions.map(() => new Set<number>());
    const reachPx = Math.max(1, Math.round(2 * unit));
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!inTitle(i)) continue;
        const own = region[i];
        if (own >= 0) {
          for (const [dx, dy] of [
            [1, 0],
            [0, 1],
          ]) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= W || ny >= y1) continue;
            const other = region[ny * W + nx];
            if (other >= 0 && other !== own) {
              neighbors[own].add(other);
              neighbors[other].add(own);
            }
          }
          continue;
        }
        // にじんだ画素: まわりの島をつなぐ
        const around = new Set<number>();
        for (let dy = -reachPx; dy <= reachPx; dy++)
          for (let dx = -reachPx; dx <= reachPx; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < y0 || nx >= W || ny >= y1) continue;
            const other = region[ny * W + nx];
            if (other >= 0) around.add(other);
          }
        const list = [...around];
        for (let a = 0; a < list.length; a++)
          for (let b = a + 1; b < list.length; b++) {
            neighbors[list[a]].add(list[b]);
            neighbors[list[b]].add(list[a]);
          }
      }
    const levelQueue: number[] = [];
    regions.forEach((info, id) => {
      if (info.nearBackground) {
        info.level = 1;
        levelQueue.push(id);
      }
    });
    for (let h = 0; h < levelQueue.length; h++) {
      const id = levelQueue[h];
      for (const other of neighbors[id])
        if (regions[other].level === 0) {
          regions[other].level = regions[id].level + 1;
          levelQueue.push(other);
        }
    }
    // 列ごとの、段ごと・色ごとの数
    const counts = Array.from({ length: W }, () => new Map<string, number>());
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < W; x++) {
        const r = region[y * W + x];
        if (r < 0 || !major[regions[r].cluster] || regions[r].level === 0) continue;
        const key = `${regions[r].level}:${regions[r].cluster}`;
        counts[x].set(key, (counts[x].get(key) ?? 0) + 1);
      }
    const half = Math.max(3, Math.round(W * 0.02));
    const windowCounts = (x0: number, x1: number) => {
      const merged = new Map<string, number>();
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) for (const [key, n] of counts[x]) merged.set(key, (merged.get(key) ?? 0) + n);
      return merged;
    };
    /**
     * その範囲の層。色ごとに、その色の画素が一番多い段(穴の中の画素に引っぱられない)を出し、
     * 1割5分以上ある色のうち一番深い色が字、字の1つ外の段に一番多い別の色が縁、2つ外の段に一番多い色が外側の線。
     */
    const layersOf = (merged: Map<string, number>) => {
      const total = [...merged.values()].reduce((sum, n) => sum + n, 0);
      const perCluster = new Map<number, Map<number, number>>();
      const perLevel = new Map<number, Map<number, number>>();
      for (const [key, n] of merged) {
        const [level, k] = key.split(":").map(Number);
        const byLevel = perCluster.get(k) ?? new Map<number, number>();
        byLevel.set(level, (byLevel.get(level) ?? 0) + n);
        perCluster.set(k, byLevel);
        const byCluster = perLevel.get(level) ?? new Map<number, number>();
        byCluster.set(k, (byCluster.get(k) ?? 0) + n);
        perLevel.set(level, byCluster);
      }
      let fill = -1;
      let fillLevel = 0;
      let fillCount = 0;
      for (const [k, byLevel] of perCluster) {
        const count = [...byLevel.values()].reduce((sum, n) => sum + n, 0);
        if (count < total * 0.15) continue;
        const mode = [...byLevel.entries()].sort((a, b) => b[1] - a[1])[0][0];
        if (mode > fillLevel || (mode === fillLevel && count > fillCount)) {
          fill = k;
          fillLevel = mode;
          fillCount = count;
        }
      }
      if (fill < 0) return null;
      const topAt = (level: number, except: number) => {
        const m = perLevel.get(level);
        if (!m) return -1;
        const best = [...m.entries()].filter(([k, n]) => k !== except && n >= total * 0.03).sort((a, b) => b[1] - a[1])[0];
        return best ? best[0] : -1;
      };
      const stroke = fillLevel >= 2 ? topAt(fillLevel - 1, fill) : -1;
      const outer = fillLevel >= 3 ? topAt(fillLevel - 2, stroke) : -1;
      return { fill, stroke, outer };
    };
    // 列ごとに、その辺り(左右2%)の字の色と縁の色の組を出し、組が同じ列をつないで言葉にする(少しの切れ目はつなぐ)
    const pairOfColumn = Array.from({ length: W }, (_, x) => {
      if (counts[x].size === 0) return null;
      const layers = layersOf(windowCounts(x - half, x + half));
      return layers ? `${layers.fill}:${layers.stroke}` : null;
    });
    let runs: { x0: number; x1: number; key: string; fill: number }[] = [];
    for (let x = 0; x < W; x++) {
      const key = pairOfColumn[x];
      if (!key) continue;
      const run = runs[runs.length - 1];
      if (run && run.key === key && x - run.x1 <= Math.round(W * 0.04)) run.x1 = x;
      else runs.push({ x0: x, x1: x, key, fill: Number(key.split(":")[0]) });
    }
    // 短すぎる切れはしは、となりの長い方に入れる
    const shortWidth = Math.max(4 * unit, Math.round(W * 0.03));
    for (let changed = true; changed && runs.length > 1; ) {
      changed = false;
      const index = runs.findIndex((run) => run.x1 - run.x0 + 1 < shortWidth);
      if (index < 0) break;
      const before = runs[index - 1];
      const after = runs[index + 1];
      const target = !before ? after : !after ? before : before.x1 - before.x0 >= after.x1 - after.x0 ? before : after;
      if (target) {
        target.x0 = Math.min(target.x0, runs[index].x0);
        target.x1 = Math.max(target.x1, runs[index].x1);
        runs.splice(index, 1);
        changed = true;
      }
    }
    // となりどうしで組が同じになったらつなぐ
    runs = runs.reduce<typeof runs>((list, run) => {
      const previous = list[list.length - 1];
      if (previous && previous.key === run.key) previous.x1 = run.x1;
      else list.push({ ...run });
      return list;
    }, []);
    const minWidth = Math.max(4 * unit, Math.round(W * 0.025));
    const segments: TitleSegment[] = [];
    const inkOfRun = (run: { x0: number; x1: number }) => [...windowCounts(run.x0, run.x1).values()].reduce((sum, n) => sum + n, 0);
    const lineInk = runs.reduce((sum, run) => sum + inkOfRun(run), 0);
    // 行の画素の1%も無い切れはし(暗い服と黒い線がつながった所など)は、言葉ではないので外し、行の左右の端もそれ以外の言葉で決める
    const usable = runs.filter((r) => r.x1 - r.x0 + 1 >= minWidth && inkOfRun(r) >= lineInk * 0.01);
    if (usable.length > 0 && usable.length < runs.length) {
      left = Math.min(...usable.map((run) => run.x0));
      right = Math.max(...usable.map((run) => run.x1));
    }
    for (const run of usable) {
      const layers = layersOf(windowCounts(run.x0, run.x1));
      if (!layers) continue;
      if (debug)
        debug(
          `  ${((run.x0 / W) * 100).toFixed(1)}〜${((run.x1 / W) * 100).toFixed(1)}%: ` +
            [...windowCounts(run.x0, run.x1).entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 8)
              .map(([key, n]) => `段${key.split(":")[0]} ${hex(colorOf(Number(key.split(":")[1])))} ${n}`)
              .join(" / ")
        );
      const fill = run.fill;
      const stroke = layers.stroke >= 0 && l1(colorOf(layers.stroke), colorOf(fill)) > 100 ? layers.stroke : -1;
      const outer = stroke >= 0 && layers.outer >= 0 && l1(colorOf(layers.outer), colorOf(stroke)) > 150 ? layers.outer : -1;
      // 縁の見える太さ: 列を上から見て、字の色が始まるまでの深さ(真ん中の値)。外側の線の分を引く
      const reaches: number[] = [];
      for (let x = run.x0; x <= run.x1; x++)
        for (let y = y0; y < y1; y++) {
          const i = y * W + x;
          if (!inTitle(i)) continue;
          if (cluster[i] === fill) {
            reaches.push(depth[i]);
            break;
          }
        }
      reaches.sort((a, b) => a - b);
      const reach = reaches.length > 0 ? reaches[reaches.length >> 1] : null;
      // 外側の線の見える太さ: 列を上から見て、縁の色が始まるまでの深さ(真ん中の値)
      const outerReaches: number[] = [];
      if (outer >= 0)
        for (let x = run.x0; x <= run.x1; x++)
          for (let y = y0; y < y1; y++) {
            const i = y * W + x;
            if (!inTitle(i)) continue;
            if (cluster[i] === stroke) {
              outerReaches.push(depth[i]);
              break;
            }
          }
      outerReaches.sort((a, b) => a - b);
      const outerReach = outerReaches.length > 0 ? outerReaches[outerReaches.length >> 1] : null;
      const scale = 1080 / W;
      segments.push({
        left: Math.round(((run.x0 / W) * 100) * 10) / 10,
        right: Math.round((((run.x1 + 1) / W) * 100) * 10) / 10,
        fill: hex(colorOf(fill)),
        stroke: stroke >= 0 ? hex(colorOf(stroke)) : null,
        outer: outer >= 0 ? hex(colorOf(outer)) : null,
        strokeWidthPx: stroke >= 0 && reach !== null ? Math.max(1, Math.round((reach - unit - (outer >= 0 ? unit : 0)) * scale)) : null,
        outerWidthPx: outer >= 0 && outerReach !== null ? Math.max(1, Math.round((outerReach - unit) * scale)) : null,
      });
    }
    if (debug)
      debug(
        `行${li + 1} 縦${(((y0 + Y0) / image.height) * 100).toFixed(1)}〜${(((y1 + Y0) / image.height) * 100).toFixed(1)}%: 色 ${palette
          .map((entry, k) => (major[k] ? `${hex(colorOf(k))}(${Math.round((entry.n / totalFlat) * 100)}%)` : null))
          .filter(Boolean)
          .join(" ")}`
      );
    // 縁が取れなかった言葉は、同じ行で字の色が同じ言葉の縁を引き継ぐ(細い縁は数が少なく取れないことがある)
    for (const segment of segments) {
      if (segment.stroke) continue;
      const same = segments.find((other) => other !== segment && other.fill === segment.fill && other.stroke);
      if (same) {
        segment.stroke = same.stroke;
        segment.strokeWidthPx = same.strokeWidthPx;
        segment.outer = same.outer;
        segment.outerWidthPx = same.outerWidthPx;
      }
    }
    // 縁だけしか写っていない短い切れはし(字の色が、となりの言葉の縁と同じで、縁が無い)は、となりの言葉に入れる
    for (let k = segments.length - 1; k >= 0 && segments.length > 1; k--) {
      const piece = segments[k];
      if (piece.stroke || piece.right - piece.left > 12) continue;
      const host = [segments[k - 1], segments[k + 1]].find((other) => other?.stroke && l1(rgbOf(other.stroke), rgbOf(piece.fill)) < 100);
      if (!host) continue;
      host.left = Math.min(host.left, piece.left);
      host.right = Math.max(host.right, piece.right);
      segments.splice(k, 1);
    }
    // 同じ字・縁の色がとなり合ったらつなぐ
    for (let k = segments.length - 1; k > 0; k--) {
      const a = segments[k - 1];
      const b = segments[k];
      const near = (x: string | null, y: string | null) => x === y || (!!x && !!y && l1(rgbOf(x), rgbOf(y)) < 170);
      if (near(a.fill, b.fill) && near(a.stroke, b.stroke)) {
        a.right = b.right;
        segments.splice(k, 1);
      }
    }
    if (segments.length === 0) continue;
    const toPercent = (y: number) => Math.round((((y + Y0) / image.height) * 100) * 10) / 10;
    lines.push({
      top: toPercent(y0),
      bottom: toPercent(y1),
      left: Math.round(((left / W) * 100) * 10) / 10,
      right: Math.round((((right + 1) / W) * 100) * 10) / 10,
      segments,
    });
  }
  return lines.length > 0 ? (box ? Object.assign(lines, { box }) : lines) : null;
};
