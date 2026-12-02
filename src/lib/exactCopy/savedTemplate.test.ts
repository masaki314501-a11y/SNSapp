import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { soundFilesPresent } from "./extract";

describe("保存した型の効果音の確かめ", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "sfx-check-"));
  mkdirSync(path.join(root, "audio/exact-sfx/a"), { recursive: true });
  writeFileSync(path.join(root, "audio/exact-sfx/a/x.wav"), "");

  it("型が使う効果音が全部あれば使える", () => {
    expect(soundFilesPresent({ sounds: ["exact:audio/exact-sfx/a/x.wav"], bgm: { src: "audio/exact-sfx/a/x.wav" } }, root)).toBe(true);
  });
  it("1つでも消えていれば測り直す", () => {
    expect(soundFilesPresent({ sounds: ["exact:audio/exact-sfx/a/x.wav", "exact:audio/exact-sfx/a/gone.wav"] }, root)).toBe(false);
  });
  it("効果音を使わない型は使える", () => {
    expect(soundFilesPresent({ caption: { color: "#FFFFFF" } }, root)).toBe(true);
  });
});

describe("タイトルの行の字の数(1字あたりの幅で行ごとの大きさを決める)", () => {
  it("全角は1字、半角は0.5字、空白は数えない", async () => {
    const { visualCharCount } = await import("./extract");
    expect(visualCharCount("どちらがおすすめ？")).toBe(9);
    expect(visualCharCount("矯正治療")).toBe(4);
    expect(visualCharCount("TOP 3")).toBe(2);
  });
});

describe("タイトルの行の字の重なり", () => {
  it("2行分をまとめて読んだ行は、ほかの行と重なる", async () => {
    const { sharesRun } = await import("./extract");
    expect(sharesRun("原先生のカウンセリングでこんな歯になりたい」芸能人ランキン", "「こんな歯になりたい」芸能人ランキング", 4)).toBe(true);
    expect(sharesRun("矯正治療", "どちらがおすすめ？", 4)).toBe(false);
  });
});
