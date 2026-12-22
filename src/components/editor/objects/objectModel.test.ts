import { describe, expect, it } from "vitest";
import type { ImageOverlay, ShapeOverlay, TextOverlay } from "@video/shared/schema";
import { boxOf, isShownAt, listObjects, moveObject, newObject, reorder, resizeObject } from "./objectModel";

const frame: ShapeOverlay = { kind: "rect", startOffsetSeconds: 0, xPercent: 30, yPercent: 50, widthPercent: 40, heightPercent: 10, borderWidthPx: 8, fillOpacity: 1, cornerRadiusPx: 24, animation: "fade" };
const image: ImageOverlay = { src: "a.jpg", startOffsetSeconds: 2, durationInSeconds: 3, xPercent: 30, yPercent: 50, widthPercent: 30, heightPercent: 8, rotationDeg: 0, cornerRadiusPx: 0, animation: "pop" };
const text: TextOverlay = { text: "1位", startOffsetSeconds: 0, xPercent: 20, yPercent: 50, fontSizePx: 80, color: "#FFFFFF", rotationDeg: 0, animation: "pop" };

describe("オブジェクトのタブの計算", () => {
  it("一覧は図形→画像→文字の順で、場面の物は場面の始まりの秒を足す", () => {
    const items = listObjects({
      raw: { globalShapes: [frame], globalImages: [image], globalOverlays: [text] },
      shown: { globalShapes: [{ ...frame, xPercent: 32 }] },
      clips: [
        { key: "a", durationInSeconds: 4 },
        { key: "b", durationInSeconds: 4, overlays: [{ ...text, startOffsetSeconds: 1, durationInSeconds: 1 }] },
      ],
      shownClips: [],
    });
    expect(items.map((item) => item.label)).toEqual(["枠", "画像", "文字「1位」", "文字「1位」"]);
    // 箱は描く時に寄せた後の位置
    expect(items[0].box.left).toBeCloseTo(12);
    expect(items[3]).toMatchObject({ startSeconds: 5, endSeconds: 6 });
    expect(isShownAt(items[1], 1)).toBe(false);
    expect(isShownAt(items[1], 4)).toBe(true);
  });

  it("動かす・右下で大きさを変える(左上は動かない)", () => {
    expect(moveObject(frame, 2, -3)).toMatchObject({ xPercent: 32, yPercent: 47 });
    const before = boxOf("shape", frame);
    const after = boxOf("shape", resizeObject("shape", frame, 10, 4));
    expect(after.left).toBeCloseTo(before.left);
    expect(after.top).toBeCloseTo(before.top);
    expect(after.width).toBeCloseTo(50);
    expect(after.height).toBeCloseTo(14);
    const bigger = resizeObject("text", text, 0, 3);
    expect(bigger.fontSizePx).toBeGreaterThan(text.fontSizePx);
    expect(boxOf("text", bigger).top).toBeCloseTo(boxOf("text", text).top, 0);
  });

  it("重なり順を1つ動かす・新しい物は今の秒から3秒", () => {
    expect(reorder(["a", "b", "c"], 0, "front")).toEqual({ items: ["b", "a", "c"], index: 1 });
    expect(reorder(["a", "b"], 0, "back")).toEqual({ items: ["a", "b"], index: 0 });
    expect(newObject("circle", 12.345)).toMatchObject({ kind: "circle", startOffsetSeconds: 12.35, durationInSeconds: 3 });
  });
});
