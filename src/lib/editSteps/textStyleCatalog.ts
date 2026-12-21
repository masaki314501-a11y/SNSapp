import { TEXT_STYLE_PRESETS, type TextStylePreset } from "../../../remotion/shared/textStylePresets";

/**
 * 工程6(強調)でAIに見せる、ツールの文字スタイル(2026-12-15から、消した物を除く)(TEXT_STYLE_PRESETS。Premiereの文字スタイルを読み込んだ物)の一覧。
 * 2026-12-04 MASAKIさん: 強調の見た目は、この170個から字幕の文言・意味に合う物を選ぶ(手本の型の見た目は使わない)。
 * AIには、番号・id と、見た目が分かる情報(文字の色かグラデーション・縁・影・光・箱・書体)だけを渡す。
 */
const up = (hex: string) => hex.toUpperCase();

export const describeTextStyle = (preset: TextStylePreset): string => {
  const fill = preset.gradient
    ? `文字は${preset.gradient.stops.map(([color]) => up(color)).join("→")}のグラデーション`
    : `文字${up(preset.color ?? "#FFFFFF")}`;
  const strokes = preset.strokes.length > 0 ? `・縁${preset.strokes.map(([color]) => up(color)).join("→")}(内から外)` : "・縁なし";
  const glows = (preset.shadows ?? []).filter((shadow) => shadow.dx === 0 && shadow.dy === 0);
  const drops = (preset.shadows ?? []).filter((shadow) => shadow.dx !== 0 || shadow.dy !== 0);
  const glow = glows.length > 0 ? `・光${glows.map((shadow) => up(shadow.color)).join("・")}` : "";
  const drop = drops.length > 0 ? `・影${drops.map((shadow) => up(shadow.color)).join("・")}` : "";
  const box = (preset.backgrounds ?? []).length > 0 ? `・箱${(preset.backgrounds ?? []).map((background) => up(background.color)).join("・")}` : "";
  const font = preset.fontFamily !== "Noto Sans JP" ? `・書体${preset.fontFamily}` : "";
  return `${preset.id} ${fill}${strokes}${glow}${drop}${box}${font}`;
};

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const idOf = (n: number) => `creative-${String(n).padStart(3, "0")}`;

/**
 * 2026-12-15 内藤さん(ピースさん経由): 一覧から消す番号(番号は /text-styles の番号 = id の数字)。
 * 前に作った動画が使っている時に描けるよう、文字スタイルの中身(TEXT_STYLE_PRESETS)は残し、一覧・選ぶ欄・工程6の候補から外す。
 */
export const REMOVED_TEXT_STYLE_NUMBERS: number[] = [
  ...range(31, 48),
  ...range(62, 65),
  73,
  ...range(79, 81),
  90,
  91,
  99,
  100,
  // 12/15 追加の指定: 102・103・104
  ...range(102, 104),
  ...range(105, 114).filter((n) => n !== 108),
  131,
  132,
  ...range(145, 151),
  153,
  154,
  156,
  ...range(158, 163),
  165,
  // 12/15 追加の指定: 166・168
  166,
  167,
  168,
  169,
  170,
];
const REMOVED_IDS = new Set(REMOVED_TEXT_STYLE_NUMBERS.map(idOf));

/** 2026-12-15 内藤さん: よく使う番号。一覧に印を付け、工程6の強調で優先して選ぶ(131・132は消す方なので入れない)。 */
export const FREQUENT_TEXT_STYLE_NUMBERS: number[] = [...range(82, 89), ...range(92, 98), ...range(115, 127), ...range(128, 140).filter((n) => n !== 131 && n !== 132)];
export const FREQUENT_TEXT_STYLE_IDS: string[] = FREQUENT_TEXT_STYLE_NUMBERS.map(idOf);
const FREQUENT_SET = new Set(FREQUENT_TEXT_STYLE_IDS);
export const isFrequentTextStyle = (id: string): boolean => FREQUENT_SET.has(id);

/** 一覧・選ぶ欄に出す文字スタイル(消した物を除く。番号の順)。 */
export const USABLE_TEXT_STYLE_PRESETS: TextStylePreset[] = TEXT_STYLE_PRESETS.filter((preset) => !REMOVED_IDS.has(preset.id));

/** 一覧の番号(id の数字)。 */
export const textStyleNumber = (id: string): number => Number(id.replace(/^creative-/, ""));

/**
 * 2026-12-15 内藤さん(ピースさん経由): 文字スタイルのポジティブ/ネガティブの分け方。56〜61(暗い赤と暗い紫)がネガティブ用、残りはポジティブ用。
 * ネガティブ=悪い結果・痛み・症状の悪化・怖さ・不安・デメリット・放置すると悪くなる話。ポジティブ=それ以外全部(用語・数字・結論・答え・良い所・安さ・改善、本音ツッコミも含む)。
 * 工程6では言葉の意味に合わせてどちらかから選び、工程7では同じ分け方で効果音の分類(ネガティブ/ポジティブ)を決める。
 */
export type TextStyleTone = "positive" | "negative";
export const NEGATIVE_TEXT_STYLE_NUMBERS: number[] = range(56, 61);
const NEGATIVE_SET = new Set(NEGATIVE_TEXT_STYLE_NUMBERS.map(idOf));
export const isNegativeTextStyle = (id: string | undefined): boolean => !!id && NEGATIVE_SET.has(id);
export const textStyleTone = (id: string | undefined): TextStyleTone => (isNegativeTextStyle(id) ? "negative" : "positive");
export const TONE_NAME: Record<TextStyleTone, string> = { positive: "ポジティブ", negative: "ネガティブ" };

/**
 * 工程6でAIに見せる候補。消した物を除き、よく使う物を先に、【よく使う】の印を付けて並べる。ネガティブ用は最後にまとめ、【ネガティブ用】の印を付ける。
 * 指示文で「【よく使う】から優先して選ぶ」「ネガティブの字幕は【ネガティブ用】から、ポジティブの字幕はそれ以外から選ぶ」と伝える。
 */
export const TEXT_STYLE_CHOICES: { id: string; label: string; frequent: boolean; tone: TextStyleTone }[] = [
  ...USABLE_TEXT_STYLE_PRESETS.filter((preset) => FREQUENT_SET.has(preset.id) && !NEGATIVE_SET.has(preset.id)),
  ...USABLE_TEXT_STYLE_PRESETS.filter((preset) => !FREQUENT_SET.has(preset.id) && !NEGATIVE_SET.has(preset.id)),
  ...USABLE_TEXT_STYLE_PRESETS.filter((preset) => NEGATIVE_SET.has(preset.id)),
].map((preset) => {
  const tone = textStyleTone(preset.id);
  const frequent = FREQUENT_SET.has(preset.id);
  return { id: preset.id, label: `${tone === "negative" ? "【ネガティブ用】" : ""}${frequent ? "【よく使う】" : ""}${describeTextStyle(preset)}`, frequent, tone };
});

const rgbOfHex = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0) as [number, number, number];
};
const gapOf = (a: string, b: string) => Math.hypot(...rgbOfHex(a).map((v, i) => v - rgbOfHex(b)[i]));
const isPlain = (hex: string) => {
  const [r, g, b] = rgbOfHex(hex);
  return Math.max(r, g, b) - Math.min(r, g, b) < 30;
};

/**
 * 文字スタイルの、目に入る色(2026-12-21)。字の色(グラデーションは真ん中の色)が白・黒・灰色なら、色の付いた一番内側の縁、
 * 無ければ箱の色。色の付いた所が無ければ字の色。
 */
export const keyColorOfTextStyle = (preset: TextStylePreset): string => {
  const fill = preset.gradient ? preset.gradient.stops[Math.floor((preset.gradient.stops.length - 1) / 2)][0] : (preset.color ?? "#FFFFFF");
  if (!isPlain(fill)) return fill;
  const stroke = preset.strokes.map(([color]) => color).find((color) => !isPlain(color));
  if (stroke) return stroke;
  const box = (preset.backgrounds ?? []).map((background) => background.color).find((color) => !isPlain(color));
  return box ?? fill;
};

/** ふつうの字幕の色とこれより近い色の文字スタイルは、強調と見分けにくい(RGBの距離)。 */
export const TOO_CLOSE_TO_PLAIN = 90;

/**
 * 強調の文字スタイルが、ふつうの字幕の色(字・縁の色付きの方)に近すぎる時は、同じネガティブ/ポジティブの中から、色の離れた物に替える
 * (【よく使う】を先に見る)。2026-12-21 鈴木さん「強調もマイナスもない」: NG習慣で水色の字幕に、水色の縁の creative-088 を選んでいた。
 */
export const distinctTextStyle = (id: string, plainColors: string[]): string => {
  const colored = plainColors.filter((color) => /^#[0-9a-f]{3,8}$/i.test(color) && !isPlain(color));
  const preset = TEXT_STYLE_PRESETS.find((item) => item.id === id);
  if (!preset || colored.length === 0) return id;
  const far = (candidate: TextStylePreset, limit: number) => colored.every((color) => gapOf(keyColorOfTextStyle(candidate), color) >= limit);
  if (far(preset, TOO_CLOSE_TO_PLAIN)) return id;
  const tone = textStyleTone(id);
  const other = TEXT_STYLE_CHOICES.filter((choice) => choice.tone === tone && choice.id !== id)
    .map((choice) => TEXT_STYLE_PRESETS.find((item) => item.id === choice.id))
    .find((candidate): candidate is TextStylePreset => Boolean(candidate) && far(candidate!, TOO_CLOSE_TO_PLAIN * 1.5));
  return other?.id ?? id;
};
