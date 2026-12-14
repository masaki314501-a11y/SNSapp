/** 2026-12-04 鈴木さんの予備の案: ふつうの字幕を白い縁＋この5色だけにする(水色・赤・緑・ピンク・オレンジ)。 */
export const FALLBACK_CAPTION_COLORS = ["#33B3C7", "#FF4B4B", "#2E9443", "#D65C91", "#E78A20"] as const;
export const FALLBACK_CAPTION_EDGE = "#FFFFFF";

/** 5色のうち、色の近さ(RGBの差の合計)が一番近い色。 */
export const nearestCaptionColor = (hex: string): string => {
  const rgb = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const target = rgb(hex.toUpperCase());
  return [...FALLBACK_CAPTION_COLORS].sort(
    (a, b) => rgb(a).reduce((sum, v, i) => sum + Math.abs(v - target[i]), 0) - rgb(b).reduce((sum, v, i) => sum + Math.abs(v - target[i]), 0)
  )[0];
};
