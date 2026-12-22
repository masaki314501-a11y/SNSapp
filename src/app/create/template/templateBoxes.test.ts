import { describe, expect, it } from "vitest";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { BOXES_OF_GROUP, fieldGuide } from "./templateBoxes";

const template = {
  title: { align: "center", xPercent: 50, yPercent: 14, fontSizePx: 80, maxWidthPercent: 90, lineCount: 2, lines: [], band: { color: "#000000", topPercent: 9, heightPercent: 10 } },
  caption: { topPercent: 70, bottomPercent: 80, xPercent: 50, maxWidthPercent: 80 },
  frames: { xPercent: 50, widthPercent: 80, topPercent: 20, bottomPercent: 90, gapPercent: 1 },
  face: { xPercent: 50, yPercent: 40, heightPercent: 20 },
} as unknown as ReferenceTemplate;
const box = (group: string, id: string) => BOXES_OF_GROUP[group].find((item) => item.id === id)!;

describe("型の画面の、動かせる箱", () => {
  it("枠を動かすと、上の端・下の端・横の位置が同じだけ動く", () => {
    const moved = box("frames", "frames").move(template, 2, 3);
    expect(moved.frames).toMatchObject({ xPercent: 52, topPercent: 23, bottomPercent: 93 });
    expect(template.frames!.topPercent).toBe(20);
  });

  it("枠の右下をつかむと、左上は動かずに大きさが変わる", () => {
    const resized = box("frames", "frames").resize!(template, 4, -10);
    const before = box("frames", "frames").get(template)!;
    const after = box("frames", "frames").get(resized)!;
    expect(after.left).toBeCloseTo(before.left);
    expect(after.top).toBeCloseTo(before.top);
    expect(after.width).toBeCloseTo(before.width + 4);
    expect(after.height).toBeCloseTo(before.height - 10);
  });

  it("サブタイトルの文字を動かすと、帯もいっしょに縦に動く", () => {
    const moved = box("title", "title-text").move(template, 0, -2);
    expect(moved.title.yPercent).toBe(12);
    expect(moved.title.band!.topPercent).toBe(7);
  });

  it("字幕の右下をつかむと、上の端は変わらず、幅と下の端が変わる", () => {
    const resized = box("caption", "caption").resize!(template, 6, 2);
    expect(resized.caption).toMatchObject({ topPercent: 70, bottomPercent: 82, maxWidthPercent: 86, xPercent: 53 });
  });

  it("位置の欄には、線の向きと説明がある", () => {
    expect(fieldGuide(["frames", "topPercent"])).toMatchObject({ line: "horizontal" });
    expect(fieldGuide(["caption", "xPercent"])).toMatchObject({ line: "vertical" });
    expect(fieldGuide(["frames", "widthPercent"])?.line).toBeUndefined();
  });
});
