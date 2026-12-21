import { describe, expect, it } from "vitest";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { changedPaths, copyPaths, mergeMeasured, overlayEdits, templateKeysOfDifferences } from "./grownTemplate";

const t = (v: object) => v as unknown as ReferenceTemplate;

describe("型を育てる(2026-12-21)", () => {
  it("違いの説明から型の項目を拾う", () => {
    expect(templateKeysOfDifferences(["タイトル1行目の字の形(書体)(手本 0.8以上 / 再現 0.79)", "枠2の下の辺(手本 48.5% / 再現 47.9%)", "冒頭のタイトル1行目の縦の位置", "最後の一言1行目の幅", "置いた物の何か"])).toEqual(["title", "frames", "cta"]);
  });
  it("測り直した型から、違いの残る項目だけを入れ替える(合っていた項目は今の型のまま)", () => {
    const current = t({ title: { size: 40 }, caption: { top: 50 }, frames: { gap: 2 } });
    const measured = t({ title: { size: 44 }, caption: { top: 60 }, frames: { gap: 1.5 } });
    expect(mergeMeasured(current, measured, ["frames"])).toEqual({ title: { size: 40 }, caption: { top: 50 }, frames: { gap: 1.5 } });
  });
  it("手で直した所だけを、育った型に重ねる", () => {
    const editBase = { title: { size: 40, color: "#fff" }, caption: { top: 50 }, frames: { edges: [{ top: 0 }] } };
    const edited = { title: { size: 40, color: "#f00" }, caption: { top: 50 }, frames: { edges: [{ top: 0 }] } };
    const grown = { title: { size: 42, color: "#fff" }, caption: { top: 51 }, frames: { edges: [{ top: -1 }] } };
    expect(changedPaths(editBase, edited)).toEqual([["title", "color"]]);
    expect(overlayEdits(t(grown), t(editBase), t(edited))).toEqual({ title: { size: 42, color: "#f00" }, caption: { top: 51 }, frames: { edges: [{ top: -1 }] } });
    // 直した時の土台が分からない時は、手で直した型をそのまま使う
    expect(overlayEdits(t(grown), null, t(edited))).toEqual(edited);
  });
  it("道筋の所の値を写す(無い所は作る・消えた所は消す)", () => {
    expect(copyPaths({ a: { b: 1 } }, { a: { c: [5] } }, [["a", "b"], ["a", "c", 0]])).toEqual({ a: { c: [5] } });
  });
});
