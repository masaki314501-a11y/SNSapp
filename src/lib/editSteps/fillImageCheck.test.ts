import { describe, expect, it } from "vitest";
import { settleFillImages, spokenOfFills } from "./fillImageCheck";
import type { ImageLabelCheck } from "./imageMatch";

describe("枠の絵を置く前に確かめる", () => {
  it("項目を話した字幕の文は、項目のクリップの字幕と次の違う字幕", () => {
    const segments = [
      { key: "a", caption: "3つ目は" },
      { key: "b", caption: "硬いものを" },
      { key: "c", caption: "硬いものを" },
      { key: "d", caption: "噛むことですね" },
      { key: "e", caption: "次は" },
    ];
    expect(spokenOfFills([{ frame: 3, key: "b", sourceSeconds: 10, label: "硬いもの" }], segments)).toEqual({ 硬いもの: "硬いものを 噛むことですね" });
  });

  it("合わない絵は1回だけ作り直し、作り直しても合わなければ文字にする", async () => {
    const answers: Record<string, ImageLabelCheck["result"]> = { "a.png": "ok", "b.png": "mismatch", "c.png": "mismatch", "b2.png": "ok", "c2.png": "mismatch" };
    const calls: { labels: string[]; remake: boolean }[] = [];
    const result = await settleFillImages({
      labels: ["開咬", "硬いもの", "八重歯"],
      srcs: { 八重歯: "a.png", 開咬: "b.png", 硬いもの: "c.png" },
      made: new Set(["硬いもの"]),
      check: async (labels, srcs) => labels.map((label) => ({ label, src: srcs[label], result: answers[srcs[label]] })),
      make: async (labels, remake) => {
        calls.push({ labels, remake });
        return { srcs: Object.fromEntries(labels.map((label) => [label, label === "開咬" ? "b2.png" : "c2.png"])) };
      },
    });
    // 棚の絵だった開咬は、初めて作る(remake=false)。作った絵だった硬いものは、別の絵として作り直す(remake=true)
    expect(calls).toEqual([
      { labels: ["開咬"], remake: false },
      { labels: ["硬いもの"], remake: true },
    ]);
    expect(result.srcs).toEqual({ 八重歯: "a.png", 開咬: "b2.png" });
    expect(result.checked).toBe(5);
  });
});
