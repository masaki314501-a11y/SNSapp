import { describe, expect, it } from "vitest";
import { measureAccentWords } from "./extract";

const W = 200;
const H = 100;
const box = { xPercent: 50, yPercent: 50, widthPercent: 80, heightPercent: 40 };

/** 暗い背景に、白い縁で囲んだ字(棒)を並べる。words の色で字を塗る */
const frame = (words: [number, number, number][]) => {
  const pixels = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) pixels.set([40, 40, 45], i * 3);
  words.forEach((fill, k) => {
    const x0 = 30 + k * 30;
    for (let y = 38; y < 62; y++)
      for (let x = x0; x < x0 + 24; x++) {
        const inner = y >= 41 && y < 59 && x >= x0 + 3 && x < x0 + 21;
        pixels.set(inner ? fill : [253, 254, 254], (y * W + x) * 3);
      }
  });
  return pixels;
};

const cyan: [number, number, number] = [39, 172, 192];
const red: [number, number, number] = [254, 68, 67];

describe("measureAccentWords", () => {
  it("字幕の中で色を変えた言葉の色を、画面から測る", () => {
    const shots = [frame([cyan, cyan, red, red, cyan]), frame([cyan, cyan, cyan, cyan])];
    const result = measureAccentWords(shots, W, H, box, "#27ACC0", "#FDFEFE");
    expect(result.color).toBe("#FE4443");
    expect(result.share).toBeGreaterThan(0.1);
  });

  it("字幕が出ていない場面の色(強調テロップの赤など)は数えない", () => {
    const shots = [frame([red, red, red]), frame([cyan, cyan, cyan])];
    const result = measureAccentWords(shots, W, H, box, "#27ACC0", "#FDFEFE");
    expect(result.color).toBeNull();
    expect(result.share).toBe(0);
  });
});
