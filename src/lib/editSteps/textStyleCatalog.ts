import { TEXT_STYLE_PRESETS, type TextStylePreset } from "../../../remotion/shared/textStylePresets";

/**
 * 工程6(強調)でAIに見せる、ツールの文字スタイル170個(TEXT_STYLE_PRESETS。Premiereの文字スタイルを読み込んだ物)の一覧。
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

export const TEXT_STYLE_CHOICES: { id: string; label: string }[] = TEXT_STYLE_PRESETS.map((preset) => ({ id: preset.id, label: describeTextStyle(preset) }));
