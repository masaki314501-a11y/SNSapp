import type { ReferenceTemplate, TemplateBox } from "@/lib/editSteps/template";
import type { ReferenceTexts } from "./reproTest";
import { hexOf, type Raster, type Rgb } from "./reproMeasure";

type Frames = NonNullable<ReferenceTemplate["frames"]>;

/** 手本の文言から分かった、ランキングの枠の番号・言葉・名前の出し方。 */
export type FrameWords = {
  /** 手本に番号が1つも無い。 */
  noNumbers: boolean;
  /** 番号の代わりに、枠の真ん中に出ている枠ごとの言葉(上の枠から順。項目を言うと消える)。 */
  words: string[] | null;
  /** 項目の名前を、枠の上・下の内側に出す(bottom は動画の始めから出ている)。 */
  label: { position: "top" | "bottom"; fromStart: boolean; names: string[] } | null;
};

/**
 * ランキングの手本で、型の「左下の番号」と違う出し方を、再現テストで読んだ手本の文言から見分ける(2026-12-16 内藤さん「型ちゃんと作って」)。
 * - このワードの手本: 最初の場面で4つの枠の真ん中に「ガチ危険」「危険」「プチ危険」「まぁ耐え」があり、項目を言うとその枠は
 *   「出っ歯の文字とイラストのカード」に変わる → 番号の代わりの枠ごとの言葉(項目を言うと消える)と、項目の名前は枠の上
 * - NG習慣の手本: 5つの枠の下(枠の真ん中より7%下)に「A4」〜「BL1」が動画の始めから終わりまで出ていて、大きく出した写真の下にも
 *   同じ言葉が出る → 項目の名前を枠の下に始めから出す
 * 手本の文言に番号(frameNumber)があれば、今までどおり(null)。
 */
export const frameWordsOf = (given: ReferenceTexts, frames: Frames): FrameWords | null => {
  // 数字の無い「番号」は、番号ではなく枠ごとの言葉(2026-12-29: claude -p が読んだこのワードの手本の文言で、
  // 「ガチ危険」などを frameNumber と書いた。Gemini は cardName と書いていた)
  const numeric = (text: string) => /[0-9０-９]/.test(text);
  if (given.some((item) => item.part === "frameNumber" && numeric(item.text))) return null;
  const texts = given.map((item) => (item.part === "frameNumber" ? { ...item, part: "cardName" as const } : item));
  const inColumn = (item: ReferenceTexts[number]) =>
    Math.abs(item.xPercent - frames.xPercent) < frames.widthPercent / 2 + 3 && item.yPercent > frames.topPercent - 2 && item.yPercent < frames.bottomPercent + 2;
  const times = [...new Set(texts.map((item) => item.seconds))].sort((a, b) => a - b);
  const namesAt = (seconds: number) =>
    texts
      .filter((item) => item.seconds === seconds && item.part === "cardName" && item.text && inColumn(item))
      .sort((a, b) => a.yPercent - b.yPercent);
  const first = times.map(namesAt).find((names) => names.length >= 2);
  if (!first) return { noNumbers: true, words: null, label: null };
  const names = first.map((item) => item.text.replace(/\n/g, ""));
  // 同じ所に同じ言葉が出続けている場面の割合
  const later = times.filter((seconds) => seconds > first[0].seconds);
  const kept = later.filter((seconds) => {
    const here = namesAt(seconds);
    return first.every((item) => here.some((other) => other.text === item.text && Math.abs(other.yPercent - item.yPercent) < 3));
  }).length;
  const persistent = later.length === 0 || kept / later.length >= 0.8;
  if (persistent) {
    // 枠の中での縦の位置(枠の高さは、並べる範囲を言葉の数で割った物)
    const height = (frames.bottomPercent - frames.topPercent - frames.gapPercent * (names.length - 1)) / names.length;
    const offsets = first.map((item, i) => item.yPercent - (frames.topPercent + height / 2 + i * (height + frames.gapPercent)));
    const offset = [...offsets].sort((a, b) => a - b)[Math.floor((offsets.length - 1) / 2)];
    const position = offset > height * 0.2 ? "bottom" : offset < -height * 0.2 ? "top" : null;
    return position ? { noNumbers: true, words: null, label: { position, fromStart: true, names } } : { noNumbers: true, words: null, label: null };
  }
  // 項目を言った後の枠は「〜の文字とイラストのカード」のように、名前の字の入った絵(名前は枠の上)
  const cards = texts.filter((item) => item.part === "other" && inColumn(item) && /の文字/.test(item.text));
  const revealed = cards.map((item) => item.text.split(/の文字/)[0].replace(/\n/g, ""));
  return {
    noNumbers: true,
    words: names,
    label: cards.length > 0 ? { position: "top", fromStart: false, names: [...new Set(revealed)] } : null,
  };
};

/** 見分けた出し方を型に入れる(型は写してから渡す)。 */
export const applyFrameWords = (frames: Frames, found: FrameWords): Frames => {
  const next = structuredClone(frames);
  if (found.words) {
    next.number.texts = found.words;
    next.number.position = "center";
    next.number.untilFilled = true;
    next.number.dxPercent = 0;
    next.number.dyPercent = 0;
    delete next.number.scales;
    // 型を測ったAIは、この言葉を「枠の中の項目名の文字」と見て、書体・大きさを測っている(このワードの手本で Potta One・77px)
    next.number.fontSizePx = frames.label.fontSizePx;
    next.number.looks = [structuredClone(frames.label.look)];
    next.number.measuredSize = true;
    // 項目を言った後の枠の上の名前は、測っていないので小さな黒いゴシックから始め、再現テストで合わせる
    if (found.label?.position === "top") next.label = { fontSizePx: 36, look: { fontFamily: "Noto Sans JP", color: "#000000" }, measuredSize: true };
  } else if (found.noNumbers) next.number.hidden = true;
  if (found.label) {
    next.label.position = found.label.position;
    if (found.label.fromStart) next.label.fromStart = true;
  }
  return next;
};

/**
 * 話している枠だけ線の色が変わる手本(このワードの手本の赤い線)の、その線の色を手本の画素から見つける。
 * 場面ごとに、枠の4辺のあたりの、色の濃い(鮮やかな)画素の割合を数え、1つの枠だけ多い場面が2つ以上あれば、その色。
 */
export const activeBorderOf = (rasters: Raster[], boxes: TemplateBox[]): string | null => {
  const colors: Rgb[] = [];
  let hits = 0;
  for (const raster of rasters) {
    const { width: W, height: H, pixels } = raster;
    const shares = boxes.map((box) => {
      const x0 = ((box.xPercent - box.widthPercent / 2) / 100) * W;
      const x1 = ((box.xPercent + box.widthPercent / 2) / 100) * W;
      const y0 = ((box.yPercent - box.heightPercent / 2) / 100) * H;
      const y1 = ((box.yPercent + box.heightPercent / 2) / 100) * H;
      const reach = Math.max(2, Math.round(W * 0.012));
      const found: Rgb[] = [];
      let total = 0;
      const look = (x: number, y: number) => {
        const xi = Math.round(x);
        const yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
        total++;
        const i = (yi * W + xi) * 3;
        const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
        if (Math.max(...rgb) - Math.min(...rgb) > 110) found.push(rgb);
      };
      // 枠の外(背景の壁の色)は数えない。辺の少し外から内側へ
      for (let d = -1; d <= reach; d++) {
        for (let y = y0 + (y1 - y0) * 0.2; y < y1 - (y1 - y0) * 0.2; y += 2) {
          look(x0 + d, y);
          look(x1 - d, y);
        }
        for (let x = x0 + (x1 - x0) * 0.2; x < x1 - (x1 - x0) * 0.2; x += 2) {
          look(x, y0 + d);
          look(x, y1 - d);
        }
      }
      return { share: total > 0 ? found.length / total : 0, found };
    });
    const sorted = [...shares].sort((a, b) => b.share - a.share);
    if (sorted.length >= 2 && sorted[0].share > 0.12 && sorted[0].share >= sorted[1].share * 3) {
      hits++;
      colors.push(...sorted[0].found);
    }
  }
  if (hits < 2 || colors.length === 0) return null;
  const mid = (k: 0 | 1 | 2) => [...colors].sort((a, b) => a[k] - b[k])[Math.floor(colors.length / 2)][k];
  return hexOf([mid(0), mid(1), mid(2)]);
};

/**
 * 枠の塗りの色を、手本の画素から測る(項目を言う前の場面で、枠の内側の、辺に近い帯。真ん中の絵・文字は避ける)。
 * 一番多い色(16段に丸めて数える)の、その仲間の平均。枠の4割以上が同じ色でなければ null。
 */
export const frameFillOf = (raster: Raster, boxes: TemplateBox[]): string | null => {
  const { width: W, height: H, pixels } = raster;
  const counts = new Map<string, { n: number; sum: [number, number, number] }>();
  let total = 0;
  for (const box of boxes) {
    const x0 = ((box.xPercent - box.widthPercent / 2) / 100) * W;
    const x1 = ((box.xPercent + box.widthPercent / 2) / 100) * W;
    const y0 = ((box.yPercent - box.heightPercent / 2) / 100) * H;
    const y1 = ((box.yPercent + box.heightPercent / 2) / 100) * H;
    const insetX = (x1 - x0) * 0.08;
    const insetY = (y1 - y0) * 0.12;
    for (let y = Math.round(y0 + insetY); y < y1 - insetY; y += 2)
      for (let x = Math.round(x0 + insetX); x < x1 - insetX; x += 2) {
        // 真ん中の6割(絵・文字のある所)は数えない
        const inner = Math.abs(x - (x0 + x1) / 2) < (x1 - x0) * 0.3 && Math.abs(y - (y0 + y1) / 2) < (y1 - y0) * 0.3;
        if (inner || x < 0 || y < 0 || x >= W || y >= H) continue;
        const i = (y * W + x) * 3;
        const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]] as const;
        const key = rgb.map((v) => v >> 4).join(",");
        const entry = counts.get(key) ?? { n: 0, sum: [0, 0, 0] };
        entry.n++;
        entry.sum[0] += rgb[0];
        entry.sum[1] += rgb[1];
        entry.sum[2] += rgb[2];
        counts.set(key, entry);
        total++;
      }
  }
  const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  if (!top || total === 0 || top.n / total < 0.4) return null;
  return hexOf([top.sum[0] / top.n, top.sum[1] / top.n, top.sum[2] / top.n]);
};

/**
 * 帯の上の1行のタイトルが2色の字か、手本の画素から見る(NG習慣の手本の「歯の白さ別」白・「印象解説」黄。型を測ったAIは1色と答えていた)。
 * 帯の高さの中で、帯の色と違う明るい画素(字の塗り)を、16段に丸めた色で数え、多い2色が離れていて、どちらも2割以上あれば
 * { base: 多い方, part: 少ない方 }。暗い縁の画素は数えない。
 */
export const titleTwoColorsOf = (raster: Raster, band: { color: string; topPercent: number; heightPercent: number }): { base: string; part: string } | null => {
  const { width: W, height: H, pixels } = raster;
  const bandRgb = [1, 3, 5].map((i) => parseInt(band.color.slice(i, i + 2), 16));
  const y0 = Math.round((band.topPercent / 100) * H);
  const y1 = Math.round(((band.topPercent + band.heightPercent) / 100) * H);
  const groups = new Map<string, { n: number; sum: [number, number, number] }>();
  let total = 0;
  for (let y = y0; y < y1; y++)
    for (let x = Math.round(W * 0.05); x < W * 0.95; x++) {
      const i = (y * W + x) * 3;
      const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (Math.hypot(rgb[0] - bandRgb[0], rgb[1] - bandRgb[1], rgb[2] - bandRgb[2]) < 90 || rgb[0] + rgb[1] + rgb[2] < 450) continue;
      const key = rgb.map((v) => v >> 5).join(",");
      const entry = groups.get(key) ?? { n: 0, sum: [0, 0, 0] };
      entry.n++;
      entry.sum[0] += rgb[0];
      entry.sum[1] += rgb[1];
      entry.sum[2] += rgb[2];
      groups.set(key, entry);
      total++;
    }
  if (total < 200) return null;
  const colors = [...groups.values()].sort((a, b) => b.n - a.n).map((g) => ({ n: g.n, rgb: [g.sum[0] / g.n, g.sum[1] / g.n, g.sum[2] / g.n] as Rgb }));
  const first = colors[0];
  // 2つ目は、1つ目から離れた色の仲間をまとめて数える
  const far = colors.filter((c) => Math.hypot(c.rgb[0] - first.rgb[0], c.rgb[1] - first.rgb[1], c.rgb[2] - first.rgb[2]) > 80);
  if (far.length === 0) return null;
  const second = far[0];
  const near = (c: { rgb: Rgb }, to: Rgb) => Math.hypot(c.rgb[0] - to[0], c.rgb[1] - to[1], c.rgb[2] - to[2]) < 60;
  const firstN = colors.filter((c) => near(c, first.rgb)).reduce((a, c) => a + c.n, 0);
  const secondN = colors.filter((c) => near(c, second.rgb)).reduce((a, c) => a + c.n, 0);
  if (firstN / total < 0.2 || secondN / total < 0.2) return null;
  const [base, part] = firstN >= secondN ? [first, second] : [second, first];
  return { base: hexOf(base.rgb), part: hexOf(part.rgb) };
};
