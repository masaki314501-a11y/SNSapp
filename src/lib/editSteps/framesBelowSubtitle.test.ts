import { describe, expect, it } from "vitest";
import { buildTemplateObjects, type ReferenceTemplate } from "./template";
import { fitIntoGuide } from "./guide";

/** 手本と同じく、帯が画面の上の線(10%)より上にあり、枠の列が左の線(10%)より左にある、ランキングの型。 */
const ranking: ReferenceTemplate = {
  name: "見た目の手本",
  referenceIds: ["r"],
  kind: "ranking",
  caption: { topPercent: 50, xPercent: 71, maxWidthPercent: 50, fontSize: "large", fontFamily: "M PLUS Rounded 1c", style: "outline", textColor: "#33ABC4", accentColor: "#FFFFFF" },
  emphasisStyles: [],
  title: {
    align: "center",
    xPercent: 50,
    yPercent: 12.6,
    fontSizePx: 70,
    maxWidthPercent: 90,
    lineCount: 1,
    lines: [{ fontFamily: "Noto Sans JP", color: "#FFFFFF", strokeColor: "#111111" }],
    band: { color: "#38A1C4", topPercent: 9.4, heightPercent: 6.4 },
  },
  frames: {
    xPercent: 20,
    widthPercent: 28,
    topPercent: 17.5,
    bottomPercent: 90.66,
    gapPercent: 2,
    maxHeightPercent: 13,
    defaultCount: 5,
    shape: { borderColor: "#111111", borderWidthPx: 8, fillOpacity: 1, cornerRadiusPx: 28 },
    number: { format: "{n}位", fontSizePx: 48, looks: [{ color: "#FFFFFF", strokeColor: "#111111" }] },
    content: "image",
    label: { fontSizePx: 52, look: { color: "#111111", bandColor: "#FFFFFF" } },
  },
};

/** 描く直前の寄せ(standardVideoProps)までかけた後の、帯の下端と、1つ目の枠の上端・最後の枠の下端・枠の高さ。 */
const drawn = (count: number, guide: boolean) => {
  const built = buildTemplateObjects({ template: ranking, title: "NG習慣別 歯が欠ける原因解説", frameCount: count, guide });
  const out = fitIntoGuide({ globalOverlays: built.globalOverlays, globalShapes: built.globalShapes, clips: [] });
  const band = out.globalShapes!.find((shape) => shape.decorative)!;
  const rects = out.globalShapes!.filter((shape) => !shape.decorative);
  return {
    bandTop: band.yPercent - band.heightPercent / 2,
    gap: rects[0].yPercent - rects[0].heightPercent / 2 - (band.yPercent + band.heightPercent / 2),
    left: rects[0].xPercent - rects[0].widthPercent / 2,
    lastBottom: rects.at(-1)!.yPercent + rects.at(-1)!.heightPercent / 2,
    height: rects[0].heightPercent,
  };
};

describe("ランキング: サブタイトルと枠の間を先に固定してから、枠の数を合わせる(2026-12-22 MASAKIさん)", () => {
  it("帯を線の中へ下げても、枠とのすき間は手本(1.7%)のまま。枠の数が変わっても同じ", () => {
    for (const count of [3, 4, 5, 6]) {
      const after = drawn(count, true);
      expect(after.bandTop).toBeGreaterThanOrEqual(10);
      expect(Math.abs(after.gap - 1.7)).toBeLessThan(0.2);
      expect(after.left).toBeGreaterThanOrEqual(10);
      expect(after.lastBottom).toBeLessThanOrEqual(90);
    }
  });
  it("前のやり方(描く直前に別々に寄せる)では、すき間が手本と変わっていた", () => {
    expect(Math.abs(drawn(5, false).gap - 1.7)).toBeGreaterThan(0.5);
  });
  it("枠が多くて入らない時は、すき間を保ったまま枠を低くする", () => {
    expect(drawn(6, true).height).toBeLessThan(drawn(4, true).height);
  });
  it("再現テスト(guide なし)では、今までどおり型の値のまま置く", () => {
    const built = buildTemplateObjects({ template: ranking, title: "NG習慣別 歯が欠ける原因解説", frameCount: 5 });
    const first = built.globalShapes.filter((shape) => !shape.decorative)[0];
    expect(first.yPercent - first.heightPercent / 2).toBeCloseTo(17.5, 5);
  });
});
