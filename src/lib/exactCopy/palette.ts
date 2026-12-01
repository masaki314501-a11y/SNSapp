/**
 * 内藤さん12/1の決定: 使う色は、手本にある色だけにする。
 * 手本の画面から測った色の一覧(材料)を作り、AIの答えた色は、必ずこの一覧の色(手本の画素の色)に置き換える。
 * AIが決めるのは「どこにどの色を使うか」だけ。AIの答えた色がそのまま残る決まり(近い色が無ければ答えのまま・
 * 箱の中に0.5%以上あれば測れたことにする)はやめた。
 * 材料には、字・縁・帯の色だけでなく、物(カード・枠・丸)の色も入れる。
 */

export type Rgb = [number, number, number];

export const hexToRgbOf = (hex: string): Rgb => {
  const value = hex.replace("#", "");
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
};
export const rgbToHexOf = (rgb: Rgb): string =>
  `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const distanceOf = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 手本の画面から測った色の一覧。同じような色(差12以内)は1つにまとめ、どこで測ったかを残す。 */
export class ReferencePalette {
  readonly colors: { rgb: Rgb; from: string }[] = [];

  add(colors: Rgb[], from: string): void {
    for (const rgb of colors) if (this.colors.every((color) => distanceOf(color.rgb, rgb) > 12)) this.colors.push({ rgb, from });
  }

  get size(): number {
    return this.colors.length;
  }

  /** 一覧の中で、いちばん近い色(一覧が空なら null)。 */
  nearest(target: Rgb, exclude: Rgb[] = []): Rgb | null {
    let best: { rgb: Rgb; d: number } | null = null;
    for (const { rgb } of this.colors) {
      if (exclude.some((other) => distanceOf(rgb, other) <= 40)) continue;
      const d = distanceOf(rgb, target);
      if (!best || d < best.d) best = { rgb, d };
    }
    return best?.rgb ?? null;
  }
}

/** その所の色(local)に近い色があれば、それ。無ければ、手本の色の一覧(palette)でいちばん近い色。 */
const LOCAL_NEAR = 110;

/**
 * AIの答えた色を、手本の画素の色に置き換える(必ず置き換える。AIの答えのまま返すのは、測った色が1つも無い時だけ)。
 * 1. その所(字の箱・カード)で測った色のうち、答えに近い色(差110以内)
 * 2. 無ければ、手本の色の一覧でいちばん近い色
 * exclude: すでにその物で使った色(字と縁が同じ色にならないように)。
 */
export const snapToReference = (guess: string, local: Rgb[], palette: ReferencePalette, exclude: Rgb[] = []): { hex: string; from: "その所" | "一覧" | "AIの答え" } => {
  const target = hexToRgbOf(guess);
  const near = local
    .filter((rgb) => exclude.every((other) => distanceOf(rgb, other) > 40))
    .map((rgb) => ({ rgb, d: distanceOf(rgb, target) }))
    .sort((a, b) => a.d - b.d)[0];
  if (near && near.d <= LOCAL_NEAR) return { hex: rgbToHexOf(near.rgb), from: "その所" };
  const fromPalette = palette.nearest(target, exclude) ?? palette.nearest(target);
  if (fromPalette) return { hex: rgbToHexOf(fromPalette), from: "一覧" };
  if (near) return { hex: rgbToHexOf(near.rgb), from: "その所" };
  return { hex: guess.toUpperCase(), from: "AIの答え" };
};

/**
 * 取りこぼしの確かめ: 手本の字幕を見て調べた見た目(色の組)のうち、2回以上出ているのに、
 * 型の字幕・強調のどれにも入っていない物を返す(②で紫の強調が型から落ちた例があった)。
 */
export const missedLooks = (
  surveyed: { text: string; fill: string; edge: string | null; count: number }[],
  kept: { color: string; edge: string | null }[]
): { text: string; fill: string; edge: string | null; count: number }[] =>
  surveyed.filter(
    (look) =>
      look.count >= 2 &&
      !kept.some(
        (style) =>
          distanceOf(hexToRgbOf(style.color), hexToRgbOf(look.fill)) <= 60 &&
          (!look.edge || !style.edge || distanceOf(hexToRgbOf(style.edge), hexToRgbOf(look.edge)) <= 60)
      )
  );

/** 取りこぼしの確かめ: 画面の有彩色(鮮やかな色)のうち、一覧のどの色とも離れている色の数。 */
export const colorsNotInPalette = (screenColors: Rgb[], palette: ReferencePalette): Rgb[] =>
  screenColors.filter((rgb) => {
    const max = Math.max(...rgb);
    const min = Math.min(...rgb);
    const vivid = max > 90 && (max - min) / max > 0.45;
    return vivid && palette.colors.every((color) => distanceOf(color.rgb, rgb) > 60);
  });

/** Geminiへの指示文の前提条件(鈴木さんの提案・12/1 内藤さんが入れると決めた)。 */
export const RGB_RULE =
  "【前提条件】テロップ(字幕・強調・タイトル・項目名)の色はRGBで作成する。色は必ず #RRGGBB の6桁で書き、手本の画面に実際にある色を使う。手本に無い色を新しく作らない。";
