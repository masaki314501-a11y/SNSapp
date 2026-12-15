import { describe, expect, it } from "vitest";
import { overlapScore, overlapScoreReference, prepareSamples, type Sample } from "./reproMeasure";

// 決まった乱数(毎回同じ並び)
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe("overlapScore(速くした作り)", () => {
  it("前の作りと、答えが1ビットも変わらない", () => {
    const next = random(7);
    for (let round = 0; round < 40; round++) {
      const width = 60 + Math.floor(next() * 80);
      const height = 60 + Math.floor(next() * 80);
      // 字の所は明るく、それ以外はばらばらの色にして、0以外の答えも出るようにする
      const pixels = Uint8Array.from({ length: width * height * 3 }, () => Math.floor(next() * 256));
      const samples: Sample[] = Array.from({ length: 30 + Math.floor(next() * 300) }, (_, i) => ({
        x: Math.floor(next() * width * 4),
        y: Math.floor(next() * height * 4),
        on: (i % 2) as 0 | 1,
      }));
      for (const sample of samples) if (sample.on) {
        const i = (Math.min(height - 1, Math.floor(sample.y / 4)) * width + Math.min(width - 1, Math.floor(sample.x / 4))) * 3;
        pixels[i] = 250;
      }
      const prepared = prepareSamples(samples);
      const raster = { pixels, width, height };
      const cx = width * 2;
      const cy = height * 2;
      for (let t = 0; t < 60; t++) {
        const scale = next() < 0.5 ? 4 : 1;
        const s = 0.65 + next();
        const place = { sx: s, sy: next() < 0.5 ? s : s * (0.9 + next() * 0.2), dx: (next() - 0.5) * 60, dy: (next() - 0.5) * 60 };
        const expected = overlapScoreReference(raster, scale, samples, cx, cy, place);
        expect(overlapScore(raster, scale, prepared, cx, cy, place)).toBe(expected);
        const tx = prepared.xs.map((x) => (x - cx) * place.sx);
        const ty = prepared.ys.map((y) => (y - cy) * place.sy);
        expect(overlapScore(raster, scale, prepared, cx, cy, place, tx, ty)).toBe(expected);
      }
    }
  });
});
