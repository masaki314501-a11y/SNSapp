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
 * 工程6でAIに見せる候補。消した物を除き、よく使う物を先に、【よく使う】の印を付けて並べる。
 * 指示文で「【よく使う】から優先して選ぶ」と伝える。
 */
export const TEXT_STYLE_CHOICES: { id: string; label: string; frequent: boolean }[] = [
  ...USABLE_TEXT_STYLE_PRESETS.filter((preset) => FREQUENT_SET.has(preset.id)),
  ...USABLE_TEXT_STYLE_PRESETS.filter((preset) => !FREQUENT_SET.has(preset.id)),
].map((preset) => ({ id: preset.id, label: `${FREQUENT_SET.has(preset.id) ? "【よく使う】" : ""}${describeTextStyle(preset)}`, frequent: FREQUENT_SET.has(preset.id) }));
