/**
 * 色彩検定のPCCS(日本色研配色体系。色相とトーンで色を表す決まり)で色を選ぶ道具。
 * 色の進め方(内藤さん 11/30): ①テロップの色をRGBのカラーコードで測って合わせるのが基本。①で決まらない色だけ、
 * ②PCCSの配色の決まりで選ぶ。ここは②。手本で測った色(#RRGGBB)を、PCCSの色相(1〜24)とトーン(v・b・lt…)に直し、
 * 配色の決まり(同じトーン・補色など)で候補の色を出す。
 *
 * 参考: 色彩検定3級の PCCS(https://irotosai.com/sikisaikentei-3rd-grad-color-pccs/)。
 * - 色相は24。1(紫みの赤)から時計回り。心理四原色(2:R・8:Y・12:G・18:B)と、その心理補色が向かい側。
 * - トーンは明度と彩度をまとめた物。有彩色12(v b s dp lt sf d dk p ltg g dkg)、無彩色5(W ltGy mGy dkGy Bk)。
 * - 配色の決まり(色相の差。色相環の番号の差で数える): 0=同一、1=隣接、2〜3=類似、4〜7=中差、8〜10=対照、11〜12=補色。
 * PCCSの色票の正確なRGBは公開の表が無いため、色相の位置とトーンの位置は、HSV(色相・彩度・明るさ)でのおよその位置で表す。
 */

export type PccsTone = "v" | "b" | "s" | "dp" | "lt" | "sf" | "d" | "dk" | "p" | "ltg" | "g" | "dkg";
export type PccsAchromatic = "W" | "ltGy" | "mGy" | "dkGy" | "Bk";

export type PccsColor = {
  /** 色相の番号(1〜24)。無彩色の時は0。 */
  hue: number;
  /** 色相の記号(2:R など)。無彩色の時は "n"。 */
  hueSymbol: string;
  /** トーン(有彩色)か、無彩色の段階。 */
  tone: PccsTone | PccsAchromatic;
  isAchromatic: boolean;
  /** トーン記号(v18、p6 など。無彩色は W・Bk・Gy-5.5 の形)。 */
  notation: string;
};

/** 24色相の記号と、HSVの色相(度)でのおよその中心。心理四原色 2:R・8:Y・12:G・18:B が向かい側の補色と組になる。 */
const HUES: { symbol: string; name: string; deg: number }[] = [
  { symbol: "pR", name: "紫みの赤", deg: 345 },
  { symbol: "R", name: "赤", deg: 355 },
  { symbol: "yR", name: "黄みの赤", deg: 5 },
  { symbol: "rO", name: "赤みのだいだい", deg: 15 },
  { symbol: "O", name: "だいだい", deg: 25 },
  { symbol: "yO", name: "黄みのだいだい", deg: 35 },
  { symbol: "rY", name: "赤みの黄", deg: 45 },
  { symbol: "Y", name: "黄", deg: 55 },
  { symbol: "gY", name: "緑みの黄", deg: 65 },
  { symbol: "YG", name: "黄緑", deg: 85 },
  { symbol: "yG", name: "黄みの緑", deg: 112 },
  { symbol: "G", name: "緑", deg: 148 },
  { symbol: "bG", name: "青みの緑", deg: 164 },
  { symbol: "BG", name: "青緑", deg: 176 },
  { symbol: "BG", name: "青緑", deg: 185 },
  { symbol: "gB", name: "緑みの青", deg: 192 },
  { symbol: "B", name: "青", deg: 203 },
  { symbol: "B", name: "青", deg: 215 },
  { symbol: "pB", name: "紫みの青", deg: 230 },
  { symbol: "V", name: "青紫", deg: 250 },
  { symbol: "bP", name: "青みの紫", deg: 268 },
  { symbol: "P", name: "紫", deg: 285 },
  { symbol: "rP", name: "赤みの紫", deg: 305 },
  { symbol: "RP", name: "赤紫", deg: 325 },
];

/** トーンの、HSVの彩度(0〜1)・明るさ(0〜1)でのおよその中心。縦が明度・横が彩度のトーン図の並びと同じ関係にしてある。 */
const TONES: Record<PccsTone, { name: string; s: number; v: number }> = {
  v: { name: "ビビッド", s: 0.95, v: 0.95 },
  b: { name: "ブライト", s: 0.65, v: 1 },
  s: { name: "ストロング", s: 0.85, v: 0.78 },
  dp: { name: "ディープ", s: 0.9, v: 0.55 },
  lt: { name: "ライト", s: 0.42, v: 1 },
  sf: { name: "ソフト", s: 0.4, v: 0.82 },
  d: { name: "ダル", s: 0.45, v: 0.62 },
  dk: { name: "ダーク", s: 0.75, v: 0.35 },
  p: { name: "ペール", s: 0.2, v: 1 },
  ltg: { name: "ライトグレイッシュ", s: 0.15, v: 0.78 },
  g: { name: "グレイッシュ", s: 0.2, v: 0.52 },
  dkg: { name: "ダークグレイッシュ", s: 0.3, v: 0.25 },
};

/** トーンの近い・遠い(類似トーン配色・対照トーン配色に使う)。トーン図で隣り合うトーン。 */
const SIMILAR_TONES: Record<PccsTone, PccsTone[]> = {
  v: ["b", "s", "dp"],
  b: ["v", "lt", "s"],
  s: ["v", "b", "dp", "d"],
  dp: ["v", "s", "dk"],
  lt: ["b", "p", "sf"],
  sf: ["lt", "d", "ltg"],
  d: ["sf", "g", "s"],
  dk: ["dp", "dkg", "d"],
  p: ["lt", "ltg"],
  ltg: ["p", "sf", "g"],
  g: ["ltg", "d", "dkg"],
  dkg: ["dk", "g"],
};

/** 明るいトーンと暗いトーン(対照トーン配色。明度の差を大きく取る)。 */
const CONTRAST_TONES: Record<PccsTone, PccsTone[]> = {
  v: ["p", "dkg"],
  b: ["dk", "dkg"],
  s: ["p", "dkg"],
  dp: ["p", "lt"],
  lt: ["dk", "dp"],
  sf: ["dk", "dkg"],
  d: ["p", "dkg"],
  dk: ["p", "lt", "b"],
  p: ["dk", "dp", "v"],
  ltg: ["dk", "dkg"],
  g: ["p", "lt"],
  dkg: ["p", "lt", "b"],
};

const parseHex = (hex: string): [number, number, number] | null => {
  const raw = hex.trim().replace(/^#/, "");
  const full = raw.length === 3 ? Array.from(raw).map((c) => c + c).join("") : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
};

const toHex = (rgb: [number, number, number]) =>
  `#${rgb.map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/** RGB(0〜255)→ HSV(色相は度、彩度・明るさは0〜1)。 */
export const rgbToHsv = ([r, g, b]: [number, number, number]): { h: number; s: number; v: number } => {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === rr) h = 60 * (((gg - bb) / delta) % 6);
    else if (max === gg) h = 60 * ((bb - rr) / delta + 2);
    else h = 60 * ((rr - gg) / delta + 4);
  }
  return { h: (h + 360) % 360, s: max === 0 ? 0 : delta / max, v: max };
};

export const hsvToHex = (h: number, s: number, v: number): string => {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
};

const angleGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** 無彩色とみなす彩度(これより低い色は、白・灰・黒として扱う)。 */
const ACHROMATIC_S = 0.1;

/** 色(#RRGGBB)を、PCCSの色相・トーンに直す。 */
export const toPccs = (hex: string): PccsColor => {
  const rgb = parseHex(hex);
  if (!rgb) throw new Error(`色の形が違います: ${hex}`);
  const { h, s, v } = rgbToHsv(rgb);
  if (s < ACHROMATIC_S || v < 0.12) {
    const tone: PccsAchromatic = v >= 0.9 ? "W" : v >= 0.68 ? "ltGy" : v >= 0.42 ? "mGy" : v >= 0.18 ? "dkGy" : "Bk";
    // 明度はおよそ1.5(黒)〜9.5(白)の0.5刻み
    const lightness = Math.round((1.5 + v * 8) * 2) / 2;
    const notation = tone === "W" ? "W" : tone === "Bk" ? "Bk" : `Gy-${lightness.toFixed(1)}`;
    return { hue: 0, hueSymbol: "n", tone, isAchromatic: true, notation };
  }
  let hue = 1;
  let best = Infinity;
  HUES.forEach((item, index) => {
    const gap = angleGap(h, item.deg);
    if (gap < best) {
      best = gap;
      hue = index + 1;
    }
  });
  let tone: PccsTone = "v";
  let nearest = Infinity;
  for (const [key, center] of Object.entries(TONES) as [PccsTone, { s: number; v: number }][]) {
    const distance = (s - center.s) ** 2 + (v - center.v) ** 2;
    if (distance < nearest) {
      nearest = distance;
      tone = key;
    }
  }
  return { hue, hueSymbol: `${hue}:${HUES[hue - 1].symbol}`, tone, isAchromatic: false, notation: `${tone}${hue}` };
};

/** PCCSの色相とトーンから色を作る(およその色)。無彩色のトーンを渡した時は白・灰・黒。 */
export const fromPccs = (hue: number, tone: PccsTone | PccsAchromatic): string => {
  const achromatic: Record<PccsAchromatic, string> = { W: "#FFFFFF", ltGy: "#C8C8C8", mGy: "#8C8C8C", dkGy: "#505050", Bk: "#000000" };
  if (tone in achromatic) return achromatic[tone as PccsAchromatic];
  const index = (((Math.round(hue) - 1) % 24) + 24) % 24;
  const center = TONES[tone as PccsTone];
  return hsvToHex(HUES[index].deg, center.s, center.v);
};

/** 色相の番号の差(色相環を回って近い方。0〜12)。 */
export const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 24;
  return d > 12 ? 24 - d : d;
};

const wrapHue = (hue: number) => ((((hue - 1) % 24) + 24) % 24) + 1;

/**
 * 配色の決まり(色彩検定3級)。
 * - 色相で選ぶ: sameHue(同一 差0)・adjacent(隣接 差1)・analogous(類似 差2〜3)・intermediate(中差 差4〜7)・
 *   contrast(対照 差8〜10)・complementary(補色 差11〜12)。トーンは基の色と同じ。
 * - トーンで選ぶ: sameTone(同一トーン。色相は基の色と違う物)・similarTone(類似トーン。色相は同じ)・
 *   contrastTone(対照トーン。明るさの差を大きく。色相は同じ)。
 * - accent(アクセントカラー): 基の色の補色寄りの色相で、目立つ v トーン(全体の中で小さく使う強調の色)。
 */
export type PccsRule =
  | "sameHue"
  | "adjacent"
  | "analogous"
  | "intermediate"
  | "contrast"
  | "complementary"
  | "sameTone"
  | "similarTone"
  | "contrastTone"
  | "accent";

const HUE_STEPS: Partial<Record<PccsRule, number[]>> = {
  sameHue: [0],
  adjacent: [1, -1],
  analogous: [2, -2, 3, -3],
  intermediate: [4, -4, 5, -5, 6, -6, 7, -7],
  contrast: [8, -8, 9, -9, 10, -10],
  complementary: [12, 11, -11],
};

/** 無彩色の基の色から色を選ぶ時に使う色相(歯科・医療で多い青、強調の赤・黄)。 */
const DEFAULT_HUES_FOR_ACHROMATIC = [18, 2, 8];

/**
 * 手本で測った色(base)を基にして、配色の決まり(rule)で選んだ色の候補を返す(#RRGGBB、近い順・重なり無し)。
 * 基の色が無彩色(白・黒・灰)だけの時は、トーンが無いので、v トーンの青・赤・黄を基にする。
 * 返す色は、基の色と同じ色は除く。
 */
export const suggestColors = (base: string[], rule: PccsRule): string[] => {
  const parsed = base.flatMap((hex) => (parseHex(hex) ? [toPccs(hex)] : []));
  const chromatic = parsed.filter((color) => !color.isAchromatic);
  const seeds: { hue: number; tone: PccsTone }[] =
    chromatic.length > 0
      ? chromatic.map((color) => ({ hue: color.hue, tone: color.tone as PccsTone }))
      : DEFAULT_HUES_FOR_ACHROMATIC.map((hue) => ({ hue, tone: "v" as PccsTone }));
  const out: string[] = [];
  const push = (hex: string) => {
    if (!out.includes(hex) && !base.some((b) => b.toUpperCase() === hex)) out.push(hex);
  };
  for (const seed of seeds) {
    const steps = HUE_STEPS[rule];
    if (steps) {
      for (const step of steps) push(fromPccs(wrapHue(seed.hue + step), seed.tone));
    } else if (rule === "sameTone") {
      for (const step of [12, 6, -6, 3, -3, 9, -9]) push(fromPccs(wrapHue(seed.hue + step), seed.tone));
    } else if (rule === "similarTone") {
      for (const tone of SIMILAR_TONES[seed.tone]) push(fromPccs(seed.hue, tone));
    } else if (rule === "contrastTone") {
      for (const tone of CONTRAST_TONES[seed.tone]) push(fromPccs(seed.hue, tone));
    } else if (rule === "accent") {
      for (const step of [12, 11, -11, 10, -10]) push(fromPccs(wrapHue(seed.hue + step), "v"));
    }
  }
  return out;
};

/** 2つの色の明るさの比(WCAG のコントラスト比。1〜21。字と縁・背景の読みやすさの目安は4.5以上)。 */
export const contrastRatio = (a: string, b: string): number => {
  const lum = (hex: string) => {
    const rgb = parseHex(hex);
    if (!rgb) return 0;
    const [r, g, bl] = rgb.map((value) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
